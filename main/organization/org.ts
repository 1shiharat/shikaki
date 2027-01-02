import { createHash } from 'node:crypto'
import { browserLogin, gatewayAddress } from './login'
import { accountsSchema } from '../../shared/integrations/catalog'
import { z } from 'zod'
import { report, type OrganizationState } from '../../shared/organization/report'
import type { AgentResult, Thread, Events } from '../../shared/model'
import { distribution } from '../playbooks/library'
import { publicApplication, presetResult } from '../../shared/integrations/catalog'
import { operations } from '../../shared/organization/operations'
import { statistics } from '../../shared/organization/statistics'
import { sharedWork } from '../../core/work/handoff'
import { directoryResult } from '../../shared/organization/directory'
import type { Shell } from '../context'
import { inputs, type Payload } from '../../shared/ipc'
import { currentMembership, membership, defaults, usageBlocked } from './membership'
import { assessGate, pendingThread, type GateInput, type GateOptions } from './gate'
import { database } from '../../server/db.js'
import { vault } from '../agents/settings.js'
import { endpoint } from '../agents/api.js'
import {
  invitation as invitationShape,
  invited,
  inviteLink,
  onlyHere,
  readLink,
  refOf,
  projectAddress,
  type InvitationReply,
  type LinkProblem
} from '../../shared/organization/invitation'
import { founding, type Keyed } from './founding'
import { keyedCall, Refusal } from './keyed'
type Receipt = {
  task: import('../sessions/runner').RunPolicy & { body: string; attempt?: number }
  t: Thread
  state: string
  duration: number
  result: AgentResult
  reply: string
}
const savedConnection = inputs.connect.pick({ kind: true, url: true, key: true }).extend({
  device: z.string().uuid(),
  /** The key of the device is the only proof. There is no account at Supabase to sign in with. */
  keyed: z.boolean().optional(),
  session: z.object({ jwt: z.string(), refresh: z.string(), exp: z.number() }).optional()
})
type Connection = Pick<Payload<'connect'>, 'kind' | 'url' | 'key'> &
  Partial<Pick<Payload<'connect'>, 'email' | 'password' | 'admin'>> & {
    session?: { jwt: string; refresh: string; exp: number }
    keyed?: boolean
  }
