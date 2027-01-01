import { z } from 'zod'
import {
  asksToRemember,
  noticing,
  readCandidates,
  remembering,
  type Candidate
} from '../../core/knowledge/collect'
import { learning, limits, oneLine, ownKinds } from '../../core/knowledge/model'
import type { Habits } from '../../shared/knowledge'
import type { Events, Thread } from '../../shared/model'
import { apis } from '../../shared/apis'
import type { words } from '../agents/words'
import { isWriter } from '../agents/words'
import type { Store } from '../context'
import type { Completion } from '../sessions/runner'
import { excerpt } from '../work/brief'
import type { Knowledge } from './store'

const habits = z.object({ mode: z.enum(learning), kinds: z.array(z.enum(ownKinds)) }).optional()
/** How Shikaki learns about the person. */
export function readHabits(s: Store): Habits {
  try {
    return s.load('habits', habits) ?? { mode: 'suggest', kinds: [...ownKinds] }
  } catch {
    // It rather learns nothing than what somebody turned off.
    return { mode: 'off', kinds: [] }
  }
}
/** Only an AI that already knows the conversation reads it again, and only one that can answer without tools. */
/** A bot remembers by itself, with a tool of its own. */
const isBot = (s: Store, sid: number) => !!s.get('select 1 from threads where id=? and bot is not null', sid)
export const canNotice = (provider: string) => isWriter(provider) || Object.hasOwn(apis, provider)

const markKey = (sid: number) => 'noticed:' + sid
/** Finds out after a conversation what should be remembered of it. */
export function collector(
  s: Store,
  base: Knowledge,
  {
    ask,
    busy,
    events,
    config,
    rest = 90000
  }: {
    ask: ReturnType<typeof words>
    busy: (sid: number) => boolean
    events: Events
    config: import('../../shared/model').AgentOptions['config']
    rest?: number
  }
) {
  const waiting = new Map<number, NodeJS.Timeout>()
  const reading = new Set<number>()

  /** Puts away what was found. Returns what is new, so that the person can see and undo it. */
  function store(sid: number, root: string, found: Candidate[], asked: boolean) {
    const folder = base.folder(root)
    const own = readHabits(s)
    const kept: { id: number; body: string; folder: boolean }[] = []
    let offered = 0
    for (const x of found) {
      const about = x.about === 'folder' ? folder.id : null
      const mode = asked ? 'auto' : x.about === 'folder' ? folder.learning : own.mode
      if (mode === 'off' || (!asked && x.about === 'person' && !own.kinds.includes(x.kind))) continue
      // Something that steers every later answer is never taken over without a look.
      const state = mode === 'auto' && (asked || x.kind !== 'rule') ? 'kept' : 'proposed'
      const add = (state: 'kept' | 'proposed') =>
        base.add(about, {
          kind: x.kind,
          body: x.text,
          source: asked ? 'own' : 'auto',
          state,
          open: !asked,
          sid,
          ...('until' in x && { until: x.until })
        })
      try {
        const { id, known } = add(state)
        if (known) continue
        if (state === 'kept') kept.push({ id, body: x.text, folder: about !== null })
        else offered++
      } catch {
        // There is no room left. The person decides what has to go.
        if (state === 'kept' && !add('proposed').known) offered++
      }
    }
    return { kept, offered }
  }
  async function read(t: Thread, asked: boolean) {
    const last = s.read(markKey(t.id), 0)
    const messages = s.history(t.id).filter((m) => m.id > last || asked)
    const talk = excerpt(asked ? messages.slice(-6) : messages, 16000)
    const folder = base.folder(t.root)
    const known = [
      ...base.memories(null),
      ...base.memories(folder.id),
      ...base.memories(folder.id, 'proposed')
    ]
    const refused = [...base.memories(null, 'dismissed'), ...base.memories(folder.id, 'dismissed')]
    const system = asked ? remembering : noticing
    const body = JSON.stringify({
      today: new Date().toLocaleDateString('sv'),
      known: known.slice(0, 60).map((x) => x.body),
      ...(!asked && { refused: refused.slice(0, 40).map((x) => x.body) }),
      conversation: talk
    })
    const writer = isWriter(t.provider)
    const send = (thread: Thread) =>
      ask(thread, {
        system,
        body: writer ? body : system + '\n\n' + body,
        config: writer ? () => ({}) : config
      })
    // A small model is enough. Where the rules do not allow it, the one of the conversation does it.
    const { text, report } = await (writer
      ? send({ ...t, model: 'haiku', effort: '' }).catch((e) => {
          if (e instanceof Error && e.message === 'Policy') return send(t)
          throw e
        })
      : send(t))
    const found = readCandidates(text, Date.now())
    report()
    if (messages.length) s.set(markKey(t.id), messages.at(-1)!.id)
    return found
  }
  /** Reads the conversation now. */
  async function notice(sid: number, asked = false) {
    clearTimeout(waiting.get(sid))
    waiting.delete(sid)
    const t = s.thread(sid)
    if (!t || !canNotice(t.provider) || isBot(s, sid)) throw Error('Cannot notice')
    if (reading.has(sid)) return { kept: [], offered: 0 }
    reading.add(sid)
    try {
      return store(sid, t.root, await read(t, asked), asked)
    } finally {
      reading.delete(sid)
      events('refresh', sid)
    }
  }
  function worthwhile(sid: number) {
    const last = s.read(markKey(sid), 0)
    const news = s.history(sid).filter((m) => m.id > last && ['user', 'added', 'assistant'].includes(m.role))
    const said = news.filter((m) => m.role !== 'assistant')
    return said.length > 0 && news.reduce((n, m) => n + m.body.length, 0) > 200
  }
  function later(sid: number, wait: number) {
    clearTimeout(waiting.get(sid))
    const timer = setTimeout(() => {
      waiting.delete(sid)
      try {
        const t = s.thread(sid)
        if (!t || busy(sid)) return
        const off = base.folder(t.root).learning === 'off' && readHabits(s).mode === 'off'
        if (off || !worthwhile(sid)) return
        void notice(sid).then(
          (result) => events('learned', { sid, asked: false, ...result }),
          // Nobody asked for it, so nobody needs to hear that it did not work.
          () => undefined
        )
      } catch {
        // The next answer tries again.
        waiting.delete(sid)
      }
    }, wait)
    timer.unref()
    waiting.set(sid, timer)
  }
  return {
    notice,
    /** The answer is over. What was asked for happens now, the rest once the conversation rests. */
    finished({ task, t, state }: Pick<Completion, 'task' | 't' | 'state'>) {
      if (state !== 'done' || task.job || task.review || task.isolated || s.read('tutorial:' + t.id)) return
      if (isBot(s, t.id)) return
      if (!task.own && asksToRemember(task.body)) {
        const fallback = () => {
          // The words of the person are better than nothing, once they looked at them.
          const body = oneLine(task.body)
          const { known } = base.add(base.folder(t.root).id, {
            kind: 'fact',
            body: body.slice(0, limits.memory),
            source: 'own',
            state: 'proposed',
            sid: t.id
          })
          events('learned', { sid: t.id, asked: true, kept: [], offered: +!known })
          events('refresh', t.id)
        }
        if (!canNotice(t.provider)) return fallback()
        void notice(t.id, true).then((result) => {
          if (result.kept.length || result.offered) events('learned', { sid: t.id, asked: true, ...result })
        }, fallback)
        return
      }
      if (canNotice(t.provider)) later(t.id, rest)
    },
    stop() {
      for (const timer of waiting.values()) clearTimeout(timer)
      waiting.clear()
    }
  }
}
