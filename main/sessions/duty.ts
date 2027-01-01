import { z } from 'zod'
import { goal, timer, type Goal, type Timer } from '../../core/work/goal'
import { inputs, type Payload } from '../../shared/ipc'
import type { Events } from '../../shared/model'
import type { Dialogues } from '../agents/residents'
import type { Store } from '../context'

const goalKey = (sid: number) => 'goal:' + sid
const timerKey = (sid: number) => 'timers:' + sid
const timers = z.array(timer).default([])

/** What makes an agent go on by itself: the goal of a conversation, and moments it waits for. */
export function duty(s: Store, events: Events) {
  const goalOf = (sid: number) => s.load(goalKey(sid), goal.nullish()) ?? undefined
  const timersOf = (sid: number) => s.load(timerKey(sid), timers)
  const save = (sid: number, value: Goal | null) => {
    s.set(goalKey(sid), value)
    events('refresh', sid)
  }
  /** Adds what the agent tells. Without words of its own it can only change a goal that is known. */
  function changed(sid: number, change: Partial<Goal> | null) {
    const old = goalOf(sid)
    if (!change) return old && save(sid, null)
    const known = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined))
    if (old && (!change.text || change.text === old.text)) return save(sid, { ...old, ...known })
    if (change.text) save(sid, { text: change.text, state: 'active', rounds: 0, ...known })
  }
  function setTimers(sid: number, list: Timer[]) {
    if (!list.length && !timersOf(sid).length) return
    s.set(timerKey(sid), list)
    events('refresh', sid)
  }
  /** The agent is away. Its goal rests until the person lets it go on, and its moments are lost. */
  function ended(sid: number) {
    if (goalOf(sid)?.state === 'active') changed(sid, { state: 'paused' })
    const list = timersOf(sid)
    const lost = list.filter((x) => !x.lasting)
    if (!lost.length) return
    s.add(sid, 'lapsed', lost.map((x) => x.text.replace(/\s+/g, ' ').slice(0, 80)).join('\n'))
    setTimers(
      sid,
      list.filter((x) => x.lasting)
    )
  }
  // The app may have closed before it could say so.
  for (const { k } of s.all<{ k: string }>(
    "select k from settings where k like 'goal:%' or k like 'timers:%'"
  ))
    ended(Number(k.split(':')[1]))
  return {
    goal: changed,
    timers: setTimers,
    ended,
    goalOf,
    view: (sid: number) => {
      const found = goalOf(sid)
      return { goal: found?.state === 'gone' ? undefined : found, timers: timersOf(sid) }
    },
    actions: (
      live: Pick<Dialogues, 'goal' | 'close' | 'busyBeside'>,
      r: { enqueue: (sid: number, body: string) => void; stop: (sid: number) => void }
    ) => ({
      goal: [
        inputs.goal,
        async ({ sid, act, text = '', budget }: Payload<'goal'>) => {
          const { provider } = s.thread(sid)
          const known = goalOf(sid)
          if (act === 'set') {
            if (!text.trim()) throw Error('Empty')
            save(sid, { text: text.trim(), state: 'paused', rounds: 0, budget })
            r.enqueue(sid, '/goal ' + text.trim())
            return true
          }
          if (!known) return false
          if (act === 'resume') {
            r.enqueue(sid, provider === 'codex' ? '/goal resume' : '/goal ' + known.text)
            return true
          }
          // Claude Code works toward a goal in one long answer, so it rests when the answer stops.
          if (provider === 'claude') r.stop(sid)
          const heard = await live.goal(sid, act)
          if (act === 'pause') changed(sid, { state: 'paused' })
          else save(sid, heard ? null : { ...known, state: 'gone' })
          return true
        }
      ] as const,
      endTimer: [
        inputs.endTimer,
        async ({ sid, id, body }: Payload<'endTimer'>) => {
          const list = timersOf(sid)
          const found = list.find((x) => x.id === id)
          if (!found) return
          // Alone, it ends with the agent. Otherwise only the agent can take a single one back.
          if (list.length > 1 || found.lasting || live.busyBeside(sid)) return r.enqueue(sid, body)
          setTimers(sid, [])
          await live.close(sid)
        }
      ] as const
    })
  }
}
