import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { commandLine, executable, stopTree } from '../system/launch'
import type { Availability } from '../../shared/aiAccounts'
import { record, text } from './claude'
import { commands } from '../../shared/catalog'

const program = (provider: string) =>
  Object.hasOwn(commands, provider) ? executable(commands[provider].split(' ')[0]) : undefined
/** One with a group of its own can be ended with everything it leaves behind. */
export function child(provider: string, args: string[], env: NodeJS.ProcessEnv, group = false) {
  const line = commandLine(program(provider), args)
  const proc = spawn(line.file, line.args, {
    // One of them replaces itself whenever it is asked for anything.
    env: { ...env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
    cwd: tmpdir(),
    detached: group && process.platform !== 'win32',
    windowsHide: true,
    windowsVerbatimArguments: line.verbatim
  })
  proc.stdin.on('error', () => proc.stdin.destroy())
  proc.stderr.resume()
  return proc
}
/** Waits for a process, but never for what it leaves behind, and not at all once it was told to stop. */
export function settled(proc: ChildProcess, limit: number, signal?: AbortSignal) {
  return new Promise<number | null>((resolve) => {
    let stopping = false
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      resolve(proc.exitCode)
    }
    const over = () => stopping || done()
    const stop = () => {
      if (stopping) return
      stopping = true
      void stopTree(proc, 0).then(done, done)
    }
    const timer = setTimeout(stop, limit)
    signal?.addEventListener('abort', stop)
    if (signal?.aborted) stop()
    proc.once('error', over)
    proc.once('close', over)
    // Something it started may hold the pipes open for as long as it runs.
    proc.once('exit', () => setTimeout(over, 200))
  })
}
async function command(
  provider: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  /** How much of what it says is read. */
  most = 0,
  signal?: AbortSignal
) {
  if (signal?.aborted) return { code: null, data: '' }
  const proc = child(provider, args, env)
  proc.stdin.end()
  let data = ''
  if (most)
    proc.stdout.on('data', (part) => {
      if (data.length < most) data += String(part).slice(0, most)
    })
  else proc.stdout.resume()
  const code = await settled(proc, 12000, signal)
  return { code, data }
}
export type Inspected = {
  state: Availability
  version?: string
  /** Changes with the person who is signed in, where the program tells. Nobody can read a name from it. */
  who?: string
}
const salt = randomBytes(32)
function clue(said: string) {
  try {
    const { email, orgId } = record(JSON.parse(said))
    const person = [text(email), text(orgId)]
    return person.some(Boolean)
      ? createHmac('sha256', salt).update(JSON.stringify(person)).digest('hex')
      : undefined
  } catch {
    return undefined
  }
}
/** Whether an official program can be used. Of the others it is only known that they are there. */
export async function inspect(
  provider: string,
  env: NodeJS.ProcessEnv,
  signal?: AbortSignal
): Promise<Inspected> {
  if (!program(provider)) return { state: 'missingAI' }
  const said = await command(provider, ['--version'], env, 256, signal)
  const numbers = said.data.match(/\b(\d+)\.(\d+)\.(\d+)\b/)
  if (said.code !== 0 || !numbers) return { state: 'unknownAI' }
  const [version, major, minor, patch] = numbers
  const number = Number(major) * 1e6 + Number(minor) * 1000 + Number(patch)
  const least: Record<string, number> = { claude: 2001354, codex: 153003 }
  if (number < least[provider]) return { state: 'oldAI', version }
  const question = {
    claude: ['auth', 'status', '--json'],
    codex: ['login', 'status'],
    // An earlier one would begin to sign in.
    antigravity: number >= 1005030 ? ['login', '--status'] : undefined
  }[provider]
  if (!question) return { state: 'foundAI', version }
  const { code, data } = await command(provider, question, env, provider === 'claude' ? 8192 : 0, signal)
  if (code === 0) return { state: 'readyAI', version, who: clue(data) }
  return { state: code === 1 ? 'loginAI' : 'unknownAI', version }
}
export const availability = async (...about: Parameters<typeof inspect>) => (await inspect(...about)).state
