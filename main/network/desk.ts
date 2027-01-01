import {
  phoneInputs,
  phoneQueue,
  type PhoneAction,
  type PhoneChat,
  type PhoneList,
  type PhoneNews,
  type PhoneReply,
  type Refusal
} from '../../shared/phone'
import type { Bot, Hand } from '../../shared/bots'
import type { Attachment, ChatMessage, ThreadSummary } from '../../shared/model'
import type { Store } from '../context'
import { accessOf } from '../policy/access'
import type { runner } from '../sessions/runner'
import { talks } from '../sessions/talks'
import { unsent } from '../sessions/approved'

type Runner = Pick<
  ReturnType<typeof runner>,
  | 'active'
  | 'started'
  | 'busy'
  | 'questions'
  | 'enqueue'
  | 'stop'
  | 'withdraw'
  | 'release'
  | 'steers'
  | 'steered'
>
type Deps = {
  s: Store
  r: Runner
  events: (kind: string, value?: unknown) => void
  bots: (threads: ThreadSummary[]) => Bot[]
  handoffs: (sid: number) => Hand[]
  providers: () => string[]
  trusted: (root: string) => boolean
  /** How conversations stand that go on in the screen of their agent. */
  mark?: <T extends { id: number; beside?: boolean }>(t: T) => T & { away: boolean }
}
export class Refused extends Error {
  constructor(readonly code: Refusal) {
    super(code)
  }
}
/** What one phone holds, so that it only gets what is new to it. */
export type Holds = {
  at: number
  seen: number
  sid?: number
  list: string
  chat: string
  messages: Map<number, string>
  keys: Map<string, unknown>
}
export const nothing = (): Holds => ({
  at: 0,
  seen: -1,
  list: '',
  chat: '',
  messages: new Map(),
  keys: new Map()
})
const most = 4000
/** Long output is cut in its middle. The phone shows what a step did, not all it printed. */
function brief(value: unknown): unknown {
  if (typeof value === 'string')
    return value.length > most ? value.slice(0, most / 2) + '\n…\n' + value.slice(-most / 2) : value
  if (Array.isArray(value)) return value.map(brief)
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, brief(v)]))
  return value
}
export function slim(m: ChatMessage): ChatMessage {
  if (!['tool', 'diff', 'plan'].includes(m.role) || m.body.length <= most) return m
  try {
    return { ...m, body: JSON.stringify(brief(JSON.parse(m.body))) }
  } catch {
    return { ...m, body: String(brief(m.body)) }
  }
}
const shown = 200
/** What a paired phone sees and may do. It never sees more than the window, and may do less. */
export function desk({ s, r, events, bots, handoffs, providers, trusted, mark }: Deps) {
  const waiters = new Set<() => void>()
  let version = 0,
    answers = 0,
    timer: NodeJS.Timeout | undefined
  /** Words arrive many times a second. The phones hear of them together. */
  function changed() {
    timer ??= setTimeout(() => {
      timer = undefined
      version++
      for (const wake of [...waiters]) wake()
    }, 150)
    timer.unref?.()
  }
  function open(sid: number) {
    const t = s.thread(sid)
    if (!t || t.archived || t.origin === 'room') throw new Refused('gone')
    return t
  }
  function list(): PhoneList {
    const all = talks(s, r)
      .map((t) => mark?.(t) ?? t)
      .filter((t) => !t.archived && t.origin !== 'room')
    const crew = bots(all)
    const homes = new Set(crew.map((b) => b.home))
    const waiting = [...r.questions.keys()],
      running = [...r.active.keys()]
    const kept = all.filter(
      (t, i) => i < shown || homes.has(t.id) || waiting.includes(t.id) || running.includes(t.id)
    )
    return {
      talks: kept,
      bots: crew.map(({ id, name, hue, seed, picture, paused, home, line }) => {
        return { id, name, hue, seed, picture, paused, home, line }
      }),
      waiting: waiting.filter((sid) => kept.some((t) => t.id === sid)),
      running,
      // Whether it is still the same folder is checked when something begins there.
      projects: s
        .all<{ id: number; root: string }>('select id,root from projects')
        .map((p) => ({ ...p, trusted: !!s.read('trusted:' + p.root, '') }))
    }
  }
  function chat(sid: number): PhoneChat | null {
    const t = s.thread(sid)
    if (!t || t.archived || t.origin === 'room') return null
    const q = r.questions.get(sid)
    return {
      sid,
      root: t.root,
      title: t.title,
      provider: t.provider,
      access: accessOf(s, t),
      trusted: trusted(t.root),
      steers: r.steers(sid),
      busy: r.active.has(sid),
      away: !!mark?.(t).away,
      handoffs: handoffs(sid),
      question: q ? { id: q.id, kind: q.kind, value: q.value, options: q.options } : null,
      queue: s
        .all<{ id: number; body: string; state: string; job: number | null }>(
          `select id,substr(body,1,400) body,state,job from tasks where sid=? and ${unsent} order by min(ready,0),id`,
          sid
        )
        .map(({ id, body, state, job }) => ({
          id,
          body,
          held: state.startsWith('held'),
          told: r.steered.has(id),
          scheduled: job !== null
        }))
    }
  }
  function news(has: Holds, at: number, sid?: number): PhoneNews {
    // Another tab with the same key, or an answer that got lost: begin anew.
    if (!at || has.at !== at) Object.assign(has, { list: '', sid: undefined })
    if (has.sid !== sid) Object.assign(has, { sid, chat: '', messages: new Map() })
    has.seen = version
    const out: PhoneNews = { at: (has.at = ++answers) }
    const everything = list()
    const said = JSON.stringify(everything)
    if (said !== has.list) out.list = everything
    has.list = said
    if (sid === undefined) return out
    const talk = chat(sid)
    const head = JSON.stringify(talk)
    if (head !== has.chat) out.chat = talk
    has.chat = head
    if (!talk) return out
    const messages = s.history(sid).map(slim)
    const now = new Map(messages.map((m) => [m.id, m.body + '\n' + (m.usage ?? '')]))
    if (now.size !== has.messages.size || messages.some((m) => has.messages.get(m.id) !== now.get(m.id)))
      out.messages = messages.map((m) => (has.messages.get(m.id) === now.get(m.id) ? m.id : m))
    has.messages = now
    return out
  }
  /** Whoever looks at a conversation has read it. */
  function read(sid: number) {
    if (!s.thread(sid)?.unread) return
    s.run('update threads set unread=0 where id=?', sid)
    events('refresh', sid)
  }
  async function sync(has: Holds, { at, sid }: { at: number; sid?: number }, signal: AbortSignal) {
    if (at && has.at === at && has.sid === sid && has.seen === version)
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(limit)
          waiters.delete(done)
          signal.removeEventListener('abort', done)
          resolve()
        }
        // Some networks end what stays silent, so an answer without news comes before that.
        const limit = setTimeout(done, 20000)
        waiters.add(done)
        signal.addEventListener('abort', done, { once: true })
      })
    signal.throwIfAborted()
    if (sid !== undefined) read(sid)
    return news(has, at, sid)
  }
  /** The answer to the same request, when it arrives a second time. */
  function once<T>(has: Holds, key: string, act: () => T): T {
    if (has.keys.has(key)) return has.keys.get(key) as T
    const value = act()
    has.keys.set(key, value)
    if (has.keys.size > 40) has.keys.delete(has.keys.keys().next().value!)
    return value
  }
  function send(sid: number, body: string, interrupt?: boolean, files: Attachment[] = []) {
    const t = open(sid)
    if (!trusted(t.root)) throw new Refused('trust')
    const { n } = s.get<{ n: number }>(`select count(*) n from tasks where sid=? and ${unsent}`, sid)
    if (n >= phoneQueue) throw new Refused('full')
    r.enqueue(sid, body, files, null, null, interrupt)
  }
  type Ask<K extends PhoneAction> = import('zod').output<(typeof phoneInputs)[K]>
  const actions: {
    [K in PhoneAction]: (
      has: Holds,
      p: Ask<K>,
      signal: AbortSignal,
      /** Only what is opened on this computer itself has any. */
      files: Attachment[]
    ) => PhoneReply[K] | Promise<PhoneReply[K]>
  } = {
    sync,
    history: (_, p) => {
      open(p.sid)
      return s.history(p.sid, p.before).map(slim)
    },
    send: (has, p, _, files) =>
      once(has, p.key, () => {
        send(p.sid, p.body, p.interrupt, files)
        return true as const
      }),
    stop: (_, p) => {
      open(p.sid)
      r.stop(p.sid)
      return true
    },
    cancel: async (_, p) => {
      open(p.sid)
      if (!(await r.withdraw(p.sid, p.id))) throw new Refused('gone')
      s.run(`delete from tasks where ${unsent} and id=? and sid=?`, p.id, p.sid)
      return true as const
    },
    resume: (_, p) => {
      open(p.sid)
      r.release(p.sid)
      return true
    },
    answer: (_, p) => {
      open(p.sid)
      const q = r.questions.get(p.sid)
      if (!q || q.id !== p.id) throw new Refused('gone')
      // A permission is one of what was offered. Only a question takes words.
      const fits =
        q.kind === 'question' ? typeof p.value !== 'number' : p.value === null || q.options?.[p.value] != null
      if (!fits) throw new Refused('invalid')
      q.done(p.value)
      return true
    },
    create: (has, p, _, files) =>
      once(has, p.key, () => {
        const project = s.get<{ root: string } | undefined>('select root from projects where id=?', p.project)
        if (!project) throw new Refused('gone')
        if (!trusted(project.root)) throw new Refused('trust')
        // The same AI as last time, first of all in this folder.
        const last = s
          .all<{ provider: string }>(
            'select provider from threads where bot is null and origin is null order by project=? desc, updated desc limit 20',
            p.project
          )
          .find((t) => providers().includes(t.provider))
        // The window stays with the conversation it shows.
        const here = s.read('active', 0)
        const sid = Number(s.create(p.project, last?.provider))
        s.set('active', here || null)
        send(sid, p.body, false, files)
        return sid
      }),
    picture: (_, p) =>
      s.get<{ picture: string } | undefined>('select picture from bots where id=?', p.id)?.picture ?? ''
  }
  const quiet: PhoneAction[] = ['sync', 'history', 'picture']
  async function act(
    has: Holds,
    action: string,
    body: unknown,
    signal: AbortSignal,
    files: Attachment[] = []
  ) {
    if (!Object.hasOwn(phoneInputs, action)) throw new Refused('invalid')
    const name = action as PhoneAction
    const input = phoneInputs[name].safeParse(body)
    if (!input.success) throw new Refused('invalid')
    const run = actions[name] as (has: Holds, p: unknown, signal: AbortSignal, files: Attachment[]) => unknown
    const value = await run(has, input.data, signal, files)
    if (!quiet.includes(name)) events('refresh')
    return value
  }
  return { act, changed }
}
export type Desk = ReturnType<typeof desk>
