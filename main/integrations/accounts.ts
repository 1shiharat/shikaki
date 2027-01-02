import { consentReceiver } from './receipt'
import { readPaths } from '../../shared/integrations/fields'
import { currentMembership, usageBlocked } from '../organization/membership'
import { accountsSchema } from '../../shared/integrations/catalog'
import { z } from 'zod'
import type { Account, Grant, Landing } from '../../shared/integrations/catalog'
import { registration, credentials } from '../../shared/integrations/catalog'
import type { Payload } from '../../shared/ipc'
import { authorize, exchange } from './oauth'
import { collect, postReply, Throttled, titleOf } from './transport'
import { native } from '../platform'
import type { Store } from '../context'
import { vault } from '../agents/settings'
import { isGoogle, shortId } from '../../shared/integrations/google'
import { Trouble } from '../../shared/integrations/problems'
import { shippedClient } from '../../shared/integrations/shipped'
import { googleClients } from './clients'

const grantSchema = credentials.extend({
  refresh: z.string().optional(),
  expires: z.number().optional(),
  scope: z.string().optional()
})
export function connections(
  store: Store,
  secrets = vault(store),
  remote?: ReturnType<typeof import('../organization/org').organization>['perform'],
  {
    shipped = shippedClient,
    launch = (url: string): Promise<unknown> => native('authorize', url),
    front = (): Promise<unknown> => native('front', null)
  } = {}
) {
  /** A key store that fails is not the fault of any service and is named as what it is. */
  const named = (work: (text: string) => string) => (text: string) => {
    try {
      return work(text)
    } catch {
      throw new Trouble('keys')
    }
  }
  const keys = { seal: named(secrets.seal), unseal: named(secrets.unseal) }
  const current = (): string => {
    const state = currentMembership(store)
    return !state || usageBlocked(store, state) ? '' : state.org
  }
  const all = (): Account[] => store.load('accounts', accountsSchema)
  const list = () => {
    const active = current()
    return all().filter((a) => !a.organization || a.organization === active)
  }
  const account = (id: string) => {
    const entry = list().find((a) => a.id === id)
    if (!entry) throw Error('Disconnected')
    return entry
  }
  const grant = (id: string): Grant =>
    grantSchema.parse(JSON.parse(keys.unseal(store.read('grant:' + id, ''))))
  const update = (entry: Account) => store.set('accounts', [entry, ...all().filter((a) => a.id !== entry.id)])
  /** The name is only for people, so giving another one disturbs nothing. */
  const essence = ({ config }: Account) => JSON.stringify({ ...config, name: '' })
  const unchanged = (entry: Account) => {
    const latest = account(entry.id)
    if (
      latest.revision !== entry.revision ||
      latest.organization !== entry.organization ||
      essence(latest) !== essence(entry)
    )
      throw Error('Disconnected')
  }
  const clients = googleClients(store, keys, list, (id) => grant(id).secret, shipped)
  /** The window recognizes a registration by a few letters and never needs all of them. */
  const shown = () =>
    list().map((a) =>
      isGoogle(a.config.service) && a.config.clientId && !a.organization
        ? { ...a, config: { ...a.config, clientId: shortId(a.config.clientId) } }
        : a
    )
  let signing: { stop: AbortController; over: Promise<unknown> } | undefined
  /** One sign-in at a time. A new one takes the place of one whose window was reloaded or left. */
  async function signIn(config: Account['config'], credentials: Grant, landing?: Landing, patience?: number) {
    const before = signing
    const stop = new AbortController()
    const start = async () => {
      before?.stop.abort()
      await before?.over
      const returned = () => void front().catch(() => undefined)
      return authorize(config, credentials, launch, { signal: stop.signal, patience, landing, returned })
    }
    const grant = start()
    // Known from the start, so that giving up also reaches one that still waits for its turn.
    const mine = { stop, over: grant.catch(() => undefined) }
    signing = mine
    try {
      return await grant
    } catch (error) {
      throw stop.signal.aborted ? new Trouble('stopped') : error
    } finally {
      if (signing === mine) signing = undefined
    }
  }
  const pending = new Map<string, Promise<string>>()
  /** A renewal that is under way ends first. Whoever reads next would otherwise wait for its old key. */
  const renewed = async (id: string) => {
    while (pending.has(id)) await pending.get(id)!.catch(() => undefined)
  }
  async function access(entry: Account) {
    if (entry.organization && entry.config.clientId) {
      const data = await remote?.('fetchGrant', { account: entry.id, base: registration(entry.config).base })
      if (!data?.connected || typeof data.key !== 'string') throw Error('Authorization')
      return data.key as string
    }
    const token = grant(entry.id)
    if (!token.expires || token.expires > Date.now() + 30000) return token.key
    if (!token.refresh) throw new Trouble('expired')
    const next = await exchange(entry.config, token, {
      grant_type: 'refresh_token',
      refresh_token: token.refresh
    })
    unchanged(entry)
    store.set('grant:' + entry.id, keys.seal(JSON.stringify(next)))
    return next.key
  }
  async function use<T>(id: string, operation: (entry: Account, key: string) => Promise<T>) {
    const entry = account(id)
    if (entry.next > Date.now()) throw Error('429')
    if (!pending.has(id))
      pending.set(
        id,
        access(entry).finally(() => pending.delete(id))
      )
    try {
      const key = await pending.get(id)!
      unchanged(entry)
      const result = await operation(entry, key)
      unchanged(entry)
      return result
    } catch (error) {
      if (error instanceof Throttled) update({ ...account(id), next: Date.now() + error.delay })
      if (error instanceof Trouble) throw error
      throw Error(error instanceof Throttled ? '429' : 'Connection')
    }
  }
  // A fresh grant may represent a different identity, even at the same endpoint.
  function install(entry: Account, sealed: string | null, previous?: Account) {
    if (previous) unchanged(previous)
    try {
      store.transaction(() => {
        store.run('DELETE FROM settings WHERE k GLOB ?', 'inbox:' + entry.id + ':reply:*')
        store.set('grant:' + entry.id, sealed)
        store.set('letters:' + entry.id, null)
        update({ ...entry, revision: crypto.randomUUID() })
      })
    } catch {
      throw new Trouble('unsaved')
    }
  }
  /** The first reading also asks what the account is called, which needs no permission of its own. */
  async function read(id: string) {
    const { letters, name } = await use(id, async (a, key) => ({
      letters: await collect(a.config, key),
      name: a.naming === 'wanted' ? await titleOf(a.config, key) : ''
    }))
    const entry = account(id)
    // The person may have named it in the meantime.
    if (name && entry.naming === 'wanted') {
      update({ ...entry, naming: 'found', config: { ...entry.config, name } })
    }
    return letters
  }
  const receiver = consentReceiver()
  async function configure({ command }: Payload<'connectors'>) {
    if (command.action === 'ticket') receiver.enter(command.ticket)
    if (command.action === 'rename') {
      const { naming: _, config, ...entry } = account(command.id)
      update({ ...entry, config: { ...config, name: command.name } })
    }
    if (command.action === 'remove') {
      const entry = account(command.id)
      if (entry.organization && entry.config.clientId) await remote?.('unlink', { account: entry.id })
      store.set(
        'accounts',
        all().filter((a) => a.id !== command.id)
      )
      store.run('DELETE FROM settings WHERE k GLOB ?', 'inbox:' + command.id + ':*')
      store.set('grant:' + command.id, null)
      store.set('letters:' + command.id, null)
    }
    if (command.action === 'save') {
      const { service } = command.config
      readPaths(service, command.config.mapping)
      const organization = command.organization ? current() : ''
      if (command.organization && !organization) throw Error('Disconnected')
      const previous = command.id ? account(command.id) : undefined
      const personal = isGoogle(service) && !organization
      const client = personal && command.registered ? clients.pick(previous) : undefined
      const config = client ? { ...command.config, clientId: client.clientId } : command.config
      const credentials = client ? { key: '', secret: client.secret } : command.credentials
      if (previous && command.id) {
        if (previous.organization !== organization) throw Error('Disconnected')
        if (
          (['service', 'base', 'account', 'target', 'clientId', 'tokenUrl', 'authorize', 'smtp'] as const)
            // A Google connection stays at its place whichever registration signs it in.
            // What the window was shown of its client is not a client and must not come back as one.
            .some((k) => !(client && k === 'clientId') && previous.config[k] !== config[k])
        )
          throw Error('Use a new connection')
      }
      for (const path of [config.base, config.authorize, config.tokenUrl]) {
        if (!path || config.service === 'mail') continue
        const url = new URL(path)
        if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
          throw Error('HTTPS')
      }
      const id = command.id || crypto.randomUUID()
      if (organization && config.clientId) {
        const base = registration(config).base
        const ticket = await receiver.wait(!!command.manual, async (port, accept) => {
          const start = await remote?.('grant', {
            service: config.service,
            account: id,
            base,
            clientId: config.clientId,
            write: config.allowWrite,
            port
          })
          if (!start?.authorize || current() !== organization) throw Error('Authorization')
          accept(start.returnKey)
          await launch(start.authorize)
        })
        if (current() !== organization) throw Error('Disconnected')
        const confirmation = await remote?.('redeem', { account: id, base, ticket })
        await renewed(id)
        if (!confirmation?.connected || current() !== organization) throw Error('Authorization')
        install(
          { id, config, scope: confirmation.scope || registration(config).scope, next: 0, organization },
          null,
          previous
        )
        return shown()
      }
      const authenticated: Grant = config.clientId
        ? // Google may also ask for a second factor and show a warning first.
          await signIn(config, credentials, command.landing, personal ? 300000 : undefined)
        : credentials
      if (!authenticated.key && config.service !== 'webhook') throw Error('Authorization')
      await renewed(id)
      if (organization && current() !== organization) throw Error('Disconnected')
      const naming = personal && command.autoName ? ('wanted' as const) : undefined
      install(
        {
          id,
          config,
          scope: authenticated.scope || registration(config).scope,
          next: 0,
          organization,
          naming
        },
        keys.seal(JSON.stringify(authenticated)),
        previous
      )
    }
    return shown()
  }
  return {
    configure,
    google: async (payload: Payload<'googleClient'>) => {
      if (payload.command.do === 'stop') signing?.stop.abort()
      return clients.change(payload)
    },
    list,
    account,
    read,
    send: (id: string, to: string, text: string, receipt: string, allowed = () => true) =>
      use(id, (a, key) => {
        if (!allowed()) throw Error('Policy')
        return postReply(a.config, key, to, text, receipt)
      })
  }
}
