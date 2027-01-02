import { unsent } from '../sessions/approved'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createHash } from 'node:crypto'
import type { Workspace } from '../context'
import { inputs, type Payload } from '../../shared/ipc'
import { inspectFolder, trustFolder, trustedRoot } from '../storage/trust'
import { accessChoices, editKey } from '../../shared/catalog'
import {
  branchFolder,
  treeMark,
  type Checkout,
  type Checkouts,
  type Removal,
  type Unopened
} from '../../shared/worktree'
import { parseStatus, run } from './git'
import { parseBranch } from './status'
import { dropSessionTurns } from './turns'
import { originKey } from '../../shared/hub'
import { readItem, readList, remoteOf } from './hub'
import { commandsOf, copyLocal, preparationKey } from '../work/commands'

const git = (cwd: string, ...args: string[]) => run(cwd, 'git', ['--no-pager', ...args])
const line = async (cwd: string, ...args: string[]) => (await git(cwd, ...args)).replace(/\r?\n$/, '')

export function parseWorktrees(output: string) {
  return output
    .split('\0\0')
    .filter(Boolean)
    .map((group) => {
      const lines = group.split('\0').filter(Boolean)
      const head = lines.find((l) => l.startsWith('HEAD '))?.slice(5, 13) || ''
      return {
        path: path.normalize(lines[0].slice(9)),
        branch: lines.find((l) => l.startsWith('branch '))?.slice(18) || head,
        detached: lines.includes('detached'),
        bare: lines.includes('bare'),
        locked: lines.some((l) => l.startsWith('locked')),
        missing: lines.some((l) => l.startsWith('prunable'))
      }
    })
}
const markers = [
  ['MERGE_HEAD', 'merge'],
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['CHERRY_PICK_HEAD', 'cherryPick'],
  ['REVERT_HEAD', 'revert'],
  ['BISECT_LOG', 'bisect']
] as const
const real = (dir: string) => {
  try {
    return fs.realpathSync.native(dir)
  } catch {
    return path.normalize(dir)
  }
}
const contains = (parent: string, child: string) => {
  const rest = path.relative(parent, child)
  return rest === '' || (!rest.startsWith('..' + path.sep) && rest !== '..' && !path.isAbsolute(rest))
}
async function pool<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>) {
  const out: R[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await work(items[i])
      }
    })
  )
  return out
}

