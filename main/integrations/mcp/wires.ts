import { homedir } from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import type { ServerPlan } from '../../../core/agents/servers'
import { Trouble } from '../../../shared/integrations/problems'
import { executable, launchAgent, stopTree } from '../../system/launch'

/** The way messages travel to one server and back. */
export type Wire = {
  /** Whether everything a message brings has arrived once sending it is over. */
  settles: boolean
  send: (message: object, signal: AbortSignal) => Promise<void>
  close: () => Promise<void>
}
export type Ears = { message: (value: unknown) => void; lost: (why: Error) => void }
export const most = 4e6

/** Only what a program needs to run at all. What else Shikaki knows is not its business. */
function surroundings(command: string, own: Record<string, string>) {
  const passed = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP']
  if (process.platform === 'win32')
    passed.push('APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'SystemRoot', 'PATHEXT', 'ComSpec', 'ProgramFiles')
  const env: Record<string, string> = {}
  for (const key of passed) if (process.env[key]) env[key] = process.env[key]
  // An app that was started from the desktop knows few places, and its helpers stand beside it.
  const places = [path.dirname(command), process.env.PATH ?? '', '/opt/homebrew/bin', '/usr/local/bin']
  env.PATH = places.filter(Boolean).join(path.delimiter)
  return { ...env, ...own }
}
/** Cuts bytes into lines without ever holding more than one answer may have. */
function lines(take: (line: string) => void, full: () => void) {
  let held: Buffer[] = []
  let size = 0
  return (chunk: Buffer) => {
    let from = 0
    for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, from)) {
      const line = Buffer.concat([...held, chunk.subarray(from, end)])
      if (line.length > most) return full()
      held = []
      size = 0
      from = end + 1
      take(line.toString('utf8'))
    }
    const rest = chunk.subarray(from)
    size += rest.length
    if (size > most) return full()
    if (rest.length) held.push(rest)
  }
}
function read(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // Some programs also write notes for people where their messages go.
    return undefined
  }
}

/** The end of what it wrote, from a whole word on: half a key could not be recognized any more. */
const tail = (said: string) => (said.length > 2000 ? said.slice(-2000).replace(/^\S+/, '') : said).trim()

export function program(plan: Extract<ServerPlan, { kind: 'program' }>, ears: Ears): Wire {
  const command = path.isAbsolute(plan.command) ? plan.command : executable(plan.command)
  const grouped = process.platform !== 'win32'
  // For a wrapper, Windows would start its shell, which then only ends.
  if (!command || (!grouped && !fs.existsSync(command))) throw new Trouble('serverStart', plan.command)
  const child = launchAgent(command, plan.args, {
    cwd: homedir(),
    env: surroundings(command, plan.env),
    lead: grouped
  })
  let said = ''
  let over: Promise<void> | undefined
  /** Its helpers can outlive it. They still share its group. */
  const leftovers = (signal: NodeJS.Signals) => {
    if (!grouped || !child.pid) return
    try {
      process.kill(-child.pid, signal)
    } catch {
      return // Nobody is left.
    }
  }
  const close = () =>
    (over ??= (async () => {
      await stopTree(child, 1500, () => child.stdin?.end())
      leftovers('SIGKILL')
    })())
  child.stdout?.on(
    'data',
    lines(
      (line) => {
        const message = read(line)
        if (message !== undefined) ears.message(message)
      },
      () => ears.lost(new Trouble('large'))
    )
  )
  child.stderr?.on('data', (chunk: Buffer) => (said = (said + chunk.toString('utf8')).slice(-4000)))
  child.stdin?.on('error', () => undefined)
  child.on('error', (error) => ears.lost(new Trouble('serverStart', error.message)))
  child.on('exit', () => {
    // Windows has no groups, but still knows who started its helpers.
    if (!grouped) void close()
    leftovers('SIGTERM')
    setTimeout(() => leftovers('SIGKILL'), 500).unref()
    // What it wrote last may still be on its way.
    setTimeout(() => ears.lost(new Trouble('serverStopped', tail(said))), 20)
  })
  return {
    settles: false,
    send: async (message) => {
      child.stdin?.write(JSON.stringify(message) + '\n')
    },
    close
  }
}

