import { z } from 'zod'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  isolated,
  storedAccount,
  limit,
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
import { availability, login, readCodex } from './identity'
import { tokens } from './usage'
import { vault } from './settings'

const records = z.array(storedAccount).default([])
const secret = z.object({ url: z.string(), secret: z.string() })
const quota = z.object({ seen: z.number(), limits: z.array(limit) }).optional()
const profileKey = 'ai.registrations'
const binding = (provider: string, id: string) => provider + ':' + id
const supports = (p: string) => Object.hasOwn(apis, p) || Object.hasOwn(commands, p)
type Policy = { accountKinds?: string[] }
function managedPath(s: Store, id: string, create = false) {
  const file = s.db.location()
  if (!file) throw Error('Storage')
  const base = path.join(path.dirname(file), 'ai-profiles')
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
    env[account.provider === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME'] = managedPath(s, account.id, true)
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
export function accounts(s: Store, policy: () => Policy, config: AgentOptions['config'], keys = vault(s)) {
  const { seal, unseal } = keys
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
  function saveLimits(key: string, items: Limit[]) {
    s.set('ai.limits:' + key, { seen: Date.now(), limits: items })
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
      limits: (items: Limit[]) => saveLimits(key, items),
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
    return {
      env,
      kind: supports(t.provider) ? account?.kind || ('default' as const) : undefined,
      config: selected,
      floor,
      limits: activity.limits,
      finish: ({ task, result }: Completion) => {
        if (active.get(t.id) !== id) return
        activity.record(task.id, result)
        release()
        active.delete(t.id)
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
      return {
        ...a,
        allowed: allowed(a.kind),
        seen: data?.seen,
        limits: data?.limits.filter((v) => !v.reset || v.reset > Date.now()) || [],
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
      const all = registrations(),
        item = all.find((a) => a.id === p.id)
      if (!item || leases.get(p.id)) throw Error('Account busy')
      if (p.mode === 'erase') {
        if (isolated.includes(item.provider))
          fs.rmSync(managedPath(s, p.id), { recursive: true, force: true })
        s.set('ai.key:' + p.id, null)
        s.set('ai.limits:' + binding(item.provider, p.id), null)
        s.run('delete from ai_usage where account=?', binding(item.provider, p.id))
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
    const env = environment(s, resolve(p.provider, p.id))
    if (p.action === 'login' && leases.get(p.id)) throw Error('Account busy')
    const release = acquire(p.id)
    try {
      if (p.action === 'login') await login(p.provider, env)
      else if (p.provider === 'codex') saveLimits(binding(p.provider, p.id), await readCodex(env))
      else throw Error('Unsupported CLI')
    } finally {
      release()
    }
  }
  const check = async (p: Payload<'checkAI'>) =>
    availability(p.provider, environment(s, resolve(p.provider, p.id)))
  return {
    actions: { aiAccount: [inputs.aiAccount, change] as const, checkAI: [inputs.checkAI, check] as const },
    summary,
    draft,
    terminal,
    prepare
  }
}
