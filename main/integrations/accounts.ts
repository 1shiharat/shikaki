import { consentReceiver } from './receipt'
import { readPaths } from '../../shared/integrations/fields'
import { currentMembership, usageBlocked } from '../organization/membership'
import { accountsSchema } from '../../shared/integrations/catalog'
import { z } from 'zod'
import type { Account, Grant } from '../../shared/integrations/catalog'
import { registration, credentials } from '../../shared/integrations/catalog'
import type { Payload } from '../../shared/ipc'
import { authorize, exchange } from './oauth'
import { collect, postReply, Throttled } from './transport'
import { native } from '../platform'
import type { Store } from '../context'
import { vault } from '../agents/settings'

const grantSchema = credentials.extend({
  refresh: z.string().optional(),
  expires: z.number().optional(),
  scope: z.string().optional()
})
export function connections(
  store: Store,
  keys = vault(store),
  remote?: ReturnType<typeof import('../organization/org').organization>['perform']
) {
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
  const unchanged = (entry: Account) => {
    const latest = account(entry.id)
    if (
      latest.revision !== entry.revision ||
      latest.organization !== entry.organization ||
      JSON.stringify(latest.config) !== JSON.stringify(entry.config)
    )
      throw Error('Disconnected')
  }
  const pending = new Map<string, Promise<string>>()
  async function access(entry: Account) {
    if (entry.organization && entry.config.clientId) {
      const data = await remote?.('fetchGrant', { account: entry.id, base: registration(entry.config).base })
      if (!data?.connected || typeof data.key !== 'string') throw Error('Authorization')
      return data.key as string
    }
    const token = grant(entry.id)
    if (!token.expires || token.expires > Date.now() + 30000) return token.key
    if (!token.refresh) throw Error('Authorization')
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
      throw Error(error instanceof Throttled ? '429' : 'Connection')
    }
  }
  // A fresh grant may represent a different identity, even at the same endpoint.
  function install(entry: Account, sealed: string | null, previous?: Account) {
    if (previous) unchanged(previous)
    store.transaction(() => {
      store.run('DELETE FROM settings WHERE k GLOB ?', 'inbox:' + entry.id + ':reply:*')
      store.set('grant:' + entry.id, sealed)
      store.set('letters:' + entry.id, null)
      update({ ...entry, revision: crypto.randomUUID() })
    })
  }
  const receiver = consentReceiver()
  async function configure({ command }: Payload<'connectors'>) {
    if (command.action === 'ticket') receiver.enter(command.ticket)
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
      const { config, credentials } = command
      readPaths(config.service, config.mapping)
      const organization = command.organization ? current() : ''
      if (command.organization && !organization) throw Error('Disconnected')
      const previous = command.id ? account(command.id) : undefined
      if (previous && command.id) {
        if (pending.has(command.id) || previous.organization !== organization) throw Error('Disconnected')
        if (
          (
            ['service', 'base', 'account', 'target', 'clientId', 'tokenUrl', 'authorize', 'smtp'] as const
          ).some((k) => previous.config[k] !== config[k])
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
          await native('authorize', start.authorize)
        })
        if (current() !== organization) throw Error('Disconnected')
        const confirmation = await remote?.('redeem', { account: id, base, ticket })
        if (!confirmation?.connected || current() !== organization) throw Error('Authorization')
        install(
          { id, config, scope: confirmation.scope || registration(config).scope, next: 0, organization },
          null,
          previous
        )
        return list()
      }
      const authenticated: Grant = config.clientId
        ? await authorize(config, credentials, (url) => native('authorize', url))
        : credentials
      if (!authenticated.key && config.service !== 'webhook') throw Error('Authorization')
      if (organization && current() !== organization) throw Error('Disconnected')
      install(
        { id, config, scope: authenticated.scope || registration(config).scope, next: 0, organization },
        keys.seal(JSON.stringify(authenticated)),
        previous
      )
    }
    return list()
  }
  return {
    configure,
    list,
    account,
    read: (id: string) => use(id, (a, key) => collect(a.config, key)),
    send: (id: string, to: string, text: string, receipt: string, allowed = () => true) =>
      use(id, (a, key) => {
        if (!allowed()) throw Error('Policy')
        return postReply(a.config, key, to, text, receipt)
      })
  }
}
