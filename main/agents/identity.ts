import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { commandLine, executable, stopAgent } from '../system/launch'
import { isolated, type Availability } from '../../shared/aiAccounts'
import { codexLimits } from './limits'

function child(provider: string, args: string[], env: NodeJS.ProcessEnv) {
  if (!isolated.includes(provider)) throw Error('Unsupported CLI')
  const line = commandLine(executable(provider), args)
  const proc = spawn(line.file, line.args, {
    env,
    cwd: tmpdir(),
    windowsHide: true,
    windowsVerbatimArguments: line.verbatim
  })
  proc.stdin.on('error', () => proc.stdin.destroy())
  proc.stderr.resume()
  return proc
}
async function command(
  provider: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  version = false,
  timeout = 12000
) {
  const proc = child(provider, args, env)
  proc.stdin.end()
  let data = ''
  if (version)
    proc.stdout.on('data', (part) => {
      if (data.length < 256) data += String(part).slice(0, 256)
    })
  else proc.stdout.resume()
  const timer = setTimeout(() => stopAgent(proc), timeout)
  const code = await new Promise<number | null>((resolve) => {
    proc.once('error', () => resolve(null))
    proc.once('close', resolve)
  })
  clearTimeout(timer)
  return { code, data }
}
export async function availability(provider: string, env: NodeJS.ProcessEnv): Promise<Availability> {
  if (!executable(provider)) return 'missingAI'
  const version = await command(provider, ['--version'], env, true)
  const numbers = version.data.match(/\b(\d+)\.(\d+)\.(\d+)\b/)
  if (version.code !== 0 || !numbers) return 'unknownAI'
  const [, major, minor, patch] = numbers.map(Number)
  if (major * 1e6 + minor * 1000 + patch < (provider === 'claude' ? 2001354 : 153003)) return 'oldAI'
  const status = await command(
    provider,
    provider === 'claude' ? ['auth', 'status', '--json'] : ['login', 'status'],
    env
  )
  return status.code === 0 ? 'readyAI' : status.code === 1 ? 'loginAI' : 'unknownAI'
}
export async function login(provider: string, env: NodeJS.ProcessEnv) {
  if ((await availability(provider, env)) !== 'loginAI') throw Error('Check sign-in')
  const args = provider === 'claude' ? ['auth', 'login', '--claudeai'] : ['login']
  if ((await command(provider, args, env, false, 180000)).code !== 0) throw Error('Login incomplete')
}
export async function readCodex(env: NodeJS.ProcessEnv) {
  const proc = child('codex', ['app-server'], env)
  const send = (method: string, params: unknown, id?: number) =>
    proc.stdin.write(JSON.stringify({ method, params, id }) + '\n')
  const timer = setTimeout(() => stopAgent(proc), 8000)
  proc.on('error', () => proc.stdout.destroy())
  try {
    send('initialize', { clientInfo: { name: 'shikaki', title: 'Shikaki', version: '1' } }, 1)
    let data = ''
    for await (const chunk of proc.stdout) {
      data += String(chunk)
      if (data.length > 256000) break
      let index
      while ((index = data.indexOf('\n')) >= 0) {
        const line = data.slice(0, index)
        data = data.slice(index + 1)
        let frame
        try {
          frame = JSON.parse(line)
        } catch {
          continue
        }
        if (frame?.id === 1 && frame.result) {
          send('initialized', {})
          send('account/rateLimits/read', null, 2)
        }
        if (frame?.id === 2) return codexLimits(frame.result)
      }
    }
    return []
  } finally {
    clearTimeout(timer)
    proc.stdin.end()
    stopAgent(proc)
  }
}
