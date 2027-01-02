import type { Readable } from 'node:stream'
import type { LoginView } from '../../shared/aiAccounts'
import { availability, child, settled } from './identity'

const hosts: Record<string, string[]> = {
  claude: ['claude.ai', 'claude.com', 'anthropic.com'],
  codex: ['auth.openai.com', 'chatgpt.com']
}
/** An address counts once something follows it, because it may arrive in pieces. */
const said = /https:\/\/[^\s\p{Cc}"'<>]+(?=[\s\p{Cc}"'<>])|Paste code here|Login successful/u
/** What a program prints is not trusted, so only a page of its maker may be opened from there. */
function official(provider: string, text: string) {
  const url = URL.parse(text)
  return (
    url?.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port &&
    text.length <= 4000 &&
    !!hosts[provider]?.some((x) => url.hostname === x || url.hostname.endsWith('.' + x))
  )
}
type Waiting = {
  view: LoginView
  stop: AbortController
  /** Holds what belongs to this one login, so it stays out of every state that is sent around. */
  url?: string
  send?: (code: string) => void
  over: Promise<unknown>
}
/** Logins that wait for the person. The official program does the work, in a window of the browser. */
export function logins(changed: () => void, limit = 180000) {
  const waiting = new Map<string, Waiting>()
  function show(now: Waiting, view: Partial<LoginView>) {
    now.view = { ...now.view, ...view }
    changed()
  }
  function read(provider: string, now: Waiting, stream: Readable, over: () => void) {
    let text = ''
    stream.setEncoding('utf8')
    stream.on('data', (part: string) => {
      text = (text + part).slice(-16000)
      for (let hit = said.exec(text); hit; hit = said.exec(text)) {
        text = text.slice(hit.index + hit[0].length)
        if (hit[0] === 'Login successful') over()
        else if (hit[0] === 'Paste code here') show(now, { step: 'open', code: !!now.send })
        else {
          if (!now.url && official(provider, hit[0])) now.url = hit[0]
          show(now, { step: 'open', link: !!now.url })
        }
      }
    })
  }
  async function run(
    provider: string,
    env: NodeJS.ProcessEnv,
    again: boolean,
    now: Waiting,
    done: () => void
  ) {
    const { signal } = now.stop
    const state = await availability(provider, env, signal)
    if (signal.aborted || (state === 'readyAI' && !again)) return false
    if (state !== 'loginAI' && state !== 'readyAI') throw Error('CLI state: ' + state)
    const proc = child(provider, provider === 'claude' ? ['auth', 'login', '--claudeai'] : ['login'], env)
    if (provider === 'claude')
      now.send = (code) => {
        proc.stdin.write(code + '\n')
        show(now, { step: 'check' })
      }
    else proc.stdin.end()
    // An input that stays open could keep the program alive after its work is done.
    for (const stream of [proc.stdout, proc.stderr]) read(provider, now, stream, () => proc.stdin.end())
    const code = await settled(proc, limit, signal)
    now.send = undefined
    // Somebody who signed in while pressing cancel is signed in.
    if (code !== 0) {
      if (signal.aborted) return false
      throw Error('Login incomplete')
    }
    done()
    show(now, { step: 'check' })
    const after = await availability(provider, env)
    if (after === 'readyAI') return true
    throw Error(after === 'loginAI' ? 'Login incomplete' : 'CLI state: ' + after)
  }
  return {
    view: (key: string) => waiting.get(key)?.view,
    link: (key: string) => waiting.get(key)?.url,
    send: (key: string, code: string) => waiting.get(key)?.send?.(code),
    stop: (key: string) => waiting.get(key)?.stop.abort(),
    /** Replaces a working login only when asked to. Tells whether somebody has signed in now. */
    async begin(key: string, env: NodeJS.ProcessEnv, again: boolean, done: () => void) {
      if (waiting.has(key)) throw Error('Login waiting')
      const now: Waiting = {
        view: { step: 'start', link: false, code: false },
        stop: new AbortController(),
        over: Promise.resolve()
      }
      waiting.set(key, now)
      changed()
      const result = run(key.split(':')[0], env, again, now, done)
      now.over = result.catch(() => undefined)
      try {
        return await result
      } finally {
        waiting.delete(key)
        changed()
      }
    },
    /** Nothing may wait for a browser once the app is gone. */
    async close() {
      const all = [...waiting.values()]
      for (const x of all) x.stop.abort()
      const late = new Promise((resolve) => setTimeout(resolve, 3000).unref())
      await Promise.race([Promise.all(all.map((x) => x.over)), late])
    }
  }
}