/** Every event of a stream of events, which may also be a plain answer. */
async function listen(response: Response, take: (event: string, data: string) => void) {
  const reader = response.body?.getReader()
  const events = !!response.headers.get('content-type')?.includes('text/event-stream')
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  const cut = () => {
    for (let gap = /\r?\n\r?\n/.exec(text); gap; gap = /\r?\n\r?\n/.exec(text)) {
      const rows = text.slice(0, gap.index).split(/\r?\n/)
      text = text.slice(gap.index + gap[0].length)
      size = text.length
      const values = (name: string) =>
        rows.filter((x) => x.startsWith(name + ':')).map((x) => x.slice(name.length + 1).replace(/^ /, ''))
      take(values('event')[0] ?? 'message', values('data').join('\n'))
    }
  }
  while (reader) {
    const part = await reader.read().catch((error: unknown) => {
      // It was cut off in the middle of its answer.
      if (error instanceof Error && error.name !== 'AbortError') throw new Trouble('network', error.message)
      throw error
    })
    if (part.done) break
    size += part.value.length
    if (size > most) {
      await reader.cancel()
      throw new Trouble('large')
    }
    const more = decoder.decode(part.value, { stream: true })
    text += more
    if (events && more.includes('\n')) cut()
  }
  if (!events) return take('message', text)
  text += '\n\n'
  cut()
}
/** The session ended on the other side. A new one may go on. */
export class Expired extends Error {}
async function checked(response: Response, plan: Extract<ServerPlan, { kind: 'url' }>, session = '') {
  if (response.ok) return response
  await response.body?.cancel()
  const { status } = response
  const how = response.headers.get('www-authenticate') ?? ''
  if (status === 401 || status === 403)
    throw new Trouble(
      !Object.keys(plan.headers).length && /resource_metadata/i.test(how) ? 'needsLogin' : 'needsKey',
      'HTTP ' + status
    )
  if (status === 404 && session) throw new Expired()
  throw new Trouble(status === 429 ? 'busy' : 'network', 'HTTP ' + status)
}
/** A request that fails on the way has no answer worth reading. */
const reached = (work: Promise<Response>) =>
  work.catch((error: unknown) => {
    const { name, message } = error instanceof Error ? error : new Error(String(error))
    throw name === 'AbortError' ? error : new Trouble('network', message)
  })

export function http(plan: Extract<ServerPlan, { kind: 'url' }>, ears: Ears): Wire {
  let session = ''
  let version = ''
  const leaving = new AbortController()
  const headers = () => ({
    ...plan.headers,
    ...(session && { 'Mcp-Session-Id': session }),
    ...(version && { 'MCP-Protocol-Version': version })
  })
  return {
    settles: true,
    send: async (message, signal) => {
      const response = await reached(
        fetch(plan.url, {
          method: 'POST',
          headers: {
            ...headers(),
            Accept: 'application/json, text/event-stream',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(message),
          signal: AbortSignal.any([signal, leaving.signal]),
          redirect: 'error'
        })
      )
      await checked(response, plan, session)
      session ||= response.headers.get('mcp-session-id') ?? ''
      await listen(response, (_, data) => {
        const value = read(data)
        for (const one of Array.isArray(value) ? value : [value]) {
          version ||= (one as { result?: { protocolVersion?: string } })?.result?.protocolVersion ?? ''
          if (one !== undefined) ears.message(one)
        }
      })
    },
    close: async () => {
      if (leaving.signal.aborted) return
      leaving.abort()
      if (!session) return
      await fetch(plan.url, {
        method: 'DELETE',
        headers: headers(),
        signal: AbortSignal.timeout(1000),
        redirect: 'error'
      })
        .then((x) => x.body?.cancel())
        .catch(() => undefined)
    }
  }
}

/** The older way: one stream brings everything, and it names the place to send to. */
export function stream(plan: Extract<ServerPlan, { kind: 'url' }>, ears: Ears): Wire {
  const leaving = new AbortController()
  let found: (place: string) => void
  const place = new Promise<string>((resolve) => (found = resolve))
  void (async () => {
    const response = await reached(
      fetch(plan.url, {
        headers: { ...plan.headers, Accept: 'text/event-stream' },
        signal: leaving.signal,
        redirect: 'error'
      })
    )
    await checked(response, plan)
    await listen(response, (event, data) => {
      if (event !== 'endpoint') {
        const value = read(data)
        if (value !== undefined) ears.message(value)
        return
      }
      const target = new URL(data, plan.url)
      // The keys go along, so they may not be led elsewhere.
      if (target.origin === new URL(plan.url).origin) found(target.href)
      else ears.lost(new Trouble('network', 'endpoint'))
    })
    throw new Trouble('serverStopped')
  })().catch((error: Error) => ears.lost(error))
  const gone = new Promise<never>((_, no) =>
    leaving.signal.addEventListener('abort', () => no(new Trouble('serverStopped')), { once: true })
  )
  gone.catch(() => undefined)
  return {
    settles: false,
    send: async (message, signal) => {
      const target = await Promise.race([place, gone])
      const response = await reached(
        fetch(target, {
          method: 'POST',
          headers: { ...plan.headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(message),
          signal: AbortSignal.any([signal, leaving.signal]),
          redirect: 'error'
        })
      )
      await checked(response, plan)
      await response.body?.cancel()
    },
    close: async () => leaving.abort()
  }
}
export function wireOf(plan: ServerPlan, ears: Ears) {
  if (plan.kind === 'program') return program(plan, ears)
  return plan.transport === 'sse' ? stream(plan, ears) : http(plan, ears)
}