export function worktrees({
  s,
  r,
  terminals,
  providers,
  prepare
}: Pick<Workspace, 's' | 'r'> & {
  providers: () => string[]
  /** Gets the folder ready. The request waits for it. */
  prepare: (sid: number, request: () => void) => Promise<void>
  terminals: {
    of: (sessions: number[]) => number
    close: (sessions: number[]) => void
  }
}) {
  const base = (project: number, root: string): Checkout => ({
    project,
    root,
    state: 'plain',
    repo: root,
    name: path.basename(root) || root,
    main: true,
    branch: '',
    changes: 0,
    conflicts: 0,
    ahead: 0,
    behind: 0,
    upstream: ''
  })
  async function describe(p: { id: number; root: string }): Promise<Checkout> {
    const item = base(p.id, p.root)
    if (!fs.existsSync(p.root)) return { ...item, state: 'missing' }
    // Git may run configured helpers, so an untrusted folder is only listed by name.
    if (!inspectFolder(s, p.root).accepted) return { ...item, state: 'untrusted' }
    try {
      const [common, dir] = (
        await line(p.root, 'rev-parse', '--path-format=absolute', '--git-common-dir', '--git-dir')
      ).split(/\r?\n/)
      const info = parseBranch(
        await git(p.root, 'status', '--porcelain=v2', '--branch', '-z', '--untracked-files=normal')
      )
      const repo = real(common)
      return {
        ...item,
        state: 'ready',
        repo,
        name: path.basename(repo) === '.git' ? path.basename(path.dirname(repo)) : path.basename(repo),
        main: real(dir) === repo,
        branch: info.branch,
        changes: info.changes,
        conflicts: info.conflicts,
        ahead: info.ahead,
        behind: info.behind,
        upstream: info.upstream,
        operation: markers.find(([name]) => fs.existsSync(path.join(dir, name)))?.[1]
      }
    } catch {
      return item
    }
  }
  function remembered(): Checkouts | undefined {
    try {
      const value = s.read('checkouts') as Checkouts | undefined
      return Array.isArray(value?.list) && Array.isArray(value.unopened) ? value : undefined
    } catch {
      // This is only a cache. The next scan replaces it.
      return undefined
    }
  }
  // Keep the previous grouping so the sidebar does not regroup while Git is still answering.
  let latest = remembered()
  let flight: Promise<Checkouts> | undefined
  const markKey = (project: number) => 'mark:' + project
  const marked = (x: Checkout): Checkout => {
    const mark = s.load(markKey(x.project), treeMark.nullish())
    return mark ? { ...x, mark } : x
  }
  const listed = () => {
    const ids = new Map(
      s.all<{ id: number; root: string }>('select id,root from projects').map((p) => [p.id, p.root])
    )
    return {
      list: (latest?.list || []).filter((x) => ids.get(x.project) === x.root).map(marked),
      unopened: latest?.unopened || []
    }
  }
  async function scan(): Promise<Checkouts> {
    const projects = s.all<{ id: number; root: string }>('select id,root from projects')
    const list = await pool(projects, 4, describe)
    const repos = new Map(list.filter((x) => x.state === 'ready').map((x) => [x.repo, x.root]))
    const known = new Set(projects.map((p) => real(p.root)))
    const unopened: Unopened[] = (
      await pool([...repos], 4, async ([repo, root]) =>
        parseWorktrees(await git(root, 'worktree', 'list', '--porcelain', '-z').catch(() => ''))
          .filter((x) => !x.bare && !x.missing && !known.has(real(x.path)))
          .map((x) => ({ repo, path: x.path, branch: x.branch }))
      )
    ).flat()
    latest = { list, unopened }
    if (JSON.stringify(remembered() ?? null) !== JSON.stringify(latest)) s.set('checkouts', latest)
    return { list: list.map(marked), unopened }
  }
  const refresh = () => (flight ??= scan().finally(() => (flight = undefined)))

  const rootOf = (project: number) => {
    const row = s.get<{ root: string } | undefined>('select root from projects where id=?', project)
    if (!row) throw Error('Project')
    return trustedRoot(s, row.root)
  }
  async function repository(project: number) {
    const root = rootOf(project)
    const common = real(await line(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'))
    const all = parseWorktrees(await git(root, 'worktree', 'list', '--porcelain', '-z'))
    return { root, common, all, main: all[0].path }
  }
  async function branches(p: Payload<'treeOptions'>) {
    const { root, main, all, common } = await repository(p.project)
    const rows = (
      await git(
        root,
        'for-each-ref',
        '--sort=-committerdate',
        '--count=400',
        '--format=%(refname)',
        'refs/heads',
        'refs/remotes'
      )
    )
      .split('\n')
      .filter(Boolean)
      .filter((ref) => !ref.endsWith('/HEAD'))
      .map((ref) => ref.replace(/^refs\/(heads|remotes)\//, ''))
    const current = await line(root, 'branch', '--show-current')
    const remote = await line(root, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD').catch(
      () => ''
    )
    const preferred = [remote, 'main', 'master', current].find((x) => x && rows.includes(x)) || rows[0] || ''
    return {
      branches: rows,
      current,
      base: preferred,
      folder: path.join(path.dirname(main), path.basename(main) + '.worktrees'),
      used: all.map((x) => x.branch),
      commands: commandsOf(s, common)
    }
  }
  /** The latest commits, to point at one of them. */
  async function commits(p: Payload<'commits'>) {
    const { root } = await repository(p.project)
    const rows = await git(root, 'log', '-40', '--format=%h%x09%ct%x09%s')
    return rows
      .split('\n')
      .filter(Boolean)
      .map((row) => {
        const [sha, at, ...title] = row.split('\t')
        return { sha, at: Number(at) * 1000, title: title.join(' ').slice(0, 200) }
      })
  }
  async function start(p: Payload<'startTree'>) {
    for (const agent of p.agents) if (!providers().includes(agent.provider)) throw Error('provider')
    const { root, main, all, common } = await repository(p.project)
    const kept = commandsOf(s, common)
    const parent = path.join(path.dirname(main), path.basename(main) + '.worktrees')
    const names = p.agents.map((agent, i) => {
      if (p.agents.length === 1) return p.branch
      const suffix = branchFolder(agent.provider).toLowerCase()
      const twins = p.agents.slice(0, i).filter((x) => x.provider === agent.provider).length
      return p.branch + '-' + suffix + (twins ? '-' + (twins + 1) : '')
    })
    for (const name of names) {
      await git(root, 'check-ref-format', '--branch', name)
      if (await line(root, 'branch', '--list', name)) throw Error('Branch exists: ' + name)
      if (fs.existsSync(path.join(parent, branchFolder(name))))
        throw Error('Folder exists: ' + branchFolder(name))
      if (all.some((x) => x.path === path.join(parent, branchFolder(name)))) throw Error('Worktree')
    }
    await git(root, 'rev-parse', '--verify', '--quiet', '--end-of-options', p.base + '^{commit}')
    fs.mkdirSync(parent, { recursive: true })
    const made: { folder: string; branch: string }[] = []
    try {
      for (const branch of names) {
        const folder = path.join(real(parent), branchFolder(branch))
        await run(root, 'git', ['worktree', 'add', '--no-track', '-b', branch, '--', folder, p.base], {
          timeout: 180000
        })
        made.push({ folder: real(folder), branch })
      }
    } catch (error) {
      // Only undo what this request created. Nothing has run in these folders yet.
      for (const x of made) {
        await git(root, 'worktree', 'remove', '--force', '--', x.folder).catch(() => '')
        await git(root, 'branch', '-D', '--', x.branch).catch(() => '')
      }
      throw error
    }
    const sessions = made.map(({ folder }, i) => {
      copyLocal([main, root], folder, kept.copy)
      const agent = p.agents[i]
      const identity = inspectFolder(s, folder)
      trustFolder(s, folder, identity.id)
      s.set('parent:' + folder, root)
      const sid = Number(s.project(folder))
      s.run(
        'update threads set provider=?,model=?,effort=?,title=? where id=?',
        agent.provider,
        agent.model,
        agent.effort,
        // While the folder is prepared, the list already says what will be worked on.
        p.issue
          ? `#${p.issue.number} ${p.issue.title}`.slice(0, 160)
          : p.prompt
            ? p.prompt.trim().replace(/\s+/g, ' ').slice(0, 64)
            : p.branch,
        sid
      )
      if (accessChoices(agent.provider).length) s.set(editKey(sid, agent.provider), p.access)
      if (p.issue) s.set(originKey(sid), { kind: 'issue', ...p.issue })
      return sid
    })
    s.set('active', sessions[0])
    for (const sid of sessions) {
      const request = () => {
        if (p.prompt) r.enqueue(sid, p.prompt)
      }
      if (p.prepare && kept.setup) await prepare(sid, request)
      else request()
    }
    await refresh()
    return sessions
  }
  /**
   * Puts the changes of a pull request into a worktree of its own. Someone else wrote them, so the
   * person is asked to trust the folder, nothing is run there, and an agent may only read at first.
   */
  async function openPull(p: Payload<'openPull'>) {
    const { root, main, all, common } = await repository(p.project)
    const pull = await readItem(root, 'pull', p.number)
    // The page may have been open for a while. What is taken is what the person looked at.
    if (!pull.sha || pull.sha !== p.sha) throw Error('Pull request changed')
    const own = 'pr-' + p.number
    const open = all.find(
      (x) => !x.missing && !x.bare && x.branch && [own, ...(pull.fork ? [] : [pull.head])].includes(x.branch)
    )
    if (open) {
      const folder = real(open.path)
      if (folder !== real(main)) s.set('parent:' + folder, root)
      return { sid: Number(s.project(folder)), already: true }
    }
    const remote = await remoteOf(root, pull.url)
    const taken = async (name: string) => !!(await line(root, 'branch', '--list', name))
    const direct = !pull.fork && !(await taken(pull.head))
    let branch = direct ? pull.head : own
    for (let i = 2; !direct && (await taken(branch)); i++) branch = own + '-' + i
    await git(root, 'check-ref-format', '--branch', branch)
    const parent = path.join(path.dirname(main), path.basename(main) + '.worktrees')
    const wanted = path.join(parent, branchFolder(branch))
    if (fs.existsSync(wanted)) throw Error('Folder exists: ' + branchFolder(branch))
    // A reference of its own, because another fetch may overwrite FETCH_HEAD in between.
    const kept = 'refs/shikaki/pull/' + p.number
    try {
      await run(
        root,
        'git',
        [
          '--no-pager',
          'fetch',
          '--no-tags',
          '--no-recurse-submodules',
          '--no-write-fetch-head',
          remote,
          `+refs/pull/${p.number}/head:${kept}`,
          ...(direct ? [`+refs/heads/${branch}:refs/remotes/${remote}/${branch}`] : [])
        ],
        { timeout: 180000 }
      )
      if ((await line(root, 'rev-parse', kept)) !== p.sha) throw Error('Pull request changed')
      fs.mkdirSync(parent, { recursive: true })
      // Hooks often install dependencies, which would run scripts that nobody here has read yet.
      const quiet = ['-c', 'core.hooksPath=' + path.join(common, 'shikaki-no-hooks')]
      await run(root, 'git', [...quiet, 'worktree', 'add', '--no-track', '-b', branch, '--', wanted, p.sha], {
        timeout: 180000
      })
    } finally {
      await git(root, 'update-ref', '-d', kept).catch(() => '')
    }
    // Lets Git push where it came from, and lets gh find the pull request of a fork.
    await git(root, 'config', `branch.${branch}.remote`, remote)
    await git(
      root,
      'config',
      `branch.${branch}.merge`,
      direct ? 'refs/heads/' + branch : `refs/pull/${p.number}/head`
    )
    const from = s.get<{ provider: string } | undefined>(
      'select provider from threads where id=?',
      s.read('active', 0)
    )
    const folder = real(wanted)
    s.set('parent:' + folder, root)
    const sid = Number(s.project(folder))
    s.run(
      'update threads set provider=?,title=? where id=?',
      from && providers().includes(from.provider) ? from.provider : s.thread(sid).provider,
      `#${pull.number} ${pull.title}`.slice(0, 160),
      sid
    )
    for (const provider of providers())
      if (accessChoices(provider).length) s.set(editKey(sid, provider), 'read')
    const { number, title, url, author } = pull
    s.set(originKey(sid), { kind: 'pull', number, title, url, author })
    if (p.draft) s.set('draft:' + sid, p.draft)
    await refresh()
    return { sid, already: false }
  }
  async function open(p: Payload<'openTree'>) {
    const { all, root } = await repository(p.project)
    const target = all.find((x) => x.path === p.path)
    if (!target || target.bare) throw Error('Worktree')
    const folder = real(target.path)
    if (folder !== root) s.set('parent:' + folder, root)
    const sid = Number(s.project(folder))
    await refresh()
    return sid
  }
  let permit: { path: string; token: string; seal: string; at: number } | undefined
  async function inspect(project: number): Promise<Removal & { seal: string; main: string }> {
    const { root, all, main } = await repository(project)
    const target = all.find((x) => real(x.path) === real(root))
    if (!target) throw Error('Worktree')
    const sessions = s
      .all<{ id: number }>(
        'select t.id from threads t join projects p on p.id=t.project where p.id=?',
        project
      )
      .map((x) => x.id)
    const status = await git(root, 'status', '--porcelain=v1', '--ignored=traditional', '-z', '-unormal')
    const rows = parseStatus(status)
    const changes = [...new Set(rows.filter((x) => x.code !== '!').map((x) => x.file))]
    const head = await line(root, 'rev-parse', 'HEAD')
    // Without a remote every commit would look unpushed.
    const remotes = await line(root, 'remote')
    const unpushed = remotes
      ? Number(await line(root, 'rev-list', '--count', 'HEAD', '--not', '--remotes'))
      : 0
    const has = (sql: string) => sessions.some((id) => s.get(sql, id))
    const stops: Removal['stops'] = []
    if (target === all[0]) stops.push('main')
    if (sessions.some(r.busy)) stops.push('running')
    // A bot lives there. It has to move first.
    if (s.get('select 1 from bots where project=?', project)) stops.push('bot')
    if (has(`select 1 from tasks where sid=? and ${unsent}`)) stops.push('queued')
    if (has('select 1 from jobs where sid=? and paused=0')) stops.push('scheduled')
    if (target.locked) stops.push('locked')
    if (all.some((x) => x !== target && contains(real(target.path), real(x.path)))) stops.push('nested')
    return {
      token: '',
      path: target.path,
      branch: target.branch,
      changes: changes.slice(0, 200),
      ignored: rows.filter((x) => x.code === '!' && !x.staged).length,
      unpushed,
      sessions,
      drafts: sessions.filter((id) => s.read('draft:' + id, '').trim()).length,
      terminals: terminals.of(sessions),
      stops,
      main,
      seal: createHash('sha256')
        .update(JSON.stringify([target.path, head, rows.filter((x) => x.code !== '!')]))
        .digest('hex')
    }
  }
  return {
    checkouts: [inputs.checkouts, (p: Payload<'checkouts'>) => (p.cached ? listed() : refresh())] as const,
    markTree: [
      inputs.markTree,
      ({ project, mark }: Payload<'markTree'>) => {
        if (!s.get('select 1 from projects where id=?', project)) throw Error('Project')
        s.set(markKey(project), mark.state || mark.note ? mark : null)
        return listed()
      }
    ] as const,
    treeOptions: [inputs.treeOptions, branches] as const,
    hub: [inputs.hub, (p: Payload<'hub'>) => readList(rootOf(p.project), p.list)] as const,
    hubItem: [
      inputs.hubItem,
      (p: Payload<'hubItem'>) => readItem(rootOf(p.project), p.kind, p.number)
    ] as const,
    openPull: [inputs.openPull, openPull] as const,
    commits: [inputs.commits, commits] as const,
    startTree: [inputs.startTree, start] as const,
    openTree: [inputs.openTree, open] as const,
    treeReview: [
      inputs.treeReview,
      async (p: Payload<'treeReview'>) => {
        const { seal, main, ...result } = await inspect(p.project)
        permit = { path: result.path, token: crypto.randomUUID(), seal, at: Date.now() }
        return { ...result, token: permit.token }
      }
    ] as const,
    treeRemove: [
      inputs.treeRemove,
      async (p: Payload<'treeRemove'>) => {
        const allowed = permit
        permit = undefined
        if (!allowed || allowed.token !== p.token || Date.now() - allowed.at > 120000) throw Error('Worktree')
        const result = await inspect(p.project)
        if (result.path !== allowed.path || result.seal !== allowed.seal) throw Error('File changed')
        if (result.stops.length) throw Error('Worktree busy')
        if ((result.changes.length || result.drafts || result.terminals) && !p.discard)
          throw Error('Worktree busy')
        terminals.close(result.sessions)
        await Promise.all(result.sessions.map(r.leave))
        // Git refuses ignored files as well unless forced, and those were shown in the review.
        await run(
          result.main,
          'git',
          ['worktree', 'remove', ...(p.discard || result.ignored ? ['--force'] : []), '--', result.path],
          { timeout: 180000 }
        ).catch(async (error) => {
          // Windows keeps a folder that a program has open, be it for a moment. By then Git has forgotten the
          // worktree and deleted what it could, so only the rest is left to do.
          if (process.platform !== 'win32') throw error
          const known = await git(result.main, 'worktree', 'list', '--porcelain')
          if (known.split('\n').some((x) => path.relative(x.replace(/^worktree /, ''), result.path) === ''))
            throw error
          await fs.promises.rm(result.path, { recursive: true, force: true, maxRetries: 12 })
        })
        await dropSessionTurns(s, result.sessions)
        s.transaction(() => {
          for (const sid of result.sessions) {
            s.run('update threads set archived=1 where id=?', sid)
            s.set(preparationKey(sid), null)
            s.set(originKey(sid), null)
          }
          s.set('parent:' + result.path, null)
          if (result.sessions.includes(s.read('active', 0)))
            s.set(
              'active',
              s.get<{ id: number } | undefined>(
                'select id from threads where archived=0 and bot is null and origin is null order by updated desc limit 1'
              )?.id ?? null
            )
        })
        await refresh()
        return true
      }
    ] as const
  }
}
