import { execFileSync, execFile, spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { homedir } from 'node:os'
const windows = process.platform === 'win32'
const system = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
const systemTool = (name: string) => path.win32.join(system, name)
export function executable(name: string) {
  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) return
  const home = homedir()
  const extra = windows
    ? [
        path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'cmd')
      ]
    : ['/opt/homebrew/bin', '/usr/local/bin']
  const paths = process.env.SHIKAKI_CLI_PATH?.split(path.delimiter) ?? [
    ...(process.env.PATH || process.env.Path || '').split(path.delimiter),
    ...['.local', '.volta', '.opencode'].map((x) => path.join(home, x, 'bin')),
    ...extra
  ]
  for (const s of paths) {
    const folder = s.replace(/^"(.+)"$/, '$1')
    if (!path.isAbsolute(folder)) continue
    for (const suffix of windows ? ['.exe', '.cmd', '.bat', '.ps1'] : ['']) {
      const file = path.join(folder, name + suffix)
      try {
        fs.accessSync(file, fs.constants.X_OK)
        if (fs.statSync(file).isFile()) return file
      } catch {
        continue
      }
    }
  }
}
export function gitProgram(name: string) {
  if (!windows || !['git', 'gh'].includes(name)) return name
  const file = executable(name)
  if (!file?.toLowerCase().endsWith('.exe')) throw Error('Missing executable')
  return file
}
export function terminalShells(): Record<string, string[]> {
  if (!windows) return {}
  const shells: Record<string, string[]> = {
    PowerShell: [executable('pwsh') || systemTool('WindowsPowerShell\\v1.0\\powershell.exe'), '-NoLogo'],
    cmd: [systemTool('cmd.exe'), '/d']
  }
  const wsl = systemTool('wsl.exe')
  if (fs.existsSync(wsl)) shells.WSL = [wsl]
  return shells
}
/** Runs what the person wrote as if typed into their own shell, with the same paths. */
export function commandShell(words: string) {
  if (windows) return [systemTool('cmd.exe'), '/d', '/c', words]
  const shell = process.env.SHELL || '/bin/sh'
  return [/\/(ba|z|fi|k|da)?sh$/.test(shell) ? shell : '/bin/sh', '-ilc', words]
}
export function commandLine(program: string | undefined, args: string[], win = windows) {
  if (!program) throw Error('Missing executable')
  if (!win) return { file: program, args, verbatim: false }
  if (/\.ps1$/i.test(program))
    return {
      file: systemTool('WindowsPowerShell\\v1.0\\powershell.exe'),
      args: ['-NoProfile', '-NonInteractive', '-File', program, ...args],
      verbatim: false
    }
  if (!/\.(cmd|bat)$/i.test(program)) return { file: program, args, verbatim: false }
  // Prefer the actual npm entrypoint to passing user text through a command interpreter.
  const name = path.win32.basename(program, path.win32.extname(program))
  const npm: Record<string, string> = {
    codex: '@openai/codex/bin/codex.js',
    claude: '@anthropic-ai/claude-code/cli.js',
    pi: '@mariozechner/pi-coding-agent/dist/cli.js'
  }
  if (Object.hasOwn(npm, name)) {
    const js = path.win32.join(path.win32.dirname(program), 'node_modules', npm[name])
    const node = executable('node')
    if (node && /\.exe$/i.test(node) && fs.existsSync(js))
      return { file: node, args: [js, ...args], verbatim: false }
  }
  if ([program, ...args].some((x) => /[\x00-\x1f%!"&|<>^()]/.test(x)))
    throw Error('Use the native executable')
  const quoted = [program, ...args].map((x) => '"' + x + '"').join(' ')
  return {
    file: systemTool('cmd.exe'),
    args: ['/d', '/v:off', '/s', '/c', '"' + quoted + '"'],
    verbatim: true
  }
}
export function stopAgent(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null || child.killed) return
  if (windows && child.pid) {
    execFile(
      systemTool('taskkill.exe'),
      ['/PID', String(child.pid), '/T', '/F'],
      { windowsHide: true, timeout: 5000 },
      (err) => {
        if (err && child.exitCode === null) child.kill()
      }
    )
  } else child.kill()
}
/** Everything a process started, directly or not, with the time each one began. */
async function descendants(root: number) {
  const table = await new Promise<string>((resolve) =>
    execFile('ps', ['-axo', 'pid=,ppid=,lstart='], { timeout: 2000, maxBuffer: 1 << 24 }, (_, out) =>
      resolve(out || '')
    )
  )
  const rows = table.split('\n').flatMap((row) => {
    const [, pid, parent, born] = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(row) ?? []
    return pid ? [{ pid: Number(pid), parent: Number(parent), born: born.trim() }] : []
  })
  const found = new Map<number, string>()
  const next = [root]
  for (let pid = next.pop(); pid !== undefined; pid = next.pop())
    for (const row of rows)
      if (row.parent === pid && !found.has(row.pid)) {
        found.set(row.pid, row.born)
        next.push(row.pid)
      }
  return { found, born: new Map(rows.map((x) => [x.pid, x.born])) }
}
/**
 * Asks a process to finish, gives it a moment, then ends it together with everything it started. What it
 * started is looked up before asking, because nothing leads there once the process is gone.
 */
export async function stopTree(child: ChildProcess, grace: number, ask?: () => void) {
  const over = () => child.exitCode !== null || child.signalCode !== null
  const pause = (ms: number) =>
    new Promise<void>((resolve) => {
      if (over()) return resolve()
      const timer = setTimeout(resolve, ms)
      child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  if (windows || !child.pid) {
    ask?.()
    await pause(grace)
    stopAgent(child)
    return
  }
  const { found } = await descendants(child.pid)
  ask?.()
  await pause(grace)
  const left = async () => {
    const now = await descendants(child.pid!)
    if (!over()) for (const [pid, born] of now.found) found.set(pid, born)
    // A number may have been given to another program since.
    return [...found].filter(([pid, born]) => now.born.get(pid) === born).map(([pid]) => pid)
  }
  const end = (pids: number[], signal: NodeJS.Signals) => {
    for (const pid of pids)
      try {
        process.kill(pid, signal)
      } catch {
        continue // It ended by itself.
      }
    if (!over()) child.kill(signal)
  }
  const first = await left()
  end(first, 'SIGTERM')
  if (!first.length && over()) return
  await new Promise((resolve) => setTimeout(resolve, 200))
  end(await left(), 'SIGKILL')
}
export function launchAgent(
  cmd: string | undefined,
  args: string[],
  opts: { cwd: string; signal?: AbortSignal; env?: NodeJS.ProcessEnv }
) {
  const line = commandLine(cmd, args)
  if (!windows) return spawn(line.file, line.args, opts)
  opts.signal?.throwIfAborted()
  const child = spawn(line.file, line.args, {
    cwd: opts.cwd,
    env: opts.env,
    windowsHide: true,
    windowsVerbatimArguments: line.verbatim
  })
  const abort = () => stopAgent(child)
  opts.signal?.addEventListener('abort', abort, { once: true })
  child.once('close', () => opts.signal?.removeEventListener('abort', abort))
  return child
}

// node-pty 1.1.0 uses child_process.fork during ConPTY shutdown. A packaged
// Electron process cannot service that fork with RunAsNode disabled.
export function stopTerminal(pty: Pick<import('node-pty').IPty, 'pid' | 'kill'>) {
  if (!windows) return pty.kill()
  if (!Number.isSafeInteger(pty.pid) || pty.pid <= 0) throw Error('Terminal')
  try {
    execFileSync(systemTool('taskkill.exe'), ['/PID', String(pty.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 2000
    })
  } catch {
    // The shell may have exited between the request and taskkill.
    try {
      process.kill(pty.pid, 0)
    } catch {
      return
    }
    throw Error('Terminal still running')
  }
}
