import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import type { Payload } from '../../shared/ipc'
import type { Account } from '../../shared/integrations/catalog'
import {
  client,
  isGoogle,
  shortId,
  type Client,
  type GoogleState,
  type Unfit
} from '../../shared/integrations/google'
import { Trouble } from '../../shared/integrations/problems'
import type { Store } from '../context'

const largest = 16384
// Google may add fields. The addresses in the file are left alone, because sign-in only uses the known ones.
const part = z.object({ client_id: z.string(), client_secret: z.string().optional() })
const download = z.union([z.strictObject({ installed: part }), z.strictObject({ web: part })])
/** Reads the file Google offers for a client, or says why it cannot be used. */
export function parseClient(text: string): Client | Unfit {
  if (text.length > largest) return 'unreadable'
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return 'unreadable'
  }
  const file = download.safeParse(data)
  if (!file.success) return 'unreadable'
  if ('web' in file.data) return 'web'
  const { client_id: clientId, client_secret: secret } = file.data.installed
  if (!secret) return 'bare'
  return client.safeParse({ clientId, secret }).data ?? 'unreadable'
}
async function readClient(path: string): Promise<Client | Unfit> {
  if (!isAbsolute(path)) return 'unreadable'
  try {
    // A pipe with this name must not hold anything up. Windows has neither.
    const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0))
    try {
      const { size } = await file.stat()
      if (size > largest) return 'unreadable'
      const { buffer, bytesRead } = await file.read(Buffer.alloc(largest), 0, largest, 0)
      return parseClient(buffer.toString('utf8', 0, bytesRead))
    } finally {
      await file.close()
    }
  } catch {
    return 'unreadable'
  }
}

const stored = z.object({ id: z.string(), sealed: z.string() }).nullish()
/** One taken over from an older connection was never checked for its form. */
const sealedClient = z.object({ clientId: z.string().min(1), secret: z.string() })
/** The one registration at Google that all Google services on this computer share. */
export function googleClients(
  store: Store,
  keys: { seal: (value: string) => string; unseal: (value: string) => string },
  accounts: () => Account[],
  secretOf: (id: string) => string,
  shipped: Client
) {
  const own = () => store.load('googleClient', stored)
  const keep = (value: Client) =>
    store.set('googleClient', { id: shortId(value.clientId), sealed: keys.seal(JSON.stringify(value)) })
  /** Connections of an organization use the registration on its server. */
  const made = () =>
    accounts().filter((a) => isGoogle(a.config.service) && a.config.clientId && !a.organization)
  const offered = () => {
    const list = made()
    return new Set(list.map((a) => a.config.clientId)).size === 1 ? list[0] : undefined
  }
  const of = (entry: Account): Client => ({ clientId: entry.config.clientId, secret: secretOf(entry.id) })
  function state(unfit?: Unfit): GoogleState {
    const id = own()?.id
    if (id) return { from: 'own', id, unfit }
    if (shipped.clientId) return { from: 'shipped', id: '', unfit }
    const entry = offered()
    return {
      id: '',
      offer: entry && { id: shortId(entry.config.clientId), name: entry.config.name },
      unfit
    }
  }
  function take(value: Client | Unfit) {
    if (typeof value === 'string') return state(value)
    keep(value)
    return state()
  }
  return {
    state,
    /** Signing in again keeps working with what the connection was made with. */
    pick(previous?: Account): Client {
      const sealed = own()?.sealed
      try {
        if (sealed) return sealedClient.parse(JSON.parse(keys.unseal(sealed)))
        if (previous?.config.clientId) return of(previous)
      } catch (error) {
        throw error instanceof Trouble ? error : new Trouble('client')
      }
      if (shipped.clientId) return shipped
      throw new Trouble('client')
    },
    async change({ command }: Payload<'googleClient'>): Promise<GoogleState> {
      if (command.do === 'load') return take(await readClient(command.path))
      if (command.do === 'paste')
        return take(
          client.safeParse({ clientId: command.clientId, secret: command.secret }).data ?? 'mistyped'
        )
      if (command.do === 'forget') store.set('googleClient', null)
      if (command.do === 'adopt') {
        const entry = offered()
        if (entry) keep(of(entry))
      }
      return state()
    }
  }
}
