import { execFileSync, execFile, spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { homedir } from 'node:os'
const windows = process.platform === 'win32'
const system = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
const systemTool = (name: string) => path.win32.join(system, name)
const powershell = systemTool('WindowsPowerShell\\v1.0\\powershell.exe')
/** With `everywhere`, a list that only names the agents does not hide what they need to run. */
export function executable(name: string, everywhere = false): string | undefined {
  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) return
  const home = homedir()
  const extra = windows
    ? [
        path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'cmd')
      ]
    : ['/opt/homebrew/bin', '/usr/local/bin']
  const own = process.env.SHIKAKI_CLI_PATH?.split(path.delimiter)
  const paths = (everywhere ? undefined : own) ?? [
    ...(own ?? []),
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
  const file = executable(name, true)
  if (!file?.toLowerCase().endsWith('.exe')) throw Error('Missing executable')
  return file
}
export function terminalShells(): Record<string, string[]> {
  if (!windows) return {}
  const shells: Record<string, string[]> = {
    PowerShell: [executable('pwsh') || powershell, '-NoLogo'],
    cmd: [systemTool('cmd.exe'), '/d']
  }
  // Git for Windows brings its own shell along. The one in `bin` also finds the tools beside it.
  const git = executable('git', true)
  const bash = git && path.join(path.dirname(path.dirname(git)), 'bin', 'bash.exe')
  if (bash && fs.existsSync(bash)) shells['Git Bash'] = [bash, '--login', '-i']
  const wsl = systemTool('wsl.exe')
  if (fs.existsSync(wsl)) shells.WSL = [wsl]
  return shells
}
/** Runs what the person wrote as if typed into their own shell, with the same paths. */
export function commandShell(words: string) {
  // With /s only the outer quotes are taken away, and what stands between them is read as it was typed.
  if (windows) return [systemTool('cmd.exe'), '/d', '/s', '/c', '"' + words + '"']
  const shell = process.env.SHELL || '/bin/sh'
  return [/\/(ba|z|fi|k|da)?sh$/.test(shell) ? shell : '/bin/sh', '-ilc', words]
}
/** cmd.exe reads quotes its own way, so its line must not be quoted for other programs. */
export const terminalArgs = ([file, ...args]: string[], win = windows) =>
  win && path.win32.basename(file).toLowerCase() === 'cmd.exe' ? args.join(' ') : args
