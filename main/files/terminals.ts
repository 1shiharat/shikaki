import { randomUUID } from 'node:crypto'
import { stripVTControlCharacters } from 'node:util'
import type { Workspace } from '../context'
import { inputs, type Payload } from '../../shared/ipc'
import { worksBy } from '../../core/agents/ownScreen'
import { apart, caller, shownText, titles } from '../../core/text/terminal'
import { ownPane, paneOf, taskOf, type CommandKind } from '../../core/work/commands'
import { trustedRoot } from '../storage/trust'
import {
  commandShell,
  endSpareConsoles,
  releaseTerminal,
  stopTerminal,
  survive,
  terminalArgs,
  terminalShells
} from '../system/launch'
import { screens } from './screens'
import { developmentPorts } from './servers'

type Terminal = {
  id: string
  sid: number
  pane: number
  pty: import('node-pty').IPty
  buffer: string
  /** Whether something was written since it was kept. */
  fresh?: boolean
  agent?: string
  task?: CommandKind
  stopped?: boolean
  port?: number
  /** The title its program gave says that it works. */
  working?: boolean
  /** Its size changed while its program was still starting, and may have been missed. */
  resized?: boolean
}
/** The program of a conversation in a screen of its own. Whoever starts it learns how it ends. */
export type OwnProgram = {
  launch: string[]
  env: NodeJS.ProcessEnv
  over: (info: { tail: string; code: number; stopped: boolean }) => void
}
export type Ended = {
  sid: number
  pane: number
  task: CommandKind
  words: string
  code: number
  stopped: boolean
  tail: string
}

/** Every terminal of this process, whoever opened it: their consoles can only be told apart all together. */
const running = new Set<import('node-pty').IPty>()

