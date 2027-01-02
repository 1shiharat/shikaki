import { z } from 'zod'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  isolated,
  storedAccount,
  limit,
  usable,
  type Accounts,
  type Limit,
  type Registration,
  type Totals
} from '../../shared/aiAccounts'
import { apis } from '../../shared/apis'
import { commands } from '../../shared/catalog'
import { inputs, type Payload } from '../../shared/ipc'
import type { AgentOptions, Thread } from '../../shared/model'
import type { Completion } from '../sessions/runner'
import type { Store } from '../context'
import { inspect, type Inspected } from './identity'
import type { Allowance } from './limits'
import { logins } from './logins'
import { askAllowance, forward, joined, questions, tells, tooOld } from './quota'
import { tokens } from './usage'
import { vault } from './settings'

const records = z.array(storedAccount).default([])
const secret = z.object({ url: z.string(), secret: z.string() })
/** What is stored comes from other versions as well, so whatever cannot be read is left out. */
const quota = z
  .object({
    seen: z.number(),
    /** When everything there is was told. An answer may only tell a part of it. */
    whole: z.number().optional(),
    plan: z.string().optional(),
    limits: z.array(z.unknown())
  })
  .transform(({ whole, limits: items, ...about }) => {
    const limits = items.flatMap((x) => {
      const { data } = limit.safeParse(x)
      return data && (data.unit !== 'claude' || data.blocked || data.remaining !== undefined) ? [data] : []
    })
    // Only a list that was empty from the start says that there is nothing.
    return { ...about, limits, whole: limits.length || !items.length ? whole : undefined }
  })
  .optional()
  .catch(undefined)
