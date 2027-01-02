import { z } from 'zod'
import { keepOffer } from '../storage/choices'
import type {
  AgentOptions,
  AgentResult,
  AgentTools,
  Attachment,
  Cause,
  Events,
  Thread
} from '../../shared/model'
import { countsFor } from '../../shared/aiAccounts'
import { least, type Access } from '../../shared/catalog'
import type { Received } from '../../core/bots/handoff'
import type { Store } from '../context'
import { accessOf } from '../policy/access'
import {
  beganAs,
  beganKey,
  approvedRules,
  chosenKey,
  chosenTraits,
  commandKey,
  ruleKey,
  traitKey,
  unsent
} from './approved'
import { skillsIn, withNames } from '../../core/text/attached'
import { forkKey } from './past'
import { recall } from './recall'
import { agent } from '../agents/agents.js'
export type RunPolicy = {
  accountKind?: (typeof import('../../shared/aiAccounts').kinds)[number]
  limited?: boolean
  terminal?: boolean
  job?: number | null
  /** The person let this scheduled request do more than read. */
  act?: boolean
  review?: boolean
  denied?: boolean
  /** Something from outside began it. */
  sealed?: boolean
  rules?: object
  org?: string
  epoch?: number
  include?: boolean
  /** Tools from outside, such as connected servers, stay off. */
  isolated?: boolean
  skill?: string
  playbook?: string
}
type Task = RunPolicy & {
  sid: number
  id: number
  body: string
  files: string
  slot: number | null
  attempt: number
  /** What happened, when it began because of that. */
  cause?: string | null
  /** Nobody asked for it: the agent went on by itself. */
  own?: Cause
}
/**
 * What holds an answer besides the access chosen for its conversation. It is decided once for each of them,
 * and whoever wants to know whether somebody watches asks here: the access as well as every single tool.
 */
export type Bounds = {
  /** It began by itself, or belongs to something that did, however many bots passed it on. */
  alone: boolean
  /** The most it may do. */
  access: Access
  /** Something from outside began it. */
  sealed?: boolean
  /** A bot makes its rounds, or puts its memory in order. */
  look?: boolean
  tidy?: boolean
  /** The request all of it belongs to. */
  task?: number
}
/** Without bots there are only schedules, and those read. */
const plain = ({ id, job, act }: Pick<Task, 'id' | 'job' | 'act'>): Bounds => ({
  alone: !!job,
  access: job && !act ? 'read' : 'full',
  task: id
})
export type Completion = {
  task: Task
  t: Thread
  state: string
  result: AgentResult
  reply: string
  duration: number
}
type Hooks = {
  prepare?: ReturnType<typeof import('../agents/accounts').accounts>['prepare']
  resolveProfile?: (thread: Thread) => void
  guard?: (thread: Thread, task: RunPolicy) => void
  turn?: (thread: Thread, message: number) => Promise<() => Promise<void>>
  execute?: (options: AgentOptions) => Promise<AgentResult>
  finish?: (completed: Completion) => void
  /** What the AI has to know beforehand. Turns the agent began by itself have no request. */
  premise?: ReturnType<typeof import('../knowledge/tell').tell>
  goal?: (sid: number) => AgentOptions['goal']
  /** How a request that began by itself is told, and what it may do. */
  errand?: ReturnType<typeof import('../bots/routines').routines>['errand']
  /** What the conversation works on, told before a request of the person. */
  topic?: (sid: number, body: string) => string
  /** A request that another conversation sent, or what came back from one. */
  passed?: (task: { id: number; body: string }) =>
    | {
        line: Received
        /** The line says everything, and the person wrote nothing. */
        said: boolean
        opening: string
      }
    | undefined
  /** What holds a request, wherever it came from. */
  bounds?: (task: Pick<Task, 'id' | 'sid' | 'job' | 'cause'>) => Bounds
  /** Whether the conversation may not go on now. What waits stays in its queue. */
  rests?: (sid: number) => boolean
  /**
   * What the agent can do in Shikaki, and how it changes what it was told about itself. The whole set comes
   * first, and after it the smaller ones a conversation may have begun with.
   */
  tools?: (
    t: Thread,
    own: <T>(change: () => T) => T,
    task: RunPolicy,
    desk: import('../browser/tools').Desk,
    bounds: Bounds
  ) => { sets: AgentTools[]; needed: boolean }
  /** Servers of tools that the person gives to every agent. */
  servers?: () => AgentOptions['servers']
  /** An answer is over, and nothing of it may go on in the pages. */
  left?: (sid: number) => void
  /** The person would rather not send it without its pictures, so its files are theirs again. */
  refused?: (sid: number, files: Attachment[]) => void
  /** Puts what skills say in the place of their names. Fails when the rules no longer allow one of them. */
  skills?: (t: Thread, files: Attachment[], body: string) => Attachment[]
  /** The folder those skills lie in. */
  given?: string
  config?: AgentOptions['config']
  plugin?: AgentOptions['plugin']
  /** Agents that stay with their conversations, and whether one has something to say by itself. */
  live?: Pick<
    import('../agents/residents').Dialogues,
    'awake' | 'goal' | 'steer' | 'steers' | 'withdraw' | 'close' | 'working'
  >
}
/** A request the way the conversation keeps it, with the names of what came along. */
const written = ({ body, files }: Task) => {
  const list = JSON.parse(files) as Attachment[]
  return [withNames(body, list), null, skillsIn(list)] as const
}
/** What the app itself refuses is kept as a key, and told in the language of the person. */
const said: Record<string, string | undefined> = {
  Policy: 'policyError',
  'The skills are too long for this AI.': 'skillTooLong'
}
/** What a record says about the skill of a request. */
const skillOf = (files: string) =>
  skillsIn(JSON.parse(files) as Attachment[])
    .slice(0, 1)
    .map((x) => x.name + '@' + x.version)
    .join()
