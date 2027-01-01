import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Workspace } from '../context'
import { inputs, type Payload } from '../../shared/ipc'
import {
  commandKinds,
  looksLocal,
  preparation,
  savedCommands,
  suggestCommands,
  type CommandKind,
  type Commands,
  type Preparation
} from '../../core/work/commands'
import { run } from '../git/git'
import { trustedRoot } from '../storage/trust'
import type { Ended } from '../files/terminals'

const real = (dir: string) => fs.realpathSync.native(dir)
/** Every worktree of a repository shares one set of commands. A plain folder has its own. */
export async function repositoryOf(root: string) {
  try {
    const dirs = await run(root, 'git', [
      '--no-pager',
      'rev-parse',
      '--path-format=absolute',
      '--git-common-dir'
    ])
    return real(dirs.replace(/\r?\n$/, ''))
  } catch {
    return real(root)
  }
}
const commandsKey = (repo: string) => 'commands:' + repo
export const preparationKey = (sid: number) => 'preparing:' + sid
export const commandsOf = (s: Workspace['s'], repo: string): Commands =>
  s.load(commandsKey(repo), savedCommands)

/** Copies chosen files Git does not know. Nothing is replaced, and nothing leaves the two folders. */
export function copyLocal(sources: string[], target: string, files: string[]) {
  const home = real(target)
  const copied: string[] = []
  for (const file of files) {
    const parts = file.split('/')
    for (const source of sources.map(real)) {
      const from = path.join(source, ...parts)
      try {
        // A link could point at any file of this computer.
        if (real(from) !== from) continue
        const stat = fs.statSync(from)
        if (!stat.isFile() || stat.size > 1e6) continue
        const folder = path.join(home, ...parts.slice(0, -1))
        // Only folders that already are in the worktree can be links, so look before making new ones.
        let there = folder
        while (!fs.existsSync(there)) there = path.dirname(there)
        if (real(there) !== there) break
        fs.mkdirSync(folder, { recursive: true })
        fs.copyFileSync(from, path.join(folder, parts.at(-1)!), fs.constants.COPYFILE_EXCL)
        copied.push(file)
        break
      } catch {
        continue
      }
    }
  }
  return copied
}
/** The commands of a repository, and the preparation of new worktrees with them. */
export function commandService({ s, r, events }: Pick<Workspace, 's' | 'r' | 'events'>) {
  const known = new Map<string, string>()
  const rootOf = (project: number) => {
    const row = s.get<{ root: string } | undefined>('select root from projects where id=?', project)
    if (!row) throw Error('Project')
    return trustedRoot(s, row.root)
  }
  async function repository(root: string) {
    const repo = known.get(root) ?? (await repositoryOf(root))
    // A plain folder may still become a repository.
    if (repo !== real(root)) known.set(root, repo)
    return repo
  }
  const stateOf = (sid: number) => s.load(preparationKey(sid), preparation) ?? undefined
  function mark(sid: number, value: Preparation | null) {
    s.set(preparationKey(sid), value)
    events('refresh', sid)
  }
  /** What was meant to follow keeps waiting. Whatever the person writes now is answered. */
  function halt(sid: number, value: Preparation) {
    r.hold(sid)
    mark(sid, value)
  }
  let begin: (sid: number, task: CommandKind) => void
  // Installing takes the disk and the network, so only two worktrees do it at once.
  const line: number[] = []
  const busy = new Set<number>()
  function next() {
    while (busy.size < 2 && line.length) {
      const sid = line.shift()!
      if (stateOf(sid)?.state !== 'waiting') continue
      busy.add(sid)
      mark(sid, { state: 'running' })
      try {
        begin(sid, 'setup')
      } catch {
        busy.delete(sid)
        halt(sid, { state: 'failed' })
      }
    }
  }
  // Whatever ran when the app closed is over. The requests are still there.
  for (const { key } of s.all<{ key: string }>("select k as key from settings where k like 'preparing:%'")) {
    const sid = Number(key.split(':')[1])
    if (!['waiting', 'running'].includes(stateOf(sid)?.state ?? '')) continue
    r.hold(sid)
    s.set(key, { state: 'stopped' })
  }
  async function local(root: string) {
    const listed = await run(root, 'git', [
      '--no-pager',
      'ls-files',
      '--others',
      '--ignored',
      '--exclude-standard',
      '--directory',
      '-z'
    ]).catch(() => '')
    return listed.split('\0').filter(looksLocal).slice(0, 20)
  }
  function scripts(root: string): Record<string, unknown> {
    try {
      const file = path.join(root, 'package.json')
      if (fs.statSync(file).size > 1e6) return {}
      const { scripts } = JSON.parse(fs.readFileSync(file, 'utf8')) as { scripts?: unknown }
      return scripts && typeof scripts === 'object' ? (scripts as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  return {
    connect(start: typeof begin) {
      begin = start
    },
    /** The words of one command. Whoever asks has read the commands before. */
    line: (sid: number, task: CommandKind) => {
      const root = trustedRoot(s, s.thread(sid).root)
      return commandsOf(s, known.get(root) ?? real(root))[task]
    },
    ready: (sid: number) => repository(trustedRoot(s, s.thread(sid).root)),
    /** Requests of the conversation wait from now on, beginning with this one. */
    async prepare(sid: number, request: () => void) {
      await repository(trustedRoot(s, s.thread(sid).root))
      mark(sid, { state: 'waiting' })
      request()
      line.push(sid)
      next()
    },
    ended({ sid, task, code, stopped }: Ended) {
      if (task !== 'setup') return
      busy.delete(sid)
      if (stateOf(sid)) {
        if (code === 0 && !stopped) {
          mark(sid, null)
          r.release(sid)
        } else halt(sid, { state: stopped ? 'stopped' : 'failed', code })
      }
      next()
    },
    actions: {
      commands: [
        inputs.commands,
        async (p: Payload<'commands'>) => {
          const root = rootOf(p.project)
          const repo = await repository(root)
          const names = fs.readdirSync(root).slice(0, 5000)
          return {
            name: path.basename(repo) === '.git' ? path.basename(path.dirname(repo)) : path.basename(repo),
            commands: commandsOf(s, repo),
            suggested: suggestCommands(names, scripts(root)),
            local: await local(root)
          }
        }
      ] as const,
      saveCommands: [
        inputs.saveCommands,
        async (p: Payload<'saveCommands'>) => {
          const repo = await repository(rootOf(p.project))
          const { setup, start, test, copy } = p.commands
          const empty = !commandKinds.some((x) => ({ setup, start, test })[x]) && !copy.length
          s.set(commandsKey(repo), empty ? null : p.commands)
          return true as const
        }
      ] as const,
      prepare: [
        inputs.prepare,
        async ({ sid, action }: Payload<'prepare'>) => {
          const root = trustedRoot(s, s.thread(sid).root)
          await repository(root)
          const state = stateOf(sid)?.state
          if (!state) return
          if (action === 'again') {
            if (state === 'waiting' || state === 'running') return
            line.push(sid)
            mark(sid, { state: 'waiting' })
          } else {
            // The command goes on. Only the requests no longer wait for it.
            mark(sid, null)
          }
          r.release(sid)
          next()
        }
      ] as const
    }
  }
}
