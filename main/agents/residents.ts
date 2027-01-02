import type { Goal, Timer } from '../../core/work/goal'
import type {
  AgentOptions,
  AgentResult,
  Attachment,
  Cause,
  InnerStep,
  Room,
  SideNote
} from '../../shared/model'
import type { ToolSource } from '../../shared/servers'
import type { Allowance } from './limits'
import { CodexDialogue, codexKey } from './codex'
import { Dialogue, keyOf as claudeKey } from './dialogue'

/** Where a process that stays reports what belongs to no answer. */
export type Listener = {
  /** The agent went on by itself and wants to be read. */
  woke: (sid: number) => void
  task?: (sid: number, change: SideNote) => void
  step?: (sid: number, step: InnerStep) => void
  room?: (sid: number, room: Room) => void
  goal?: (sid: number, change: Partial<Goal> | null) => void
  /** Every moment at which the agent wants to go on. */
  timers?: (sid: number, timers: Timer[]) => void
  /** The process ended, together with everything it ran. */
  ended?: (sid: number) => void
  /** Servers of tools that could not be reached. */
  unlinked?: (sid: number, names: string[]) => void
  /** The answer is over, and with it every subagent it waited for. */
  settled?: (sid: number, state: 'done' | 'stopped') => void
}
/** The same for one conversation. */
export type Reports = {
  woke: () => void
  task: (change: SideNote) => void
  step: (step: InnerStep) => void
  room: (room: Room) => void
  goal: (change: Partial<Goal> | null) => void
  timers: (timers: Timer[]) => void
  unlinked: (names: string[]) => void
  settled: (state: 'done' | 'stopped') => void
}
/** Something the person says while the agent works. It is read at the next step. */
export type Addition = { body: string; files: Attachment[]; read: () => void }
/** An agent that stays with its conversation. */
export interface Resident {
  /** What a request must share with the last one to be answered by the same process. */
  readonly key: string
  readonly closed: Promise<number | string>
  /** What goes on beside the answers. */
  readonly tasks: Set<string>
  /** Moments at which it goes on by itself. */
  readonly timers: Map<string, Timer>
  readonly used: number
  /** Cannot take another request. */
  readonly over: boolean
  /** Should not take another one, because it remembers something it no longer should. */
  stale: boolean
  readonly remote: string | null
  readonly resting: boolean
  /** Has something to say or to ask that belongs to no request. */
  readonly awake: Cause | false
  /** Does not know the conversation, so it has to begin a new one. */
  readonly forgotten: boolean
  /** Whether something said now would still reach the answer at work. */
  readonly steers: boolean
  take(options: AgentOptions, own?: boolean): Promise<AgentResult>
  steer(addition: Addition): string | undefined
  withdraw(key: string): Promise<boolean>
  /** Lets a goal rest or takes it back. */
  goal(act: 'pause' | 'clear'): Promise<boolean>
  output(task: string): Promise<string>
  endTask(task: string): Promise<boolean>
  /** What is left of the plan, if it can tell. */
  usage(): Promise<Allowance | undefined>
  /** What it can reach outside, and one more try to reach a part of it. */
  sources(): Promise<ToolSource[]>
  relink(name: string): Promise<void>
  close(grace?: number): Promise<number | string>
}
const kinds = { claude: [Dialogue, claudeKey], codex: [CodexDialogue, codexKey] } as const

