import type { AccountView, Limit } from '../../shared/aiAccounts'
import { newer } from './versions'
import { child, settled } from './identity'
import {
  ampUsage,
  antigravityUsage,
  claudeUsage,
  codexUsage,
  hermesUsage,
  kiloUsage,
  type Allowance
} from './limits'
import { record } from './claude'

type Send = (value: unknown) => void
type Reader = {
  args: string[]
  /** An earlier version does not know the question, and might take it for a request to the model. */
  least?: string
  /** Signed out, it opens a page by itself. So nobody but the person may ask first. */
  forward?: boolean
  /** Begins a conversation of single lines. Without it, the program prints its answer and ends. */
  open?: unknown
  /** Nothing yet, or null once it said that it cannot tell. */
  read: (said: string, send: Send) => Allowance | null | undefined
}
const json = (read: (raw: unknown) => ReturnType<Reader['read']>) => (said: string) => {
  try {
    return read(JSON.parse(said))
  } catch {
    return undefined
  }
}
/** Official programs that tell what is left without a request to the model. */
const readers: Record<string, Reader> = {
  claude: {
    args: [
      '-p',
      ...['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'],
      // Nothing of the person may begin to work for a mere question.
      ...['--no-session-persistence', '--strict-mcp-config', '--settings', '{"disableAllHooks":true}']
    ],
    open: {
      type: 'control_request',
      request_id: 'usage',
      request: { subtype: 'get_usage', skip_behaviors: true }
    },
    read: json((frame) => {
      const reply = record(record(frame).response)
      return reply.request_id === 'usage' ? (claudeUsage(reply.response) ?? null) : undefined
    })
  },
  codex: {
    args: ['app-server'],
    open: {
      method: 'initialize',
      params: { clientInfo: { name: 'shikaki', title: 'Shikaki', version: '1' } },
      id: 1
    },
    read: (said, send) =>
      json((raw) => {
        const frame = record(raw)
        if (frame.id === 1 && frame.result) {
          send({ method: 'initialized', params: {} })
          send({ method: 'account/rateLimits/read', params: null, id: 2 })
        }
        if (frame.id === 2 && frame.error)
          send({ method: 'account/read', params: { refreshToken: false }, id: 3 })
        else if (frame.id === 2) return codexUsage(frame.result) ?? null
        // A key has no plan. Who it belongs to is not looked at.
        if (frame.id === 3)
          return record(record(frame.result).account).type === 'apiKey' ? { limits: [] } : null
      })(said)
  },
  antigravity: { args: ['usage', '--output-format', 'json'], least: '1.5.22', read: json(antigravityUsage) },
  hermes: { args: ['usage', '--json'], least: '1.0.0', read: json(hermesUsage) },
  kilo: { args: ['profile', '--json'], least: '7.3.21', read: json(kiloUsage) },
  amp: { args: ['usage'], forward: true, read: ampUsage }
}
/** These have a way that is not settled, or that could not be tried out. */
const later = ['copilot', 'qoder', 'openclaw', 'kiro', 'grok', 'mistral-vibe', 'kimi']
export const tells = (provider: string): AccountView['tells'] =>
  Object.hasOwn(readers, provider)
    ? 'ask'
    : ['OpenAI', 'Anthropic'].includes(provider)
      ? 'answer'
      : later.includes(provider)
        ? 'later'
        : 'never'