function runner(s: Store, events: Events, hooks: Hooks = {}) {
  const active = new Map<number, AbortController>(),
    started = new Map<number, number>(),
    questions = new Map()
  const retryWrites = new Map<number, () => void>()
  const followers = new Map<number, (access: Access) => void>()
  /** Moves a request into the conversation at work, once the agent reads it. */
  const readers = new Map<number, (task: Task) => void>()
  /** Ends the message at work, so that something can stand between it and what follows. */
  const breaks = new Map<number, () => void>()
  /** Requests the agent was told about, but has not read yet. They stay in the queue until then. */
  const steered = new Map<number, string>()
  /** The request each conversation worked on last. What an agent does by itself after it still belongs to it. */
  const latest = new Map<number, Task>()
  const boundsOf = (task: Task) => hooks.bounds?.(task) ?? plain(task)
  function spent(sid: number, remote: string) {
    const known = s.load('spent:' + sid, z.object({ remote: z.string(), total: z.number() }).optional())
    if (known) return known.remote === remote ? known.total : undefined
    // Earlier versions recorded the total of the conversation as the cost of its latest request.
    return s.get<{ cost: number } | undefined>(
      `select cost from ai_usage u join tasks t on t.id=u.task
        where t.sid=? and cost is not null order by ts desc limit 1`,
      sid
    )?.cost
  }
  function enqueue(
    sid: number,
    body: string,
    files: Attachment[] = [],
    job: number | null = null,
    slot: number | null = null,
    interrupt = false
  ) {
    const queued = s.run(
      "insert or ignore into tasks(sid,body,files,state,job,slot) values(?,?,?,'queued',?,?)",
      sid,
      body,
      JSON.stringify(files),
      job,
      slot
    )
    if (interrupt) hurry(sid, Number(queued.lastInsertRowid))
    pump(sid)
  }
  /** Sends a request ahead: into the answer at work if the agent listens, or else in its place. */
  function hurry(sid: number, id: number) {
    s.run("update tasks set state='queued',ready=? where id=?", -Date.now(), id)
    if (!steer(sid, id)) active.get(sid)?.abort()
  }
  function steer(sid: number, id: number) {
    const read = readers.get(sid)
    if (!read || !hooks.live) return false
    const task = s.get<Task>('select * from tasks where id=?', id)
    let files = JSON.parse(task.files) as Attachment[]
    // An answer is held to what its own request may do. One that may do less has to wait for its turn.
    const { alone, access } = boundsOf(task)
    if (alone || access !== 'full') return false
    try {
      const t = s.thread(sid)
      hooks.guard?.(t, task)
      files = hooks.skills?.(t, files, task.body) ?? files
    } catch {
      return false
    }
    const key = hooks.live.steer(sid, {
      body: task.body,
      files,
      read: () => read(task)
    })
    if (key) steered.set(id, key)
    return !!key
  }
  /** Takes back what the agent was told. Fails when it was read already. */
  async function withdraw(sid: number, id: number) {
    const key = steered.get(id)
    if (!key) return true
    if (!(await hooks.live?.withdraw(sid, key))) return false
    steered.delete(id)
    return true
  }
  function forget(sid: number) {
    for (const { id } of s.all<{ id: number }>(`select id from tasks where sid=? and ${unsent}`, sid))
      steered.delete(id)
  }
  /** Stops the answer. What waits stays where it is until the person lets it go on. */
  function stop(sid: number) {
    // Between two rounds toward a goal nothing runs, but the next one is about to.
    if (!active.has(sid))
      return void hooks.live?.goal(sid, 'pause').then((rests) => rests && active.get(sid)?.abort())
    hold(sid)
    active.get(sid)!.abort()
    forget(sid)
  }
  /** Keeps what waits where it is until it is released. Schedules bring their own requests again. */
  function hold(sid: number) {
    s.run("update tasks set state='held' where sid=? and state='queued' and job is null", sid)
  }
  function release(sid: number) {
    s.run("update tasks set state='queued' where sid=? and state='held'", sid)
    pump(sid)
  }
  /** Puts something of the app below what the agent said until now. */
  function insert(sid: number, add: () => void) {
    breaks.get(sid)?.()
    add()
    events('refresh', sid)
  }
  function ownTurn(sid: number, own: Cause): Task {
    const { lastInsertRowid } = s.run(
      "insert into tasks(sid,body,files,state) values(?,'','[]','running')",
      sid
    )
    return { ...s.get<Task>('select * from tasks where id=?', lastInsertRowid), own }
  }
  function pump(sid: number) {
    if (active.has(sid) || retryWrites.has(sid) || hooks.rests?.(sid)) return
    // What the agent already began comes before the requests that wait.
    const cause = hooks.live?.awake(sid)
    const task = cause
      ? ownTurn(sid, cause)
      : s.get<Task>(
          "select * from tasks where sid=? and state='queued' and ready<=? order by min(ready,0),id limit 1",
          sid,
          Date.now()
        )
    if (!task) return
    const controller = new AbortController()
    active.set(sid, controller)
    started.set(sid, Date.now())
    const release = () => {
      active.delete(sid)
      started.delete(sid)
      events('refresh', sid)
    }
    void execute(task, controller.signal).then(
      () => {
        release()
        pump(sid)
      },
      () => {
        // A failed transaction may have left the same task queued. Retry on the next tick.
        release()
        events('storageError')
      }
    )
  }
  async function execute(task: Task, signal: AbortSignal) {
    const { sid, id, body } = task,
      t = s.thread(sid),
      started = Date.now()
    if (t.provider === 'offline') t.model = require('../agents/offline.js').modelId
    const previous = recall(s, sid)
    const errand = hooks.errand?.(task)
    if (errand) {
      task.act = errand.act
      // It begins anew each time, and is told how it went before.
      t.remote = null
    }
    const passed = task.own ? undefined : hooks.passed?.(task)
    const source = (task.own && latest.get(sid)) || task
    latest.set(sid, source)
    const bounds = boundsOf(source)
    const granted = (access: Access = accessOf(s, t)) => least(access, bounds.access)
    let first = 0
    let account: ReturnType<NonNullable<Hooks['prepare']>> | undefined
    let over = false
    let afterTurn: (() => Promise<void>) | undefined
    s.transaction(() => {
      s.run("update tasks set state='running' where id=?", id)
      if (task.own) {
        s.run('update threads set updated=? where id=?', started, sid)
        first = Number(s.add(sid, 'woke', task.own))
        return
      }
      s.run(
        "update threads set updated=?,title=case when title='' then ? else title end where id=?",
        started,
        /[\p{L}\p{N}]/u.test(body)
          ? body.trim().replace(/\s+/g, ' ').slice(0, 64)
          : require('node:path').basename(t.root) + ' · ' + t.provider,
        sid
      )
      if (passed) first = Number(s.add(sid, 'handed', JSON.stringify(passed.line)))
      if (errand) first = Number(s.add(sid, 'cause', errand.line))
      else if (!passed?.said) first = Number(s.add(sid, 'user', ...written(task)))
    })
    events('refresh', sid)
    let pending = '',
      message = 0,
      last = 0,
      reply = '',
      result: AgentResult = {},
      state = 'done',
      timer: NodeJS.Timeout | undefined
    function flush() {
      clearTimeout(timer)
      timer = undefined
      if (!pending) return
      if (!message) {
        message = last = Number(s.add(sid, 'assistant', pending, t.provider))
        events('refresh', sid)
      } else {
        s.run('update messages set body=body||? where id=?', pending, message)
        events('chunk', { sid, id: message, part: pending })
      }
      pending = ''
    }
    /** Writes down what the answer used, with the last thing it said. */
    function counted() {
      if (!last || !result.usage) return
      const usage = require('../agents/usage.js').tokens(result.usage)
      s.run('update messages set usage=? where id=?', JSON.stringify(usage), last)
    }
    breaks.set(sid, () => {
      flush()
      message = 0
    })
    const tools = new Map<string, { row: number; start: number; item: Record<string, unknown> }>()
    /** The person added something, and the answer goes on below it. */
    function added(more: Task) {
      if (over || signal.aborted) return
      task.skill ||= skillOf(more.files)
      flush()
      message = 0
      s.transaction(() => {
        s.add(sid, 'added', ...written(more))
        s.run("update tasks set state='done', files='[]' where id=?", more.id)
      })
      steered.delete(more.id)
      events('refresh', sid)
    }
    /** Notes on a running step how the person answered its request. */
    function mark(value: unknown, permission: string) {
      const id = value && typeof value === 'object' && 'toolCallId' in value ? String(value.toolCallId) : ''
      const tool = tools.get(id)
      if (!tool) return false
      tool.item = { ...tool.item, permission }
      s.run('update messages set body=? where id=?', JSON.stringify(tool.item), tool.row)
      return true
    }
    let plan = 0
    let shortened = 0
    let compacted = false
    let noted = false
    function emit(part: string, kind = 'assistant') {
      if (signal.aborted) return
      if (task.own === 'question') {
        // It asked first, and now there is something to read as well.
        task.own = 'result'
        s.run('update messages set body=? where id=?', task.own, first)
      }
      if (kind !== 'assistant') {
        flush()
        message = 0
        if (kind === 'next') return
        // A plan is reported whole each time, so the first one simply moves on.
        if (kind === 'plan') {
          if (plan) s.run('update messages set body=? where id=?', part, plan)
          else plan = Number(s.add(sid, kind, part))
          events('refresh', sid)
          return
        }
        if (kind === 'compacted') {
          if (shortened) s.run('update messages set body=? where id=?', part, shortened)
          else shortened = Number(s.add(sid, kind, part))
          if (!part.includes('"running"')) shortened = 0
          compacted = true
          events('refresh', sid)
          return
        }
        let item: { id: string; status?: string } | undefined
        if (kind === 'tool') {
          try {
            item = JSON.parse(part)
          } catch {
            item = undefined // Preserve plain tool output when no structured metadata exists.
          }
        }
        if (kind === 'goal') noted = true
        const existing = item?.id && tools.get(item.id)
        if (existing && item) {
          const merged = { ...existing.item, ...item }
          if (merged.status === 'running') existing.item = merged
          else tools.delete(item.id)
          s.run(
            'update messages set body=? where id=?',
            JSON.stringify({ ...merged, duration: Date.now() - existing.start }),
            existing.row
          )
        } else {
          const row = s.add(sid, kind, part)
          if (item?.id && item.status === 'running') tools.set(item.id, { row, start: Date.now(), item })
        }
        events('refresh', sid)
        return
      }
      // What stands in a message of its own begins on a line of its own.
      if (!message && !pending && reply) reply += '\n\n'
      reply += part
      pending += part
      if (!timer)
        timer = setTimeout(() => {
          try {
            flush()
          } catch {
            active.get(sid)?.abort()
          }
        }, 90)
    }
    try {
      if (
        task.job &&
        !errand &&
        !s.get(
          'select id from jobs where id=? and provider=? and model=?',
          task.job,
          t.provider,
          s.thread(sid).model
        )
      )
        throw Error('Scheduled provider changed')
      hooks.resolveProfile?.(t)
      hooks.guard?.(t, task)
      const sent = JSON.parse(task.files) as Attachment[]
      const given = hooks.skills?.(t, sent, task.body) ?? sent
      task.skill = skillOf(task.files)
      // Nothing that came from outside gets hold of a connected service.
      task.sealed = !!bounds.sealed
      task.isolated ||= task.sealed
      account = hooks.prepare?.(t, first)
      task.accountKind = account?.kind
      const context = previous
        .filter((m) => m.id >= (account?.floor ?? 0))
        .map((m) => m.text)
        .join('')
      const chosenNow = () => s.load(chosenKey(sid, t.provider), chosenTraits)
      const chosen = chosenNow()
      // Another agent cannot take over a conversation. It begins a new one and is told what was said.
      if (t.provider === 'claude' && t.remote && !task.own && granted() !== 'read') {
        const began = s.load(beganKey(sid), beganAs)
        const agent = began?.remote === t.remote ? began.agent : ''
        if (agent !== (chosen.agent ?? '')) t.remote = null
      }
      const topic = () => (task.own || passed?.said ? '' : (hooks.topic?.(sid, body) ?? ''))
      const opening = errand ? await errand.opening() : topic() + (passed?.opening ?? '')
      let premise: ReturnType<NonNullable<Hooks['premise']>> | undefined
      const offered = hooks.tools?.(
        t,
        (change) => (premise ? premise.own(change) : change()),
        task,
        {
          signal,
          ask: (...args) => ask(...args),
          access: () => (access === 'read' || chosenNow().mode === 'plan' ? 'read' : granted()),
          free: () => unasked()
        },
        bounds
      )
      let tools = offered?.sets[0]
      // Codex keeps the tools a conversation began with. Others are only there in a new one.
      if (t.provider === 'codex' && t.remote && tools) {
        const began = s.read('tools:' + sid, '')
        const kept = offered?.sets.find((x) => began === t.remote + x.version)
        if (kept) tools = kept
        else if (offered?.needed || began.startsWith(t.remote)) t.remote = null
        else tools = undefined
      }
      premise = s.read('tutorial:' + sid) ? undefined : hooks.premise?.(t, task.own ? undefined : body)
      // Parallel tools may ask at the same time; each question waits for the one on screen.
      let asked: Promise<unknown> = Promise.resolve()
      const ask: AgentOptions['ask'] = (kind, value, options, withdrawn) =>
        (asked = asked.then(() => show(kind, value, options, withdrawn)))
      // The person may allow everything while the agent already works, unless the rules say otherwise.
      const unasked = () => {
        if (access === 'read' || granted() !== 'full') return false
        try {
          hooks.guard?.(t, {})
          return true
        } catch {
          return false
        }
      }
      const show = (kind: string, value: unknown, options?: string[], withdrawn?: AbortSignal) =>
        new Promise((resolve) => {
          if (signal.aborted || withdrawn?.aborted || over) return resolve(null)
          const card =
            value && typeof value === 'object'
              ? (value as { name?: unknown; page?: unknown; pictures?: unknown })
              : {}
          const plan = card.name === 'ExitPlanMode'
          // Whether a page is given back or pictures stay out is for the person alone, whatever else is allowed.
          const own =
            plan || !!card.pictures || !!(card.page && (card.page as { kind?: unknown }).kind === 'held')
          if (kind === 'permission' && !own && unasked()) {
            mark(value, 'allow')
            return resolve(0)
          }
          // Whatever was said until now may be what the question is about.
          flush()
          const done = (v: unknown) => {
            signal.removeEventListener('abort', cancel)
            withdrawn?.removeEventListener('abort', cancel)
            questions.delete(sid)
            if (kind === 'permission' && !withdrawn?.aborted) {
              const verdict = v == null ? 'deny' : options?.[Number(v)] || 'allow'
              if (verdict === 'deny') task.denied = true
              // The answer belongs to the step it was about. Without one it gets its own line.
              if (!mark(value, verdict)) {
                // What follows the answer is a new message below it.
                flush()
                message = 0
                s.add(sid, 'permission', verdict)
              }
            }
            resolve(v)
            events('refresh', sid)
          }
          const cancel = () => done(null)
          const free = () => !own && unasked() && done(0)
          questions.set(sid, { id: crypto.randomUUID(), kind, value, options, done, free })
          signal.addEventListener('abort', cancel, { once: true })
          withdrawn?.addEventListener('abort', cancel, { once: true })
          events('refresh', sid)
        })
      // Remembering what a request changed must never decide whether it runs.
      afterTurn = await hooks.turn?.(t, first).catch(() => undefined)
      signal.throwIfAborted()
      const access: Access = s.read('tutorial:' + sid) || task.review ? 'read' : granted()
      if (!task.job && !task.review) readers.set(sid, added)
      result = await (hooks.execute || agent)({
        ask,
        scheduled: !!source.job && bounds.access === 'read',
        access,
        follow: (change) => followers.set(sid, (access) => change(granted(access))),
        isolated: task.isolated,
        sealed: task.sealed,
        fork: !!t.remote && s.read(forkKey(sid), '') === t.remote,
        spent: t.remote ? spent(sid, t.remote) : undefined,
        known: ({ remote = t.remote ?? undefined, total }) => {
          if (over || !remote) return
          if (remote !== t.remote) {
            s.run('update threads set remote=? where id=?', remote, sid)
            const agent = t.provider === 'claude' && access !== 'read' && chosen.agent
            s.set(beganKey(sid), agent ? { remote, agent } : null)
            if (tools) s.set('tools:' + sid, remote + tools.version)
          }
          t.remote = remote
          if (total !== undefined) s.set('spent:' + sid, { remote, total })
        },
        used: (usage) => void (result = { ...result, usage }),
        live: { sid, own: !!task.own },
        goal: hooks.goal?.(sid),
        // Rounds toward a goal follow each other without a gap, so that what waits has to join one.
        begun: () => {
          for (const { id } of s.all<{ id: number }>(
            "select id from tasks where sid=? and state='queued' and job is null and ready<=? order by min(ready,0),id",
            sid,
            Date.now()
          ))
            if (!steered.has(id)) steer(sid, id)
        },
        approved: s.load(ruleKey(sid), approvedRules),
        approve: (rules) =>
          s.set(ruleKey(sid), [...new Set([...s.load(ruleKey(sid), approvedRules), ...rules])].slice(-200)),
        commands: (list) => s.set(commandKey(t.root, t.provider), list),
        offer: (told) => {
          if (told.traits) s.set(traitKey(t.root, t.provider), told.traits)
          keepOffer(s, t.provider, told)
        },
        chosen,
        tools,
        // Whoever may only read gets nothing that could do more, and what came from outside gets nothing at all.
        servers: access === 'read' || task.isolated ? undefined : hooks.servers?.(),
        planned: () => {
          const key = chosenKey(sid, t.provider)
          s.set(key, { ...s.load(key, chosenTraits), mode: '' })
          events('refresh', sid)
        },
        thread: t,
        body: opening + body,
        context,
        premise,
        emit,
        signal,
        images: [],
        files: given,
        given: hooks.given,
        env: account?.env,
        limits: (items) => {
          task.limited = items.some((x) => x.refused || (x.blocked && countsFor(x, t.model)))
          account?.limits(items)
        },
        config: account?.config ?? (hooks.config || (() => ({}))),
        plugin:
          hooks.plugin ||
          (async () => {
            throw Error('Disabled')
          })
      })
      signal.throwIfAborted()
      if (result.remote) s.run('update threads set remote=? where id=?', result.remote, sid)
      premise?.settle(result.remote ?? t.remote, compacted)
      flush()
      counted()
      if (!reply && !message && !compacted && !noted) {
        if (!task.own) s.add(sid, 'empty', '')
        // It only had a question, or nothing worth a line.
        else if (!s.get('select 1 from messages where sid=? and id>? limit 1', sid, first))
          s.run('delete from messages where id=?', first)
      }
    } catch (e) {
      // Whoever may not go on by itself must not keep running either.
      if (task.own && !signal.aborted) await hooks.live?.close(sid)
      // A rejected request must never enter the next account's prompt.
      if (hooks.prepare && !account) {
        s.set('ai.first:' + sid, first + 1)
        s.run('update threads set remote=null where id=?', sid)
      }
      const storageFailure = (e as { errcode?: number })?.errcode === 13
      state = signal.aborted || storageFailure ? 'interrupted' : 'failed'
      if (storageFailure) events('storageError')
      flush()
      counted()
      if (e instanceof Error && e.message === 'Images')
        hooks.refused?.(
          sid,
          (JSON.parse(task.files) as Attachment[]).filter((x) => !x.skill)
        )
      s.add(sid, state, signal.aborted ? '' : e instanceof Error ? (said[e.message] ?? e.message) : String(e))
    } finally {
      clearTimeout(timer)
      over = true
      hooks.left?.(sid)
      followers.delete(sid)
      readers.delete(sid)
      breaks.delete(sid)
      forget(sid)
      questions.get(sid)?.done(null)
      const duration = Date.now() - started
      await afterTurn?.().catch(() => undefined)
      function persist() {
        flush()
        s.transaction(() => {
          for (const { row, start, item } of tools.values())
            s.run(
              'update messages set body=? where id=?',
              JSON.stringify({ ...item, status: state, duration: started + duration - start }),
              row
            )
          if (shortened) s.run(`update messages set body='{"state":"failed"}' where id=?`, shortened)
          s.run("update tasks set state=?, files='[]' where id=?", state, id)
          if (s.read('active') !== sid) s.run('update threads set unread=1 where id=?', sid)
        })
        retryWrites.delete(sid)
        const completed = { task, t, state, result, reply, duration }
        account?.finish(completed)
        hooks.finish?.(completed)
      }
      // Keep the unsaved tail in memory. Retrying the write must not re-run the CLI.
      retryWrites.set(sid, persist)
      persist()
    }
  }
  function resume() {
    for (const [sid, persist] of retryWrites) {
      try {
        persist()
        events('refresh', sid)
      } catch {
        events('storageError')
      }
    }
    for (const { sid } of s.all<{ sid: number }>(
      "select distinct sid from tasks where state='queued' and ready<=?",
      Date.now()
    ))
      pump(sid)
  }
  /** Passes a new choice of access on to the agent at work and to the question it waits with. */
  function follow(sid: number, access: Access) {
    followers.get(sid)?.(access)
    const question = questions.get(sid)
    if (access === 'full' && question?.kind === 'permission') question.free()
  }
  return {
    active,
    started,
    questions,
    enqueue,
    resume,
    follow,
    hurry,
    withdraw,
    stop,
    hold,
    release,
    insert,
    steered,
    /** Whether a request sent now would reach the answer at work instead of ending it. */
    steers: (sid: number) => readers.has(sid) && !!hooks.live?.steers(sid),
    wake: pump,
    /** Whether an agent works in the conversation, be it on an answer or beside it. */
    busy: (sid: number) => active.has(sid) || !!hooks.live?.working().includes(sid),
    /** Ends the agent that stays with a conversation. */
    leave: async (sid: number) => hooks.live?.close(sid)
  }
}
export { runner }