const minute = 60000
/** How long a process waits for its next request, and how many may wait at the same time. */
const rest = { idle: 30 * minute, working: 24 * 60 * minute, most: 4 }
/** The processes that stay with their conversations between requests. */
export function dialogues(listener: Listener) {
  const all = new Map<number, Resident>()
  function trim() {
    const waiting = [...all].filter(([, x]) => x.resting).sort(([, a], [, b]) => b.used - a.used)
    let kept = 0
    for (const [sid, x] of waiting) {
      // Whoever waits for a moment has to be there when it comes.
      if (x.timers.size) continue
      const age = Date.now() - x.used
      if (x.tasks.size ? age > rest.working : ++kept > rest.most || age > rest.idle) void close(sid)
    }
  }
  const clock = setInterval(trim, minute)
  clock.unref()
  async function close(sid: number, grace?: number) {
    const found = all.get(sid)
    if (!found) return
    all.delete(sid)
    await found.close(grace)
  }
  async function run(options: AgentOptions, program: string): Promise<AgentResult> {
    const { sid, own } = options.live!
    const [Kind, keyOf] = kinds[options.thread.provider === 'codex' ? 'codex' : 'claude']
    let found = all.get(sid)
    if (
      found &&
      (found.over || found.stale || found.key !== keyOf(options) || found.remote !== options.thread.remote)
    ) {
      await close(sid)
      found = undefined
    }
    if (!found) {
      // It ended before anybody could read what it wanted to say.
      if (own) return {}
      const made: Resident = new Kind(options, program, {
        woke: () => all.get(sid) === made && listener.woke(sid),
        task: (change) => listener.task?.(sid, change),
        step: (step) => listener.step?.(sid, step),
        room: (room) => listener.room?.(sid, room),
        goal: (change) => listener.goal?.(sid, change),
        timers: (timers) => all.get(sid) === made && listener.timers?.(sid, timers),
        unlinked: (names) => all.get(sid) === made && listener.unlinked?.(sid, names),
        settled: (state) => listener.settled?.(sid, state)
      })
      found = made
      all.set(sid, made)
      void made.closed.then(() => {
        if (all.get(sid) === made) all.delete(sid)
        // A successor may already run work of its own.
        if (!all.has(sid)) listener.ended?.(sid)
      })
    }
    try {
      return await found.take(options, own)
    } catch (e) {
      if (!found.forgotten || !options.thread.remote || options.signal.aborted) throw e
      await close(sid)
      return run({ ...options, spent: undefined, thread: { ...options.thread, remote: null } }, program)
    } finally {
      trim()
    }
  }
  /** Lets the next request begin with a new process. */
  async function renew(sid: number) {
    const found = all.get(sid)
    if (found) found.stale = true
    if (found?.resting) await close(sid)
  }
  return {
    run,
    close,
    renew,
    /** After another login. Work in the background only ends with it where somebody agreed. */
    renewAll(uses: (sid: number) => boolean, ends: (sid: number) => boolean) {
      for (const [sid, x] of all) {
        if (!uses(sid)) continue
        x.stale = true
        if (x.resting && (!x.tasks.size || ends(sid))) void close(sid)
      }
    },
    /** The conversation of everything that goes on in the background. */
    beside: (uses: (sid: number) => boolean) =>
      [...all].flatMap(([sid, x]) => (x.tasks.size && uses(sid) ? [...x.tasks].map(() => sid) : [])),
    output: async (sid: number, task: string) => all.get(sid)?.output(task),
    goal: async (sid: number, act: 'pause' | 'clear') => !!(await all.get(sid)?.goal(act)),
    busyBeside: (sid: number) => !!all.get(sid)?.tasks.size,
    endTask: async (sid: number, task: string) => !!(await all.get(sid)?.endTask(task)),
    steers: (sid: number) => !!all.get(sid)?.steers,
    steer: (sid: number, addition: Addition) => all.get(sid)?.steer(addition),
    withdraw: async (sid: number, key: string) => (await all.get(sid)?.withdraw(key)) ?? true,
    sources: async (sid: number) => all.get(sid)?.sources(),
    /** Nothing if nobody with the present login is there, and null from one that cannot tell. */
    async usage(sid: number) {
      const found = all.get(sid)
      if (!found || found.stale || found.over) return
      const late = new Promise<undefined>((resolve) => setTimeout(resolve, 10000, undefined).unref())
      const told = await Promise.race([found.usage().catch(() => undefined), late])
      return found.stale ? undefined : (told ?? null)
    },
    relink: async (sid: number, name: string) => all.get(sid)?.relink(name),
    /** Processes that nobody waits for end, so that the next request starts the program anew. */
    async rest(sids: number[]) {
      const found = sids.filter((sid) => all.has(sid))
      if (found.some((sid) => !all.get(sid)!.resting || all.get(sid)!.tasks.size)) return false
      await Promise.all(found.map((sid) => close(sid)))
      return true
    },
    awake: (sid: number) => all.get(sid)?.awake ?? false,
    /** Conversations with something in the background. */
    working: () => [...all].filter(([, x]) => x.tasks.size).map(([sid]) => sid),
    async stop() {
      clearInterval(clock)
      await Promise.all([...all.keys()].map((sid) => close(sid, 500)))
    }
  }
}
export type Dialogues = ReturnType<typeof dialogues>