/** The shells beside a conversation, and the registered commands that run in them. */
export function terminals(
  { s, win, events, guard, identities }: Pick<Workspace, 's' | 'win' | 'events' | 'guard' | 'identities'>,
  hooks: {
    /** Finds the repository, whose commands `line` then reads. */
    ready: (sid: number) => Promise<unknown>
    line: (sid: number, task: CommandKind) => string
    ended: (info: Ended) => void
    vault: { seal: (value: string) => string; unseal: (value: string) => string }
  }
) {
  const terms = new Map<string, Terminal>()
  /** What a finished command wrote, so that its tab can still be read. */
  const past = new Map<string, { info: Ended; buffer: string }>()
  /** Terminals stand in the same place one after the other, so the next one begins with the last size. */
  let size = { cols: 80, rows: 24 }
  const book = screens(s, hooks.vault, () => new Set([...terms.values()].map((x) => x.id)))
  function keep(term: Terminal) {
    if (!term.fresh || term.pane === ownPane || !book.isOn()) return
    term.fresh = false
    const { id, sid, pane, agent, task } = term
    try {
      const text = shownText(term.buffer, { height: term.pty.rows }).slice(-100000)
      book.save({ id, sid, pane, agent, task, at: Date.now() }, text)
    } catch {
      // The key storage is away for now. The terminal itself goes on.
      term.fresh = true
    }
  }
  const keeping = setInterval(() => [...terms.values()].forEach(keep), 15000)
  let tidying: NodeJS.Timeout | undefined
  function tidy(pty: Terminal['pty']) {
    releaseTerminal(pty)
    clearTimeout(tidying)
    tidying = setTimeout(() => endSpareConsoles(() => [...running].map((x) => x.pid)), 3000)
    tidying.unref()
  }
  const root = (p: { sid: number }) => trustedRoot(s, s.thread(p.sid).root)
  const key = (p: { sid: number; pane?: number | string }) => p.sid + ':' + p.pane
  win.on('closed', () => {
    clearInterval(keeping)
    clearTimeout(tidying)
    for (const t of terms.values()) {
      keep(t)
      try {
        stopTerminal(t.pty)
      } catch {
        continue
      }
    }
  })
  const owned = (sessions: number[]) =>
    [...terms].filter(([k]) => sessions.includes(Number(k.split(':')[0]))).map(([, term]) => term)
  const of = (sessions: number[]) => owned(sessions).length
  function halt(term: Terminal) {
    term.stopped = true
    stopTerminal(term.pty)
  }
  const close = (sessions: number[]) => owned(sessions).forEach(halt)

  function open(p: Payload<'terminal'>) {
    const k = key(p)
    const running = terms.get(k)
    if (running) {
      if (p.agent && running.agent !== p.agent) throw Error('Terminal busy')
      return running.buffer
    }
    if (taskOf(p.pane)) {
      const before = past.get(k)
      // The tab reads the screen first, and then learns that it is over.
      setImmediate(() => {
        if (before) events('ended', { ...before.info, past: true })
        events('exit', k)
      })
      return before?.buffer ?? ''
    }
    if (p.pane === ownPane) {
      // Only its conversation begins it. Whoever looks too late learns that it is over.
      setImmediate(() => events('exit', k))
      return ''
    }
    if (p.agent) {
      if (!p.accepted) throw Error('CLI requires write access')
      guard({ ...s.thread(p.sid), provider: p.agent, model: '' }, { terminal: true })
    }
    const launch: string[] | undefined = p.agent
      ? require('../agents/agents.js').terminal(p.agent, p.team)
      : process.platform === 'win32'
        ? terminalShells()[p.shell || 'PowerShell']
        : [process.env.SHELL || '/bin/sh']
    return start(p, launch).buffer
  }
  function start(
    p: Payload<'terminal'>,
    launch?: string[],
    task?: CommandKind,
    words = '',
    own?: Pick<OwnProgram, 'env' | 'over'>
  ) {
    if (!launch?.[0]) throw Error('Shell unavailable')
    const k = key(p)
    const thread = s.thread(p.sid)
    const cwd = root(p)
    const lease = own
      ? { env: own.env, release: () => undefined }
      : identities?.terminal({ ...thread, provider: p.agent || thread.provider })
    let pty: import('node-pty').IPty
    try {
      pty = require('node-pty').spawn(launch[0], terminalArgs(launch), {
        cwd,
        useConpty: true,
        useConptyDll: false,
        ...size,
        env: {
          ...(lease?.env ?? process.env),
          TERM: 'xterm-256color',
          ...(p.team !== undefined && { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' })
        }
      })
    } catch (error) {
      lease?.release()
      throw error
    }
    running.add(pty)
    survive(pty)
    past.delete(k)
    const t: Terminal = {
      id: randomUUID(),
      sid: p.sid,
      pane: p.pane,
      pty,
      buffer: words && '$ ' + words + '\r\n',
      agent: p.agent,
      task
    }
    terms.set(k, t)
    const hear = caller()
    const read = titles()
    pty.onData((value: string) => {
      t.buffer = (t.buffer + value).slice(-150000)
      t.fresh = true
      events('output', { k, value })
      const said = hear(value)
      if (said) events('called', { sid: p.sid, pane: p.pane, agent: p.agent, words: said.words })
      const title = p.agent || own ? read(value) : undefined
      if (title !== undefined && t.resized) again(t)
      if (title !== undefined && worksBy(title) !== !!t.working) {
        t.working = !t.working
        events('working', { sid: p.sid, pane: p.pane, on: t.working })
        if (own) events('refresh', p.sid)
      }
      if (t.task !== 'start' || t.port) return
      t.port = developmentPorts([t.buffer]).at(-1)
      if (t.port) events('serving', { sid: p.sid, port: t.port })
    })
    pty.onExit(({ exitCode, signal }) => {
      lease?.release()
      running.delete(pty)
      terms.delete(k)
      tidy(pty)
      keep(t)
      // A program that was ended from outside reports 0 here, which would look like success.
      const code = signal ? 128 + signal : exitCode
      const tail = () => stripVTControlCharacters(apart(t.buffer)).replaceAll('\r', '').trim().slice(-4000)
      if (own) own.over({ tail: tail(), code, stopped: !!t.stopped })
      else if (!t.task && !t.stopped)
        events('called', { sid: p.sid, pane: p.pane, agent: p.agent, over: code })
      if (t.task) {
        const info: Ended = {
          sid: p.sid,
          pane: p.pane,
          task: t.task,
          words,
          code,
          stopped: !!t.stopped,
          tail: tail()
        }
        past.set(k, { info, buffer: t.buffer })
        if (past.size > 20) past.delete(past.keys().next().value!)
        hooks.ended(info)
        events('ended', info)
      }
      events('exit', k)
    })
    return t
  }
  /** Tells a program its size once more, now that it listens. Only a change is told at all. */
  function again(t: Terminal) {
    t.resized = false
    const { cols, rows } = t.pty
    if (rows < 2) return
    fit(t, cols, rows - 1)
    setTimeout(() => {
      // Somebody may have changed it meanwhile, or ended it.
      if (terms.get(key(t)) === t && t.pty.rows === rows - 1 && t.pty.cols === cols) fit(t, cols, rows)
    }, 50)
  }
  function fit(t: Terminal, cols: number, rows: number) {
    try {
      t.pty.resize(cols, rows)
    } catch (e) {
      // On Windows the program is over a moment before its end is reported.
      if (process.platform !== 'win32') throw e
    }
  }
  function resize(p: Payload<'resize'>) {
    const t = terms.get(key(p))
    if (!t || (t.pty.cols === p.cols && t.pty.rows === p.rows)) return
    size = { cols: p.cols, rows: p.rows }
    t.resized ??= !!t.agent
    fit(t, p.cols, p.rows)
  }
  /** Runs a registered command. A second time only once the first one is over. */
  function begin(sid: number, task: CommandKind) {
    const p = { sid, pane: paneOf(task) }
    if (terms.has(key(p))) return
    const words = hooks.line(sid, task)
    if (!words) throw Error('No command')
    start(p, commandShell(words), task, words)
    events('began', key(p))
  }
  /** Opens the screen of the agent a conversation goes on in. */
  function own(sid: number, agent: string, { launch, ...rest }: OwnProgram) {
    start({ sid, pane: ownPane, agent }, launch, undefined, '', rest)
    events('began', key({ sid, pane: ownPane }))
  }
  /** Lets it end the way a person would, so that it can still say which conversation it had. */
  function finish(sid: number) {
    const term = terms.get(key({ sid, pane: ownPane }))
    if (!term) return false
    const after = (ms: number, act: () => void) =>
      setTimeout(() => terms.get(key({ sid, pane: ownPane })) === term && act(), ms)
    // The first one stops the work or empties the input, the second one leaves.
    term.stopped = true
    term.pty.write('\x03')
    after(250, () => term.pty.write('\x04'))
    after(600, () => term.pty.write('\x04'))
    after(2500, () => stopTerminal(term.pty))
    return true
  }
  /**
   * Waits for the programs that were told to end. Their ends are reported from other threads, and one that comes
   * after this worker is gone would take the whole app down with it, before its window has saved everything.
   */
  async function gone() {
    const until = async (end: number) => {
      while (terms.size && Date.now() < end) await new Promise((next) => setTimeout(next, 20))
    }
    await until(Date.now() + 1000)
    for (const t of terms.values())
      if (process.platform === 'win32') {
        try {
          stopTerminal(t.pty)
        } catch {
          continue
        }
      } else t.pty.kill('SIGKILL')
    await until(Date.now() + 1000)
  }
  return {
    of,
    close,
    gone,
    begin,
    own,
    finish,
    working: (sid: number) => !!terms.get(key({ sid, pane: ownPane }))?.working,
    actions: {
      ...book.actions,
      ports: [
        inputs.ports,
        (p: Payload<'ports'>) =>
          developmentPorts(
            [...terms].filter(([k]) => k.startsWith(p.sid + ':')).map(([, term]) => term.buffer)
          )
      ] as const,
      terminals: [
        inputs.terminals,
        () =>
          [...terms]
            // The screen of the conversation itself is no terminal beside it.
            .filter(([, term]) => term.pane !== ownPane)
            .map(([k, term]) => {
              const [sid, pane] = k.split(':').map(Number)
              return { sid, pane, agent: term.agent, task: term.task, working: term.working }
            })
      ] as const,
      runCommand: [
        inputs.runCommand,
        async (p: Payload<'runCommand'>) => {
          await hooks.ready(p.sid)
          begin(p.sid, p.task)
          return true as const
        }
      ] as const,
      shells: [inputs.shells, () => Object.keys(terminalShells())] as const,
      terminal: [inputs.terminal, open] as const,
      input: [inputs.input, (p: Payload<'input'>) => terms.get(key(p))?.pty.write(p.value)] as const,
      resize: [inputs.resize, resize] as const,
      kill: [
        inputs.kill,
        (p: Payload<'kill'>) => {
          const term = terms.get(key(p))
          if (term) halt(term)
        }
      ] as const
    }
  }
}