const profileKey = 'ai.registrations'
const binding = (provider: string, id: string) => provider + ':' + id
const supports = (p: string) => Object.hasOwn(apis, p) || Object.hasOwn(commands, p)
type Policy = { accountKinds?: string[] }
function profiles(s: Store) {
  const file = s.db.location()
  if (!file) throw Error('Storage')
  return path.join(path.dirname(file), 'ai-profiles')
}
const homes: Record<string, string> = { claude: 'CLAUDE_CONFIG_DIR', codex: 'CODEX_HOME' }
const signIns: Record<string, string> = {
  claude: 'claude auth login',
  codex: 'codex login',
  antigravity: 'agy login',
  copilot: 'copilot login',
  cursor: 'cursor-agent login',
  opencode: 'opencode auth login',
  kimi: 'kimi login',
  amp: 'amp login',
  grok: 'grok login',
  devin: 'devin auth login',
  kiro: 'kiro-cli login',
  rovo: 'acli rovodev auth login'
}
/** Signing in by hand. Without its own place, an added account would replace the login of the computer. */
function loginCommand(s: Store, provider: string, id: string) {
  const words = signIns[provider]
  if (id === 'default' || !isolated.includes(provider)) return words
  const place = path.join(profiles(s), id)
  return process.platform === 'win32'
    ? `$env:${homes[provider]}='${place.replaceAll("'", "''")}'; ${words}`
    : `${homes[provider]}='${place.replaceAll("'", "'\\''")}' ${words}`
}
function managedPath(s: Store, id: string, create = false) {
  const base = profiles(s)
  const dir = path.join(base, z.string().uuid().parse(id))
  for (const target of [base, dir]) {
    if (create) fs.mkdirSync(target, { recursive: true, mode: 0o700 })
    const info = fs.lstatSync(target, { throwIfNoEntry: false })
    if (info && (!info.isDirectory() || info.isSymbolicLink())) throw Error('Profile path')
  }
  return dir
}
function environment(s: Store, account?: Registration) {
  const env = { ...process.env }
  if (account && isolated.includes(account.provider)) {
    for (const key of Object.keys(env))
      if (/^(ANTHROPIC|CLAUDE|CODEX|OPENAI|AZURE|AWS|GOOGLE|CLOUDSDK|VERTEX|BEDROCK|OTEL)/i.test(key))
        delete env[key]
    env[homes[account.provider]] = managedPath(s, account.id, true)
  }
  return env
}
function usage(s: Store, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const week = new Date(start)
  week.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  const periods = [start, week, new Date(now.getFullYear(), now.getMonth(), 1)].map((date) => {
    const rows = s.all<Totals & { account: string }>(
      'select account,count(*) calls,case when count(tokens)=count(*) then sum(tokens) end tokens,case when count(cost)=count(*) then sum(cost) end cost from ai_usage where ts>=? group by account',
      date.getTime()
    )
    return new Map(rows.map(({ account, ...totals }) => [account, totals]))
  })
  return (key: string) => periods.map((period) => period.get(key) ?? { calls: 0, tokens: null, cost: null })
}
type Uses = (sid: number) => boolean
type Listener = {
  /** A login began, went on or ended. */
  changed: () => void
  /** What runs with an earlier login has to begin again. Background work ends only where somebody agreed. */
  replaced: (uses: Uses, ends: Uses) => void
  /** The conversation of everything that goes on in the background. */
  beside?: (uses: Uses) => number[]
  /** Asks the process that just answered what is left, which needs no other one. */
  usage?: (sid: number) => Promise<Allowance | null | undefined>
}
export function accounts(
  s: Store,
  policy: () => Policy,
  config: AgentOptions['config'],
  keys = vault(s),
  on: Listener = { changed: () => undefined, replaced: () => undefined }
) {
  const { seal, unseal } = keys
  const pending = logins(on.changed)
  const asked = questions(on.changed)
  const inspected = new Map<string, Inspected & { at: number }>()
  const registrations = () => s.load(profileKey, records)
  const active = new Map<number, string>()
  const leases = new Map<string, number>()
  function acquire(id: string) {
    leases.set(id, (leases.get(id) || 0) + 1)
    return () => leases.set(id, Math.max(0, (leases.get(id) || 1) - 1))
  }
  function resolve(provider: string, id: string) {
    if (id === 'default') return
    const record = registrations().find((r) => r.id === id && r.provider === provider && !r.removed)
    if (!record) throw Error('Choose account')
    return record
  }
  function roots(t: Thread) {
    const paths = [t.root]
    for (
      let parent = s.read('parent:' + t.root, '');
      parent && !paths.includes(parent);
      parent = s.read('parent:' + parent, '')
    )
      paths.push(parent)
    return paths
  }
  function rules(t: Thread | null) {
    const [root, ...parents] = t ? roots(t) : []
    const work = !!t && s.read('ai.work:' + root, false)
    const inherited = parents.some((parent) => s.read('ai.work:' + parent, false))
    const kinds = policy().accountKinds
    return {
      work,
      inherited,
      allowed: (kind: string) =>
        ((!work && !inherited) || kind === 'work') && (!kinds?.length || kinds.includes(kind))
    }
  }
  function selection(t: Thread | null, provider: string) {
    const global = s.read('ai.global:' + provider, 'default')
    if (!t) return { global, folder: '', thread: '', current: global }
    const folder =
      roots(t)
        .map((root) => s.read('ai.folder:' + provider + ':' + root, ''))
        .find(Boolean) || ''
    const thread = s.read('ai.thread:' + provider + ':' + t.id, '')
    return { global, folder, thread, current: thread || folder || global }
  }
  function choose(t: Thread, terminal = false) {
    if (!supports(t.provider) && !terminal) return { id: 'default', account: undefined }
    const id = selection(t, t.provider).current
    const account = resolve(t.provider, id)
    if (!rules(t).allowed(account?.kind || 'default')) throw Error('Policy')
    return { id, account }
  }
  const replaced = new Map<string, number>()
  /** Keeps what is left, unless another login has taken the place of the one that was asked. */
  function keeper(key: string) {
    const login = replaced.get(key)
    return (items: Limit[], all?: Allowance) => {
      if (replaced.get(key) !== login || (!items.length && !all)) return
      const old = s.load('ai.limits:' + key, quota)
      const seen = Date.now()
      const fresh = items.map(({ refused: _, ...x }) => ({ ...x, at: seen }))
      const before = old?.limits.map((x) => ({ ...x, at: x.at ?? old.seen }))
      s.set('ai.limits:' + key, {
        seen,
        whole: all ? seen : old?.whole,
        plan: all ? all.plan : old?.plan,
        limits: all ? fresh : joined(before ?? [], fresh)
      })
    }
  }
  const users =
    (provider: string, id: string): Uses =>
    (sid) =>
      s.get<{ provider: string } | undefined>('select provider from threads where id=?', sid)?.provider ===
        provider && s.read('ai.last:' + sid, 'default') === id
  const beside = (provider: string, id: string) => on.beside?.(users(provider, id)) ?? []
  /** Nothing an earlier login told is kept, and what it still tells is not taken. */
  function drop(key: string) {
    replaced.set(key, (replaced.get(key) ?? 0) + 1)
    s.run('delete from settings where k=?', 'ai.limits:' + key)
  }
  async function look(provider: string, id: string, signal?: AbortSignal) {
    const key = binding(provider, id)
    const login = replaced.get(key)
    const found = await inspect(provider, environment(s, resolve(provider, id)), signal)
    const { state, who } = found
    if (signal?.aborted || replaced.get(key) !== login) return { ...found, anew: false }
    const before = inspected.get(key)
    const fit = usable(state)
    inspected.set(key, { ...found, who: fit ? who : before?.who, at: Date.now() })
    const left = state === 'loginAI' && before?.state !== 'loginAI'
    const other = fit && !!before?.who && !!who && before.who !== who
    const back = fit && !!before && !usable(before.state)
    // Somebody else may have signed in where nobody could look.
    if (left || other || (back && (!who || before.who !== who))) drop(key)
    if (left || other) on.replaced(users(provider, id), () => false)
    if (!left && !other && !back) return { ...found, anew: false }
    asked.anew(key)
    on.changed()
    return { ...found, anew: fit }
  }
  /** Asks what is left. After an answer, the process that gave it knows best. */
  function refresh(provider: string, id: string, auto: boolean, sid?: number) {
    const key = binding(provider, id)
    const account = resolve(provider, id)
    if (tells(provider) !== 'ask') throw Error('Unsupported CLI')
    // Only the person may cause a page to open, and what the rules forbid is not looked at in passing.
    if (auto && (forward(provider) || !rules(null).allowed(account?.kind || 'default'))) return
    if (pending.view(key)) return
    return asked.ask(key, auto, async (signal, asks) => {
      const release = acquire(id)
      try {
        if (sid !== undefined) {
          const keep = keeper(key)
          const gone = new Promise<undefined>((ok) => signal.addEventListener('abort', () => ok(undefined)))
          const near = await Promise.race([on.usage?.(sid), gone])
          // The conversation may have gone on with another account in the meantime.
          if (near === null || signal.aborted || (near && s.read('ai.last:' + sid, 'default') !== id)) return
          if (near) {
            asks()
            keep(near.limits, near)
            inspected.set(key, { ...inspected.get(key), state: 'readyAI', at: Date.now() })
            return
          }
        }
        const before = inspected.get(key)
        const known = auto && usable(before?.state) && Date.now() - before!.at < 30000
        const { state, version } = known ? before! : await look(provider, id, signal)
        if (signal.aborted || !usable(state)) return
        if (tooOld(provider, version)) return 'limitOld'
        const keep = keeper(key)
        asks()
        const all = await askAllowance(provider, environment(s, account), signal)
        if (signal.aborted) return
        if (!all) return 'limitUnread'
        keep(all.limits, all)
      } finally {
        release()
      }
    })
  }
  /** An answer may have told everything already. */
  function afterAnswer(provider: string, id: string, sid: number | undefined, told: Set<string | undefined>) {
    if (tells(provider) !== 'ask') return
    const known = s.load('ai.limits:' + binding(provider, id), quota)
    if (known?.whole && known.limits.every((x) => told.has(x.id))) return
    void refresh(provider, id, true, sid)
  }
  function replace(provider: string, id: string, ends: Uses) {
    const key = binding(provider, id)
    drop(key)
    inspected.delete(key)
    void asked.forget(key)
    on.replaced(users(provider, id), ends)
  }
  function configuration(account?: Registration): AgentOptions['config'] {
    if (!account || !Object.hasOwn(apis, account.provider)) return config
    const value = s.load('ai.key:' + account.id, secret)
    const key = unseal(value.secret)
    if (!key) throw Error('Key storage unavailable')
    return (provider) => {
      if (provider !== account.provider) throw Error('Policy')
      return { key, url: value.url }
    }
  }
  function meter(t: Thread, id: string) {
    const key = binding(t.provider, id)
    return {
      limits: keeper(key),
      record: (task: number | undefined, result: Completion['result']) => {
        if (!supports(t.provider)) return
        const { input, output } = tokens(result.usage)
        s.run(
          'insert or ignore into ai_usage values(?,?,?,?,?)',
          task ?? s.get<{ id: number }>('select min(0,coalesce(min(task),0))-1 id from ai_usage').id,
          key,
          Date.now(),
          input == null || output == null ? null : input + output,
          result.cost ?? null
        )
      }
    }
  }
  function draft(t: Thread) {
    const { id, account } = choose(t)
    const settings = configuration(account)(t.provider)
    return {
      settings,
      env: environment(s, account),
      kind: account?.kind || ('default' as const),
      acquire: () => acquire(id),
      ...meter(t, id)
    }
  }
  function prepare(t: Thread, first: number) {
    const { id, account } = choose(t)
    const activity = meter(t, id)
    const last = s.read('ai.last:' + t.id, 'default')
    const changed = last !== id
    if (changed) {
      s.set('ai.first:' + t.id, first)
      s.set('ai.last:' + t.id, id)
      t.remote = null
      s.run('update threads set remote=null where id=?', t.id)
    }
    const floor = s.read('ai.first:' + t.id, 0)
    const env = environment(s, account)
    const selected = configuration(account)
    active.set(t.id, id)
    const release = acquire(id)
    const told = new Set<string | undefined>()
    const key = binding(t.provider, id)
    const login = replaced.get(key)
    return {
      env,
      kind: supports(t.provider) ? account?.kind || ('default' as const) : undefined,
      config: selected,
      floor,
      limits: (items: Limit[]) => {
        for (const x of items) told.add(x.id)
        activity.limits(items)
      },
      finish: ({ task, result }: Completion) => {
        if (active.get(t.id) !== id) return
        activity.record(task.id, result)
        release()
        active.delete(t.id)
        // The process may still have the login it began with.
        afterAnswer(t.provider, id, replaced.get(key) === login ? t.id : undefined, told)
      }
    }
  }
  function terminal(t: Thread) {
    const { id, account } = choose(t, true)
    const env = environment(s, account)
    return { env, release: acquire(id), id }
  }
  function summary(t: Thread | null, providers: string[]): Accounts {
    const { work, inherited, allowed } = rules(t)
    const permitted = rules(null).allowed
    const scoped: Accounts['scoped'] = {}
    const totals = usage(s)
    const added = registrations()
    const names = [
      ...new Set([...providers, ...isolated, ...added.map((a) => a.provider), ...(t ? [t.provider] : [])])
    ].filter(supports)
    const defaults = names.map((provider) => {
      scoped[provider] = selection(t, provider)
      return { id: 'default', provider, kind: 'default' as const, name: '', color: '#818995', removed: false }
    })
    const list = [...defaults, ...added].map((a) => {
      const key = binding(a.provider, a.id),
        data = s.load('ai.limits:' + key, quota)
      // A part of a plan begins anew, and only the next question tells how full it is. Counts are over.
      const limits = data?.limits.filter((v) => v.unit === 'plan' || !v.reset || v.reset > Date.now()) ?? []
      return {
        ...a,
        allowed: allowed(a.kind),
        permitted: permitted(a.kind),
        login: pending.view(key),
        command: loginCommand(s, a.provider, a.id),
        state: inspected.get(key)?.state,
        version: inspected.get(key)?.version,
        plan: data?.plan,
        seen: data && Math.min(...(limits.length ? limits.map((v) => v.at ?? data.seen) : [data.seen])),
        whole: !!data?.whole && (limits.length > 0 || !data.limits.length),
        limits,
        tells: tells(a.provider),
        ...asked.view(key),
        beside: beside(a.provider, a.id).length,
        totals: totals(key)
      }
    })
    return {
      list,
      scoped,
      work,
      inherited,
      running: t ? active.get(t.id) : undefined,
      notify: s.read('ai.notify', true),
      changed: !!t && s.read('ai.last:' + t.id, 'default') !== (scoped[t.provider]?.current || 'default')
    }
  }
  async function change({ change: p }: Payload<'aiAccount'>) {
    if (p.action === 'add') {
      const { provider, name, color, kind } = p
      const id = randomUUID()
      if (Object.hasOwn(apis, provider)) {
        if (!p.key) throw Error('API key')
        const url = s.load(provider, z.object({ url: z.string() }).optional())?.url ?? apis[provider]
        if (!url) throw Error('URL')
        const value = seal(p.key)
        if (unseal(value) !== p.key) throw Error('Key storage unavailable')
        s.set('ai.key:' + id, { url, secret: value })
      } else if (isolated.includes(provider) && !p.key) managedPath(s, id, true)
      else throw Error('Unsupported CLI')
      s.set(profileKey, [...registrations(), { provider, id, name, color, kind, removed: false }])
      return id
    }
    if (p.action === 'manage') {
      const provider = registrations().find((a) => a.id === p.id)?.provider
      if (!provider) throw Error('Choose account')
      const key = binding(provider, p.id)
      const waits = () => {
        if (pending.view(key)) throw Error('Login waiting')
      }
      waits()
      do await asked.forget(key)
      while (asked.view(key).asking)
      // Others may have changed the list in the meantime, so from here on nothing waits.
      waits()
      const all = registrations(),
        item = all.find((a) => a.id === p.id)
      if (!item) throw Error('Choose account')
      if (leases.get(p.id) || (p.mode !== 'restore' && beside(provider, p.id).length))
        throw Error('Account open')
      if (p.mode === 'erase') {
        if (isolated.includes(item.provider))
          fs.rmSync(managedPath(s, p.id), { recursive: true, force: true })
        s.set('ai.key:' + p.id, null)
        s.set('ai.limits:' + key, null)
        s.run('delete from ai_usage where account=?', key)
        s.set(
          profileKey,
          all.filter((a) => a !== item)
        )
      } else {
        item.removed = p.mode === 'remove'
        s.set(profileKey, all)
      }
      return
    }
    if (p.action === 'work') {
      s.set('ai.work:' + s.thread(p.sid).root, p.enabled)
      return
    }
    if (p.action === 'notify') {
      s.set('ai.notify', p.enabled)
      return
    }
    if (p.action === 'default') {
      if (!rules(null).allowed(resolve(p.provider, p.id)?.kind || 'default')) throw Error('Policy')
      s.set('ai.global:' + p.provider, p.id)
      return
    }
    if (p.action === 'select') {
      const t = s.thread(p.sid)
      if (p.id && !rules(t).allowed(resolve(p.provider, p.id)?.kind || 'default')) throw Error('Policy')
      const suffix = p.scope === 'folder' ? ':' + t.root : p.scope === 'thread' ? ':' + t.id : ''
      s.set('ai.' + p.scope + ':' + p.provider + suffix, p.id)
      return
    }
    const key = binding(p.provider, p.id)
    if (p.action === 'stopLogin') return pending.stop(key)
    if (p.action === 'loginLink') return pending.link(key)
    if (p.action === 'loginCode') return pending.send(key, p.code)
    if (p.action === 'quota') {
      const work = refresh(p.provider, p.id, !!p.auto)
      return p.auto ? undefined : work
    }
    const account = resolve(p.provider, p.id)
    if (!isolated.includes(p.provider)) throw Error('Unsupported CLI')
    if (!rules(null).allowed(account?.kind || 'default')) throw Error('Policy')
    // Other AIs share the name of the usual account, and an open terminal picks up a new login by itself.
    const answering = [...active].some(([sid, x]) => x === p.id && s.thread(sid).provider === p.provider)
    if (answering) throw Error('Account busy')
    const amount = (sid: number, all: number[]) => all.filter((x) => x === sid).length
    const agreed = beside(p.provider, p.id)
    if (agreed.length > (p.beside ?? 0)) throw Error('Account beside')
    void asked.forget(key)
    const release = acquire(p.id)
    try {
      return await pending.begin(key, environment(s, account), !!p.again, () => {
        const now = beside(p.provider, p.id)
        replace(p.provider, p.id, (sid) => amount(sid, now) <= amount(sid, agreed))
      })
    } finally {
      release()
    }
  }
  async function check({ provider, id }: Payload<'checkAI'>) {
    const { state, anew } = await look(provider, id)
    if (anew && tells(provider) === 'ask') void refresh(provider, id, true)
    return state
  }
  return {
    actions: { aiAccount: [inputs.aiAccount, change] as const, checkAI: [inputs.checkAI, check] as const },
    summary,
    draft,
    terminal,
    prepare,
    close: () => Promise.all([pending.close(), asked.close()])
  }
}