/** What a wrapper made by npm, pnpm or Yarn starts, relative to its own folder. */
export function wrapped(text: string) {
  const all = [...text.matchAll(/^(.*)"%(?:~dp0|dp0%)\\?([^"%\r\n]+)"[ \t]+%\*/gm)]
  const target = all[0]?.[2]
  // One that starts several things, or something that is no program, is more than a wrapper.
  if (!target || all.some((x) => x[2] !== target) || /\.(cmd|bat|ps1)$/i.test(target)) return
  if (/\.exe$/i.test(target)) return { target, node: false, args: [] }
  if (!/_prog=node"|\bnode(\.exe"?)?[ \t]/i.test(text)) return
  const options = /(?:"%_prog%"|\bnode(?:\.exe"?)?)[ \t]+(-[^"%]*)$/i.exec(all[0][1])?.[1] ?? ''
  return { target, node: true, args: options.split(/\s+/).filter(Boolean) }
}
/** The program behind a wrapper. */
export function unwrapped(program: string) {
  let text: string
  try {
    if (fs.statSync(program).size > 20000) return
    text = fs.readFileSync(program, 'utf8')
  } catch {
    return
  }
  const found = wrapped(text)
  const folder = path.win32.dirname(program)
  const file = found && path.win32.join(folder, found.target)
  if (!file || !fs.existsSync(file)) return
  if (!found.node) return { file, args: [] }
  const beside = path.win32.join(folder, 'node.exe')
  const node = fs.existsSync(beside) ? beside : executable('node', true)
  if (node && /\.exe$/i.test(node)) return { file: node, args: [...found.args, file] }
}
export function commandLine(program: string | undefined, args: string[], win = windows) {
  if (!program) throw Error('Missing executable')
  if (!win) return { file: program, args, verbatim: false }
  if (/\.ps1$/i.test(program))
    return {
      file: powershell,
      args: ['-NoProfile', '-NonInteractive', '-File', program, ...args],
      verbatim: false
    }
  if (!/\.(cmd|bat)$/i.test(program)) return { file: program, args, verbatim: false }
  // The best way to keep what the person wrote away from a command interpreter is not to have one.
  const direct = unwrapped(program)
  if (direct) return { file: direct.file, args: [...direct.args, ...args], verbatim: false }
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
/** Every process with its parent and the time it began. Windows writes the time so that it can be compared. */
const listing = windows
  ? [
      powershell,
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "foreach($x in (New-Object Management.ManagementObjectSearcher('select ProcessId,ParentProcessId,CreationDate from Win32_Process')).Get()){[string]$x.ProcessId+' '+$x.ParentProcessId+' '+$x.CreationDate}"
    ]
  : ['ps', '-axo', 'pid=,ppid=,lstart=']
/** Everything a process started, directly or not, with the time each one began. */
async function descendants(root: number) {
  const table = await new Promise<string>((resolve) =>
    execFile(
      listing[0],
      listing.slice(1),
      { timeout: windows ? 5000 : 2000, maxBuffer: 1 << 24, windowsHide: true },
      (_, out) => resolve(out || '')
    )
  )
  const rows = table.split(/\r?\n/).flatMap((row) => {
    const [, pid, parent, born] = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(row) ?? []
    return pid ? [{ pid: Number(pid), parent: Number(parent), born: born.trim() }] : []
  })
  const born = new Map(rows.map((x) => [x.pid, x.born]))
  const found = new Map<number, string>()
  const next = [root]
  for (let pid = next.pop(); pid !== undefined; pid = next.pop())
    for (const row of rows)
      // Windows keeps the number of a parent that is gone, which may belong to something else by now.
      if (row.parent === pid && !found.has(row.pid) && !(windows && row.born < (born.get(pid) ?? ''))) {
        found.set(row.pid, row.born)
        next.push(row.pid)
      }
  return { found, born }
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
  if (!child.pid) {
    ask?.()
    return
  }
  const { found } = await descendants(child.pid)
  ask?.()
  await pause(grace)
  // Windows has no polite way, and takes its time to list everything.
  if (windows) {
    stopAgent(child)
    if (!found.size) return
  }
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
  if (windows) return
  end(await left(), 'SIGKILL')
}
/**
 * Ends a process that broke its word, with everything it started, and leaves it no time to do anything more.
 * It has to lead a group of its own. That is held still first, because looking up the rest takes a moment.
 */
export async function endAtOnce(child: ChildProcess) {
  const { pid } = child
  if (windows || !pid) return stopAgent(child)
  const tell = (to: number, signal: NodeJS.Signals) => {
    try {
      process.kill(to, signal)
    } catch {
      return // It ended by itself.
    }
  }
  tell(-pid, 'SIGSTOP')
  const { found } = await descendants(pid)
  for (const one of found.keys()) tell(one, 'SIGKILL')
  tell(-pid, 'SIGKILL')
}
export function launchAgent(
  cmd: string | undefined,
  args: string[],
  /** `lead`: it leads a group of its own, which can be ended as one. */
  { lead, ...opts }: { cwd: string; signal?: AbortSignal; env?: NodeJS.ProcessEnv; lead?: boolean }
) {
  const line = commandLine(cmd, args)
  if (!windows) return spawn(line.file, line.args, { ...opts, detached: !!lead })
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
/**
 * What is typed may meet a program that is just ending, or one that does not read. On Windows node-pty lets that
 * error go past everyone, and it would end everything that runs beside the terminal.
 */
export function survive(pty: import('node-pty').IPty) {
  if (!windows) return
  const { _agent: agent } = pty as unknown as { _agent?: { inSocket?: import('node:net').Socket } }
  agent?.inSocket?.on('error', () => undefined)
}
/** Ends the thread that read from a terminal. node-pty keeps it although the program is over. */
export function releaseTerminal(pty: import('node-pty').IPty) {
  if (!windows) return
  const { _agent: agent } = pty as unknown as { _agent?: { _getConsoleProcessList?: unknown } }
  if (typeof agent?._getConsoleProcessList !== 'function') return
  // There is nothing left to look for, and looking would fork.
  agent._getConsoleProcessList = () => Promise.resolve([])
  pty.kill()
}
/** The hidden consoles among `rows`, children of one process, that no running terminal uses. */
export function spareConsoles(rows: { pid: number; born: string; name: string }[], running: number[]) {
  const spare: number[] = []
  // Each terminal begins with its console, which its program follows at once.
  for (const row of rows.toSorted((a, b) => (a.born < b.born ? -1 : a.born > b.born ? 1 : 0)))
    if (row.name.toLowerCase() === 'conhost.exe') spare.push(row.pid)
    else if (running.includes(row.pid)) spare.pop()
  return spare
}
/** Windows leaves the hidden console of a terminal behind when its program is over. */
export function endSpareConsoles(running: () => number[]) {
  if (!windows) return
  const query = `select ProcessId,CreationDate,Name from Win32_Process where ParentProcessId=${process.pid}`
  const words = `foreach($x in (New-Object Management.ManagementObjectSearcher('${query}')).Get()){[string]$x.ProcessId+' '+$x.CreationDate+' '+$x.Name}`
  const before = new Set(running())
  execFile(
    powershell,
    ['-NoProfile', '-NonInteractive', '-Command', words],
    { timeout: 10000, windowsHide: true },
    (_, out) => {
      const rows = (out || '').split('\n').flatMap((row) => {
        const [, pid, born, name] = /^(\d+) (\S+) (.+)$/.exec(row.trim()) ?? []
        return pid ? [{ pid: Number(pid), born, name }] : []
      })
      // One that began meanwhile may only be listed by half. The next end looks again.
      if (running().some((pid) => !before.has(pid))) return
      for (const pid of spareConsoles(rows, [...before]))
        try {
          process.kill(pid)
        } catch {
          continue
        }
    }
  )
}