export const forward = (provider: string) => !!readers[provider]?.forward
/** Whether this version would take the question for something else. */
export function tooOld(provider: string, version = '0.0.0') {
  const least = readers[provider]?.least
  return !!least && newer(least, version)
}
/** Asks the official program of an account what is left. Nothing else it says is kept. */
export async function askAllowance(provider: string, env: NodeJS.ProcessEnv, signal: AbortSignal) {
  const { args, open, read } = readers[provider]
  const proc = child(provider, args, env, true)
  const heard = new AbortController()
  const send: Send = (value) => proc.stdin.write(JSON.stringify(value) + '\n')
  let found: Allowance | null | undefined
  let text = ''
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (part: string) => {
    if (found !== undefined || text.length > 8e6) return
    text += part
    for (let end = text.indexOf('\n'); open && end >= 0 && found === undefined; end = text.indexOf('\n')) {
      found = read(text.slice(0, end), send)
      text = text.slice(end + 1)
    }
    if (found !== undefined) heard.abort()
  })
  if (open) send(open)
  else proc.stdin.end()
  await settled(proc, 25000, AbortSignal.any([signal, heard.signal]))
  // Some of them leave servers of tools behind.
  if (proc.pid && process.platform !== 'win32')
    try {
      process.kill(-proc.pid, 'SIGKILL')
    } catch {
      // Everything has ended already.
      proc.stdin.destroy()
    }
  return signal.aborted ? undefined : (found ?? (open ? undefined : read(text, send))) || undefined
}
/** Takes what came with an answer, which may be only a part of all there is. */
export function joined(old: Limit[], fresh: Limit[]) {
  if (!fresh.some((x) => x.unit === 'plan')) {
    const plan = old.filter((x) => x.unit === 'plan')
    return plan.length ? [...plan, ...fresh.filter((x) => x.blocked)] : fresh
  }
  const rest = new Map(fresh.map((x) => [x.id, x]))
  const kept = old
    .filter((x) => x.unit === 'plan')
    .map((x) => {
      const now = rest.get(x.id)
      rest.delete(x.id)
      return now ? { ...x, ...now, name: now.name ?? x.name, minutes: now.minutes ?? x.minutes } : x
    })
  return [...kept, ...rest.values()]
}
type State = {
  work?: Promise<void>
  stop?: AbortController
  trouble?: AccountView['trouble']
  /** When a program was last asked. Looking whether it can be asked does not count. */
  at?: number
}
/** One question at a time to each program. Nobody asks by themselves more often than once a minute. */
export function questions(changed: () => void) {
  const all = new Map<string, State>()
  const lines = new Map<string, Promise<void>>()
  let closed = false
  return {
    view: (key: string) => ({ asking: !!all.get(key)?.work, trouble: all.get(key)?.trouble }),
    /** What to do may end with the reason why it did not work. */
    ask(
      key: string,
      auto: boolean,
      work: (signal: AbortSignal, asks: () => void) => Promise<State['trouble']>
    ) {
      const old = all.get(key)
      if (old?.work) return old.work
      if (closed || (auto && old?.at && Date.now() - old.at < 60000)) return
      const stop = new AbortController()
      const now: State = { stop, trouble: old?.trouble, at: old?.at }
      all.set(key, now)
      const program = key.split(':')[0]
      const before = lines.get(program) ?? Promise.resolve()
      const gone = new Promise<void>((ok) => stop.signal.addEventListener('abort', () => ok()))
      // One that is no longer wanted does not wait for the others.
      now.work = Promise.race([before, gone]).then(async () => {
        try {
          const trouble = stop.signal.aborted
            ? undefined
            : await work(stop.signal, () => (now.at = Date.now()))
          if (!stop.signal.aborted) now.trouble = trouble
        } catch {
          now.trouble = 'limitUnread'
        } finally {
          now.work = undefined
          changed()
        }
      })
      const both = Promise.all([before, now.work]).then(() => undefined)
      lines.set(program, both)
      changed()
      return now.work
    },
    /** The answer would belong to a login that is gone. */
    async forget(key: string) {
      const old = all.get(key)
      all.delete(key)
      old?.stop?.abort()
      await old?.work
    },
    /** What was found out about the login before says nothing about this one. */
    anew(key: string) {
      const old = all.get(key)
      if (old) old.at = old.trouble = undefined
    },
    async close() {
      closed = true
      for (const { stop } of all.values()) stop?.abort()
      await Promise.all(lines.values())
    }
  }
}