const auth = z.object({ access_token: z.string(), refresh_token: z.string(), expires_in: z.number() })
const envelope = z.looseObject({
  version: z.literal(1),
  revoked: z.boolean().optional(),
  /** A change that was too large for one request. The same one again goes on with it. */
  left: z.boolean().optional(),
  skipped: z.number().int().nonnegative().optional(),
  org: z.string().uuid().optional(),
  authorize: z.string().optional(),
  connected: z.boolean().optional(),
  scope: z.string().optional()
})
type ResponseData = z.output<typeof envelope>
async function post(url: string, data: object, headers = {}) {
  const res = await fetch(endpoint(url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data),
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  })
  if (!res.ok) throw Error('HTTP ' + res.status)
  return res.json() as Promise<unknown>
}
async function request(c: Connection, action: string, p: object = {}): Promise<ResponseData> {
  let data
  if (c.kind === 'PostgreSQL' || (c.kind === 'Supabase' && action === 'migrate')) {
    const url = c.kind === 'PostgreSQL' ? c.url : c.admin
    if (!url) throw Error('PostgreSQL')
    const u = new URL(url)
    if (!['postgres:', 'postgresql:'].includes(u.protocol)) throw Error('PostgreSQL')
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) &&
      u.searchParams.get('sslmode') !== 'verify-full'
    )
      throw Error('sslmode=verify-full')
    const db = database(url)
    try {
      if (action === 'migrate') await db.migrate()
      data = await db.request(action === 'migrate' ? 'check' : action, p)
    } finally {
      await db.end()
    }
  } else if (c.kind === 'Supabase' && c.keyed) data = await keyedCall(c, action, p)
  else if (c.kind === 'Supabase') {
    const headers = { apikey: c.key }
    if (!c.session || c.session.exp < Date.now() + 15000) {
      const refresh = c.session?.refresh
      const a = auth.parse(
        await post(
          c.url + '/auth/v1/token?grant_type=' + (refresh ? 'refresh_token' : 'password'),
          refresh ? { refresh_token: refresh } : { email: c.email, password: c.password },
          headers
        )
      )
      c.session = { jwt: a.access_token, refresh: a.refresh_token, exp: Date.now() + a.expires_in * 1000 }
    }
    data = await post(
      c.url + '/rest/v1/rpc/shikaki_rpc',
      { action, p },
      { ...headers, Authorization: 'Bearer ' + c.session.jwt }
    )
  } else data = await post(c.url + '/rpc', { action, p })
  const result = envelope.safeParse(data)
  if (!result.success) throw Error('Schema version mismatch · 1')
  return result.data
}
function receipt({ task, t, state, result, reply, duration }: Receipt, include: boolean) {
  const u = result.usage || {}
  const event = {
    id: crypto.randomUUID(),
    ts: new Date().toISOString(),
    project: String(t.project),
    tool: t.provider === 'MCP' ? 'MCP' : '?',
    plugin: t.provider?.startsWith('@') ? t.provider.slice(1) : '?',
    playbook: task.playbook || '?',
    skill: task.skill || '?',
    denied: !!task.denied,
    retry: Number(task.attempt) > 0,
    provider: t.provider,
    ...(task.accountKind ? { accountKind: task.accountKind } : {}),
    model: t.model || 'default',
    ...require('../agents/usage.js').tokens(u),
    failed: state !== 'done',
    duration
  }
  if (include) event.content = { prompt: task.body.slice(0, 16000), reply: reply.slice(0, 16000) }
  return event
}
function csv(rows: Record<string, unknown>[]) {
  const cell = (v: unknown) =>
    '"' + (/^[\s=+\-@]/.test(String(v)) ? "'" : '') + String(v ?? '?').replaceAll('"', '""') + '"'
  return [Object.keys(rows[0] || {}), ...rows.map((r) => Object.values(r))]
    .map((row) => row.map(cell).join(','))
    .join('\r\n')
}
function organization({
  s,
  events,
  dialog,
  win,
  keys = vault(s),
  pace
}: Shell & { events: Events; keys?: ReturnType<typeof vault>; pace?: number }) {
  s.db.exec('create table if not exists outbox(id text primary key,org text,event text)')
  let info = currentMembership(s),
    busy = false,
    lastBlocked = usageBlocked(s, info),
    offline = false,
    epoch = 0,
    consent = s.read('consent', false)
  function restoreConnection(ciphertext: string) {
    try {
      return savedConnection.parse(JSON.parse(keys.unseal(ciphertext)))
    } catch {
      throw Error('Disconnected')
    }
  }
  const policyNow = () => ({ ...defaults, ...info?.policy })
  const include = () => consent && policyNow().content
  function verifyOrganization(data: ResponseData, expected?: string) {
    const state = membership.parse(data)
    if (expected && (state.org !== expected || (info?.org === expected && state.self !== info.self)))
      throw Error('Disconnected')
    if (state.schema && (!state.self || !state.rights || !state.layers)) throw Error('Disconnected')
  }
  function remember(data: ResponseData, gateway: boolean) {
    const state = membership.parse(data)
    if (state.turn == null) state.turn = state.org === info?.org ? info?.turn : 0
    if (gateway) s.set('loginChecked:' + state.org, Date.now())
    info = state
    s.set('org', info)
    if (
      !state.policy.content &&
      s.get(
        "select id from outbox where case when json_valid(event) then json_type(event,'$.content') is not null else 1 end limit 1"
      )
    )
      eraseContent()
  }
  function eraseContent() {
    s.run(
      "update outbox set event=case when json_valid(event) then json_remove(event,'$.content') else 'null' end"
    )
  }
  // Keep an older report from replacing a saved policy or rotating the same refresh token twice.
  let previous: Promise<unknown> = Promise.resolve()
  function perform(action: string, p: Record<string, unknown> = {}): Promise<ResponseData> {
    const generation = epoch
    const requestInOrder = async () => {
      if (generation !== epoch || !info) throw Error('Disconnected')
      const c = restoreConnection(s.read('connection', ''))
      if (action === 'sync' && !include()) {
        p.consent = false
        if (Array.isArray(p.events)) for (const event of p.events) delete event.content
      }
      const data = await request(c, action, { ...p, device: c.device }).catch((error: unknown) => {
        if (
          action === 'sync' &&
          generation === epoch &&
          info &&
          c.kind === 'Gateway' &&
          error instanceof Error &&
          error.message === 'HTTP 403'
        )
          s.set('loginDenied:' + info.org, true)
        throw error
      })
      if (generation !== epoch || !info) throw Error('Disconnected')
      if (data.revoked === true) {
        revokeLocal(info.org)
      }
      verifyOrganization(data, info.org)
      if (action === 'sync' && c.kind === 'Gateway') s.set('loginDenied:' + info.org, false)
      if (c.kind === 'Supabase') s.set('connection', keys.seal(JSON.stringify(c)))
      remember(data, c.kind === 'Gateway')
      if (data.library) distribution(s, data.library)
      // Any answer proves the connection. The screens need not wait for the next regular report.
      if (action !== 'sync' && (offline || lastBlocked !== usageBlocked(s, info))) {
        offline = false
        lastBlocked = usageBlocked(s, info)
        events('refresh')
      }
      return data
    }
    const result = previous.then(requestInOrder)
    previous = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }
  /** A change that takes more than one request where there is a lot to remove. */
  async function throughout(action: string, p: Record<string, unknown> = {}) {
    for (let round = 0; ; round++) {
      const data = await perform(action, p)
      if (!data.left || round > 10000) return data
    }
  }
  async function sync() {
    if (!info || busy || !s.read('connection')) return
    busy = true
    let hadEntries = false
    const before = offline,
      prior = info,
      gen = epoch
    try {
      const id = info.org
      const entries = s.all('select * from outbox where org=? order by rowid limit 12', id)
      const list = entries.flatMap((row) => {
        try {
          const value = JSON.parse(String(row.event))
          return value && typeof value === 'object' && !Array.isArray(value) ? [value] : []
        } catch {
          return []
        }
      })
      if (!include()) for (const row of list) delete row.content
      const result = await perform('sync', { events: list, consent: include() }).catch(
        async (error: unknown) => {
          // Older gateways may reject an entire batch. Fetch the policy without acknowledging it.
          if (gen !== epoch || !list.length || !(error instanceof Error) || error.message !== 'HTTP 400')
            throw error
          await perform('sync', { events: [], consent: false })
          return null
        }
      )
      if (gen !== epoch) return
      offline = false
      if (result)
        s.transaction(() => {
          for (const row of entries) s.run('delete from outbox where org=? and id=?', id, String(row.id))
          const skipped = entries.length - list.length + (result.skipped ?? 0)
          if (skipped) s.set('skipped:' + id, s.read('skipped:' + id, 0) + skipped)
        })
      hadEntries = entries.length > 0
    } catch {
      if (gen === epoch) offline = true
    } finally {
      busy = false
      if (gen === epoch) {
        const blocked = usageBlocked(s, info)
        const changed =
          blocked !== lastBlocked || offline !== before || JSON.stringify(info) !== JSON.stringify(prior)
        lastBlocked = blocked
        if (hadEntries || changed) events('refresh')
      }
    }
  }
  /** What belongs to no folder runs in an empty place of its own, which nobody has to trust first. */
  function guard(
    t: import('../../shared/model').Thread,
    task: import('../sessions/runner').RunPolicy,
    place?: string
  ) {
    const decision = assessGate(s, info, policyNow(), t, task, place)
    if (!decision.gate.allowed) throw decision.error ?? Error('Policy')
    task.rules = decision.sources
    task.review = decision.gate.approval
    if (!info) return
    task.isolated = !policyNow().plugins
    task.playbook = s.read('playbook:' + info.org + ':' + t.id, '')
    task.org = info.org
    task.epoch = epoch
    task.include = include()
  }
  function gate(t: GateInput, options?: GateOptions) {
    return assessGate(s, info, policyNow(), pendingThread(t, options?.pendingModel), {}, options?.trustedPath)
      .gate
  }
  function finish(ctx: Receipt) {
    if (!info || ctx.task.org !== info.org || ctx.task.epoch !== epoch) return
    const item = receipt(ctx, !!ctx.task.include && include())
    s.run('insert into outbox values(?,?,?)', item.id, info.org, JSON.stringify(item))
    if (ctx.t.id && ctx.state === 'done')
      s.set('latest:' + info.org + ':' + ctx.t.id, { id: item.id, value: 'none' })
    void sync()
  }
  const profilesSchema = z
    .record(
      z.string(),
      z.object({
        name: z.string(),
        connection: z.string(),
        self: z.string().optional(),
        gateway: z.boolean().optional()
      })
    )
    .default({})
  const latest = inputs.outcome.pick({ id: true, value: true }).optional()
  const profiles = () => s.load('memberships', profilesSchema)
  function saveAccount() {
    if (!info || !s.read('connection')) return
    s.set('memberships', {
      ...profiles(),
      [info.org]: {
        name: info.name,
        self: info.self,
        gateway: !!info.schema,
        connection: s.read('connection', '')
      }
    })
  }
  function forget(id: string) {
    const others = profiles()
    delete others[id]
    s.set('memberships', others)
    s.run('delete from outbox where org=?', id)
    s.set('skipped:' + id, 0)
    s.run('DELETE FROM settings WHERE k GLOB ?', 'toolKey:' + id + '*')
    s.set('installed:' + id, null)
    s.set('library:' + id, null)
    s.set('address:' + id, null)
    const accounts: import('../../shared/integrations/catalog').Account[] = s.load('accounts', accountsSchema)
    for (const account of accounts.filter((a) => a.organization === id)) {
      s.run('DELETE FROM settings WHERE k GLOB ?', 'inbox:' + account.id + ':*')
      s.set('grant:' + account.id, null)
      s.set('letters:' + account.id, null)
    }
    s.set(
      'accounts',
      accounts.filter((a) => a.organization !== id)
    )
  }
  function revokeLocal(id: string): never {
    // Keep the active membership blocked until the user explicitly leaves it.
    s.transaction(() => {
      s.set('loginDenied:' + id, true)
      if (info?.org === id) {
        epoch++
        s.set('connection', null)
        s.set('consent', (consent = false))
      }
      forget(id)
    })
    events('refresh')
    throw Error('Disconnected')
  }
  function deactivate(remove: boolean) {
    if (remove && info) forget(info.org)
    else saveAccount()
    epoch++
    s.set('org', (info = null))
    s.set('connection', null)
    s.set('consent', (consent = false))
    offline = false
  }
  /** Makes a new membership the current one. The one before stays in the list. */
  function settle(data: ResponseData, connection: z.input<typeof savedConnection>) {
    verifyOrganization(data)
    saveAccount()
    epoch++
    s.set('connection', keys.seal(JSON.stringify(connection)))
    s.set('consent', (consent = false))
    s.set('loginDenied:' + data.org, false)
    remember(data, connection.kind === 'Gateway')
    offline = false
  }
  const belongs = (id: string) => id === info?.org || Object.hasOwn(profiles(), id)
  const setup = founding({
    s,
    keys,
    tell: (state) => events('founding', state),
    known: belongs,
    async adopt(c) {
      const generation = epoch
      const data = await request(c, 'sync', { device: c.device, events: [], consent: false })
      if (data.revoked) throw new Refusal('invalid')
      if (generation !== epoch || !data.org) throw Error('Disconnected')
      // The app may have ended right after this was done before.
      if (belongs(data.org)) return
      settle(data, c)
      events('refresh')
    },
    pace
  })
  const joining = z.object({ trace: z.string(), device: z.string(), invited }).nullish().catch(undefined)
  /** Where a link leads, and joining it once the person agreed. Looking uses nothing up. */
  async function invitation({ command }: Payload<'invitation'>): Promise<InvitationReply> {
    const failed = (problem: LinkProblem): InvitationReply => ({ status: 'failed', problem })
    const link = readLink(command.link)
    if (!link) return failed('link')
    if (link.kind === 'Gateway') return { status: 'fill', url: link.url, code: link.code }
    const at = { url: projectAddress(link.ref), key: link.key }
    // The answer may get lost after the invitation was used, so a second try brings the same key.
    // That key belongs to this project, and a link that only looks alike never gets to see it.
    const trace = createHash('sha256')
      .update(JSON.stringify([at.url, at.key, link.code]))
      .digest('hex')
    const last = s.load('joining', joining)
    const again = last?.trace === trace ? last : undefined
    const host = new URL(at.url).host
    try {
      let shown = again?.invited
      if (command.do === 'look' || !shown) {
        // Opening a link asks about the invitation and tells nothing about this computer or the person.
        const reply = z
          .object({ invitation: invited })
          .safeParse(await keyedCall(at, 'invitation', { invite: link.code }))
        if (!reply.success) return failed('server')
        shown = reply.data.invitation
      }
      if (belongs(shown.org)) return failed('known')
      if (command.do === 'look') return { status: 'shown', invited: shown, host }
      if (shown.org !== command.org || host !== command.host) return failed('changed')
      const generation = epoch
      const c: Keyed = {
        kind: 'Supabase',
        ...at,
        device: again ? keys.unseal(again.device) : crypto.randomUUID(),
        keyed: true
      }
      if (!again) s.set('joining', { trace, device: keys.seal(c.device), invited: shown })
      const data = await request(c, 'register', { device: c.device, invite: link.code })
      if (generation !== epoch || !data.org) return failed('server')
      s.set('joining', null)
      if (belongs(data.org)) return failed('known')
      if (data.org !== command.org) return failed('changed')
      settle(data, c)
      events('refresh')
      return { status: 'joined' }
    } catch (error) {
      if (!(error instanceof Refusal)) return failed('server')
      const { reason } = error
      // It was this computer that used it. What it showed before is shown again.
      if (reason === 'invalid' && again && command.do === 'look')
        return { status: 'shown', invited: again.invited, host }
      if (again && (reason === 'invalid' || reason === 'late')) s.set('joining', null)
      if (reason === 'invalid') return failed('used')
      if (reason === 'late' || reason === 'paused' || reason === 'limit' || reason === 'network')
        return failed(reason)
      // A project that was removed, or a public key that was replaced.
      return failed(reason === 'absent' || reason === 'key' ? 'link' : 'server')
    }
  }
  /**
   * Puts the address next to the code, so that one text is enough to join. An address that only works
   * on this computer needs another one in its place, and until there is one the code stays alone.
   */
  function linkFor(code: string) {
    const { kind, url, key } = restoreConnection(s.read('connection', ''))
    const address = s.read('address:' + info?.org, '') || (onlyHere(url) ? '' : url)
    const link = invitationShape.safeParse(
      kind === 'Gateway' ? { kind, url: address, code } : { kind, ref: refOf(url), key, code }
    )
    return link.success ? inviteLink(link.data) : code
  }
  const browser = browserLogin()
  async function companyLogin({
    command
  }: Payload<'companyLogin'>): Promise<import('../../shared/organization/login').LoginReply> {
    if (command.action === 'cancel') {
      browser.cancel()
      return { status: 'cancelled' }
    }
    const target = 'target' in command ? command.target : { active: true }
    const existing = 'profile' in target ? target.profile : 'active' in target ? info?.org : undefined
    const account = existing ? profiles()[existing] : undefined
    const stored =
      'url' in target
        ? undefined
        : restoreConnection('profile' in target ? (account?.connection ?? '') : s.read('connection', ''))
    if (stored && stored.kind !== 'Gateway') throw Error('Gateway')
    const base = 'url' in target ? gatewayAddress(target.url) : stored!.url
    // Approval consumes the invitation. Remember only a scoped lookup of the public organization ID.
    const hint =
      'code' in target && target.code.length === 64
        ? 'joinHint:' +
          createHash('sha256')
            .update(JSON.stringify([base, target.code]))
            .digest('hex')
        : undefined
    const pending = hint ? s.read(hint, '') : ''
    const who = pending
      ? { org: pending }
      : 'code' in target
        ? target.code.length === 36
          ? { org: target.code }
          : { invite: target.code }
        : { device: stored!.device }
    const generation = epoch
    if (command.action === 'signin' || command.action === 'enable') keys.seal(crypto.randomUUID())
    const rpc = async (action: string, body: object) => {
      if (generation !== epoch) throw Error('Disconnected')
      const result = await request({ kind: 'Gateway', url: base, key: '' }, action, body)
      if (generation !== epoch) throw Error('Disconnected')
      if (hint && action === 'exchangeLogin' && result.status === 'pending' && result.org)
        s.set(hint, result.org)
      return result
    }
    const reply = await browser.start(command, base, who, rpc, async ({ org, self, device }) => {
      if (
        generation !== epoch ||
        (existing
          ? org !== existing || self !== (existing === info?.org ? info.self : account?.self)
          : info?.org === org || Object.hasOwn(profiles(), org))
      )
        throw Error('Disconnected')
      const c = { kind: 'Gateway', url: base, key: '', device } as const
      const sealed = keys.seal(JSON.stringify(c))
      // Save a rotated credential before the first sync so a transient outage cannot strand an owner.
      if (existing === org) {
        if (info?.org === org) s.set('connection', sealed)
        if (account) s.set('memberships', { ...profiles(), [org]: { ...account, connection: sealed } })
      }
      const data = await request(c, 'sync', { device, events: [], consent: false })
      if (generation !== epoch) throw Error('Disconnected')
      if (data.revoked === true) revokeLocal(org)
      if (self !== data.self) throw Error('Disconnected')
      verifyOrganization(data, org)
      distribution(s, data.library, org)
      if (info?.org !== org) {
        saveAccount()
        s.set('consent', (consent = false))
      }
      epoch++
      s.set('connection', sealed)
      if (hint) s.set(hint, null)
      s.set('loginDenied:' + org, false)
      remember(data, c.kind === 'Gateway')
      offline = false
      saveAccount()
    })
    if (reply.status === 'transferred' && generation === epoch) {
      await perform('sync', { events: [], consent: false })
      events('refresh')
    }
    return reply
  }
  const actions = {
    companyLogin: [inputs.companyLogin, companyLogin] as const,
    connectorApp: [
      inputs.connectorApp,
      async (p: Payload<'connectorApp'>) =>
        publicApplication.parse((await perform('connectorApp', p)).application)
    ] as const,
    preset: [
      inputs.preset,
      async (p: Payload<'preset'>) => presetResult.parse((await perform('preset', p)).preset)
    ] as const,
    operations: [
      inputs.operations,
      async ({ command }: Payload<'operations'>) => {
        const { action, ...args } = command
        return operations.parse(await perform(action, args))
      }
    ] as const,
    statistics: [
      inputs.statistics,
      async (p: Payload<'statistics'>) => statistics.parse((await perform('statistics', p)).statistics)
    ] as const,
    allocate: [inputs.allocate, (p: Payload<'allocate'>) => perform('allocate', p)] as const,
    privacy: [inputs.privacy, (p: Payload<'privacy'>) => perform('privacy', p)] as const,
    scopeRules: [
      inputs.scopeRules,
      async (p: Payload<'scopeRules'>) => Number((await perform('scopeRules', p)).affected)
    ] as const,
    exchange: [
      inputs.exchange,
      async ({ command }: Payload<'exchange'>) => {
        const { action, ...p } = command
        const response = await perform(action, p)
        return sharedWork.array().parse(response.exchange)
      }
    ] as const,
    directory: [
      inputs.directory,
      async ({ command }: Payload<'directory'>) => {
        if (!info?.schema) throw Error('Gateway')
        const { action, ...payload } = command
        const result = directoryResult.parse(await perform(action, payload))
        return { ...result, links: result.links.map(linkFor) }
      }
    ] as const,
    membership: [
      inputs.membership,
      async ({ id }: Payload<'membership'>) => {
        if (!id) {
          deactivate(false)
          return
        }
        const generation = epoch
        const profile = profiles()[id]
        const c = restoreConnection(profile.connection)
        const data = await request(c, 'sync', { device: c.device, events: [], consent: false })
        if (generation !== epoch) throw Error('Disconnected')
        if (data.revoked === true) revokeLocal(id)
        verifyOrganization(data, id)
        if (profile.self && profile.self !== data.self) throw Error('Disconnected')
        if (data.schema) distribution(s, data.library, id)
        deactivate(false)
        s.set('connection', keys.seal(JSON.stringify(c)))
        s.set('loginDenied:' + id, false)
        remember(data, c.kind === 'Gateway')
      }
    ] as const,
    connect: [
      inputs.connect,
      async (raw: Payload<'connect'>) => {
        const c: Connection & Payload<'connect'> = { ...raw, url: raw.url.replace(/\/$/, '') },
          device = crypto.randomUUID()
        if (c.action === 'register') keys.seal(device)
        const generation = epoch
        let data
        try {
          data = await request(c, c.action, {
            device,
            bootstrap: c.bootstrap,
            name: c.name,
            person: c.person,
            team: c.team,
            invite: c.invite
          })
        } catch (e) {
          throw Error(
            String(e).includes('version') ? 'Schema version mismatch · 1' : 'Connection / migration'
          )
        }
        if (c.action === 'register') {
          if (
            !data.org ||
            generation !== epoch ||
            data.org === info?.org ||
            Object.hasOwn(profiles(), data.org)
          )
            throw Error('Disconnected')
          settle(data, { kind: c.kind, url: c.url, device, key: c.key, session: c.session })
        }
        return data.version
      }
    ] as const,
    disconnect: [inputs.disconnect, () => deactivate(true)] as const,
    consent: [
      inputs.consent,
      (p: Payload<'consent'>) => {
        s.set('consent', (consent = p.enabled))
        if (!consent) eraseContent()
      }
    ] as const,
    outcome: [
      inputs.outcome,
      async (p: Payload<'outcome'>) => {
        if (!info) throw Error('Policy')
        const key = 'latest:' + info.org + ':' + p.sid
        if (s.load(key, latest)?.id !== p.id) throw Error('File changed')
        await perform('outcome', { id: p.id, value: p.value })
        if (s.load(key, latest)?.id === p.id) s.set(key, { id: p.id, value: p.value })
      }
    ] as const,
    report: [
      inputs.report,
      async () => ({ ...report.parse(await perform('report')), policy: policyNow() })
    ] as const,
    invite: [
      inputs.invite,
      async (p: Payload<'invite'>) => {
        const reply = await perform('invite', p)
        const code = z.string().parse(reply.invite)
        // Elsewhere people need an account, or the address of the database, and a link would not do.
        return reply.keyed === true && restoreConnection(s.read('connection', '')).kind === 'Supabase'
          ? linkFor(code)
          : code
      }
    ] as const,
    founding: [inputs.founding, ({ command }: Payload<'founding'>) => setup.act(command)] as const,
    invitation: [inputs.invitation, invitation] as const,
    linkAddress: [
      inputs.linkAddress,
      ({ url, codes }: Payload<'linkAddress'>) => {
        if (!info?.schema) throw Error('Gateway')
        if (onlyHere(url)) throw Error('Address')
        s.set('address:' + info.org, url.replace(/\/$/, ''))
        return codes.map(linkFor)
      }
    ] as const,
    revoke: [inputs.revoke, (p: Payload<'revoke'>) => perform('revoke', p)] as const,
    withdrawInvite: [
      inputs.withdrawInvite,
      (p: Payload<'withdrawInvite'>) => perform('withdraw', p)
    ] as const,
    policy: [inputs.policy, (p: Payload<'policy'>) => throughout('policy', p)] as const,
    purge: [
      inputs.purge,
      async () => {
        await throughout('purge')
        s.run('delete from outbox')
      }
    ] as const,
    csv: [
      inputs.csv,
      async (p: Payload<'csv'>) => {
        const d = await dialog.showSaveDialog(win, { defaultPath: 'usage.csv' })
        if (!d.canceled) await require('node:fs/promises').writeFile(d.filePath, csv(p.rows))
      }
    ] as const
  }
  function summary(sid?: number) {
    // A directly connected database has no departments, rights or minimum, but the screens may count on them.
    const state: OrganizationState | null | undefined = info && {
      ...info,
      self: info.self ?? '',
      rights: info.rights ?? [],
      funds: info.funds ?? [],
      minimum: info.minimum ?? 0,
      spent: info.spent ?? null,
      known: info.known ?? info.spent ?? 0,
      latest: s.load('latest:' + info.org + ':' + sid, latest),
      policy: policyNow(),
      offline,
      consent,
      blocked: usageBlocked(s, info),
      skipped: s.read('skipped:' + info.org, 0),
      pending: Number(s.get('select count(*) n from outbox where org=?', info.org).n)
    }
    return {
      memberships: Object.entries(profiles())
        .filter(([id]) => id !== info?.org)
        .map(([id, value]) => ({ id, name: value.name, gateway: value.gateway })),
      org: state
    }
  }
  return { summary, sync, guard, gate, finish, actions, policyNow, perform }
}
export { organization, request, defaults, receipt, csv }
