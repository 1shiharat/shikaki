import { spawn, type ChildProcess } from 'node:child_process'
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import * as path from 'node:path'
import { inputs, type Payload } from '../../shared/ipc'
import { cloneName, newName, type CloneState, type Gathered } from '../../shared/gather'
import type { Workspace } from '../context'
import { run } from '../git/git'
import { inspectFolder, trustFolder } from '../storage/trust'
import { gitProgram } from '../system/launch'

const depth = 4
const most = { folders: 6000, repositories: 300 }
/** Folders that hold what was made or downloaded, never a project of the person. */
const passed = new Set(['node_modules', 'bower_components', 'vendor', 'dist', 'build', 'target', 'Library'])

/** Looks for repositories inside a folder, and stops where one begins. Nothing in them is run. */
export async function repositoriesIn(parent: string) {
  const found: string[] = []
  let looked = 0
  let level = [parent]
  for (let at = 0; at <= depth && level.length; at++) {
    const next: string[] = []
    for (const dir of level) {
      if (looked++ >= most.folders || found.length >= most.repositories) return { found, more: true }
      const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])
      if (at > 0 && entries.some((x) => x.name === '.git')) {
        found.push(dir)
        continue
      }
      for (const x of entries)
        if (x.isDirectory() && !x.name.startsWith('.') && !passed.has(x.name))
          next.push(path.join(dir, x.name))
    }
    level = next.sort((a, b) => a.localeCompare(b))
  }
  return { found, more: false }
}
/** New folders for the list: chosen, dropped, found inside another one, made, or copied from a server. */
export function gather({ s, win, dialog, events }: Pick<Workspace, 's' | 'win' | 'dialog' | 'events'>) {
  let copying: { child: ChildProcess; stopped: boolean } | undefined
  /** What the last look inside a folder found. Only that can be added by its number. */
  let seen: string[] = []
  const known = () => new Set(s.all<{ root: string }>('select root from projects').map((x) => x.root))
  function parent() {
    const kept = s.read('newProjects', '')
    if (kept && fs.existsSync(kept)) return kept
    const usual = ['develop', 'Developer', 'dev', 'projects', 'Projects', 'src', 'code']
    return usual.map((x) => path.join(homedir(), x)).find((x) => fs.existsSync(x)) ?? homedir()
  }
  async function pick(title?: string) {
    const answer = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      ...(title && { defaultPath: title })
    })
    return answer.canceled ? undefined : fs.realpathSync(answer.filePaths[0])
  }
  function free(name: string) {
    const folder = path.join(parent(), name)
    if (fs.existsSync(folder) && fs.readdirSync(folder).length) throw Error('Folder exists')
    return folder
  }
  const tell = (state: CloneState) => events('cloning', state)
  function clone(url: string, name: string) {
    if (copying) throw Error('Already copying')
    const folder = free(name)
    const fresh = !fs.existsSync(folder)
    return new Promise<number | bigint | undefined>((resolve, reject) => {
      const child = spawn(
        gitProgram('git'),
        ['--no-pager', 'clone', '--progress', '--no-local', '--', url, folder],
        {
          cwd: parent(),
          windowsHide: true,
          env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: '0',
            GIT_ASKPASS: '',
            // Other ways to reach a repository can run programs.
            GIT_ALLOW_PROTOCOL: 'https:ssh' + (process.env.SHIKAKI_TEST_CLONE ? ':file' : ''),
            GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -oBatchMode=yes'
          }
        }
      )
      const mine = (copying = { child, stopped: false })
      let said = ''
      child.stderr.on('data', (part) => {
        said = (said + String(part)).slice(-4000)
        const last = /(Receiving objects|Resolving deltas|Updating files):\s+(\d+)%/g
        const steps = [...said.matchAll(last)].at(-1)
        if (steps)
          tell({ url, step: steps[1] === 'Receiving objects' ? 'get' : 'set', part: Number(steps[2]) })
      })
      const over = (error?: Error) => {
        if (copying !== mine) return
        copying = undefined
        tell(null)
        if (!error) return resolve(s.project(fs.realpathSync(folder)))
        // Git takes away what it began, unless it was ended before it could.
        if (fresh) fs.rmSync(folder, { recursive: true, force: true })
        if (mine.stopped) resolve(undefined)
        else reject(error)
      }
      child.on('error', (e) => over(e))
      child.on('close', (code) =>
        over(
          code === 0 && !mine.stopped
            ? undefined
            : Error(
                said
                  .split(/[\r\n]+/)
                  .filter((x) => /^(fatal|error|remote|ERROR)/.test(x))
                  .join('\n')
                  .slice(-600) || 'Clone failed'
              )
        )
      )
      tell({ url, step: 'get', part: 0 })
    })
  }
  const stop = () => {
    if (!copying) return
    copying.stopped = true
    copying.child.kill()
  }
  win.on('closed', stop)
  function add(roots: string[]) {
    const active = s.read('active', 0)
    let last = active
    for (const root of roots) last = Number(s.project(fs.realpathSync(root)))
    // One folder is opened. Several are only put into the list.
    if (roots.length > 1 && active) s.set('active', active)
    return last
  }
  return {
    gather: [
      inputs.gather,
      async ({ command: c }: Payload<'gather'>): Promise<Gathered> => {
        switch (c.do) {
          case 'where':
            return { parent: parent() }
          case 'choose': {
            const chosen = await pick(parent())
            if (chosen) s.set('newProjects', chosen)
            return { parent: parent() }
          }
          case 'clone': {
            const sid = await clone(c.url, newName.parse(c.name || cloneName(c.url)))
            return sid === undefined ? {} : { sid: Number(sid) }
          }
          case 'stop':
            stop()
            return {}
          case 'make': {
            const folder = free(c.name)
            fs.mkdirSync(folder, { recursive: true })
            if (c.git) await run(folder, 'git', ['init', '--quiet'])
            // Nobody else has put anything into it, so there is nothing to look through first, unless it
            // stands inside another repository.
            const root = fs.realpathSync(folder)
            const found = inspectFolder(s, root)
            if (found.repositories?.length === 0) trustFolder(s, root, found.id)
            return { sid: Number(s.project(root)) }
          }
          case 'look': {
            const inside = await pick(parent())
            if (!inside) return {}
            const { found, more } = await repositoriesIn(inside)
            const here = known()
            seen = found
            return {
              inside,
              more,
              found: found.map((x) => ({
                name: path.basename(x),
                place: path.relative(inside, x),
                known: here.has(fs.realpathSync(x))
              }))
            }
          }
          case 'add':
            return { sid: add(c.picked.flatMap((i) => seen[i] ?? [])) }
          case 'dropped': {
            const folders = c.paths.filter(
              (x) => path.isAbsolute(x) && fs.statSync(x, { throwIfNoEntry: false })?.isDirectory()
            )
            if (!folders.length) throw Error('Folder')
            return { sid: add(folders) }
          }
        }
      }
    ] as const
  }
}
