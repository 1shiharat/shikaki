import { trustedRoot } from '../storage/trust'
import { parseBranch } from './status'
import { gitProgram } from '../system/launch'
import { currentWork } from '../work/repository'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { inputs, type Payload } from '../../shared/ipc'
import type { Store } from '../context'
import * as path from 'node:path'
import * as fs from 'node:fs'
import type { Change } from '../../shared/review'
import { openConflicts } from '../../core/git/conflicts'

export function run(
  cwd: string,
  command: string,
  args: string[],
  {
    input,
    acceptDiff = false,
    timeout = 25000
  }: { input?: string; acceptDiff?: boolean; timeout?: number } = {}
) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      gitProgram(command),
      // Git for Windows refuses deep files unless it is told that they are fine.
      process.platform === 'win32' && command === 'git' ? ['-c', 'core.longpaths=true', ...args] : args,
      {
        cwd,
        windowsHide: true,
        timeout,
        maxBuffer: 20e6,
        encoding: 'utf8',
        env: {
          ...process.env,
          GIT_OPTIONAL_LOCKS: '0',
          GIT_LITERAL_PATHSPECS: '1',
          GH_PROMPT_DISABLED: '1',
          GIT_TERMINAL_PROMPT: '0'
        }
      },
      (e, out, err) => {
        if (e && !(acceptDiff && e.code === 1)) reject(Error(err.slice(0, 800) || e.message))
        else resolve(out)
      }
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}
export function parseStatus(output: string) {
  const entries = output.split('\0'),
    changes: Change[] = []
  for (let i = 0; i < entries.length; i++) {
    const row = entries[i]
    if (!row) continue
    const code = row.slice(0, 2),
      file = row.slice(3),
      original = /[RC]/.test(code) ? entries[++i] : undefined
    const conflict = ['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'].includes(code)
    if (!conflict && ![' ', '?'].includes(code[0]))
      changes.push({ file, original, code: code[0], staged: true })
    if (conflict || code[1] !== ' ') changes.push({ file, code: conflict ? 'U' : code[1], staged: false })
  }
  return changes
}
export function parseCounts(output: string) {
  const counts = new Map<string, { added: number; removed: number }>()
  const entries = output.split('\0')
  for (let i = 0; i < entries.length; i++) {
    const match = entries[i].match(/^(\d+|-)\t(\d+|-)\t([\s\S]*)$/)
    if (!match) continue
    // A rename puts the old and the new path in the next two fields.
    const file = match[3] || entries[(i += 2)]
    counts.set(file, { added: Number(match[1]) || 0, removed: Number(match[2]) || 0 })
  }
  return counts
}
export function selection(diff: string, reverse: boolean, line?: number, hunk?: number) {
  const lines = diff.split('\n'),
    start = lines.findIndex((l) => l.startsWith('@@ '))
  if (start < 0 || lines.some((l) => l.startsWith('diff --git ') && l !== lines[0]))
    throw Error('Select one text file')
  const header = lines.slice(0, start).filter((l) => !l.startsWith('index '))
  const index =
    hunk != null ? hunk - 1 : lines.findLastIndex((l, i) => i < (line || 0) && l.startsWith('@@ '))
  if (index < start || !lines[index].startsWith('@@ ')) throw Error('Hunk changed')
  const body = [lines[index]]
  let included = false,
    changed = false
  for (let i = index + 1; i < lines.length; i++) {
    const l = lines[i]
    if (l.startsWith('@@ ') || l === '') break
    if (l.startsWith('\\')) {
      if (included) body.push(l)
      continue
    }
    included = true
    if (l[0] === '+' || l[0] === '-') {
      if (!line || line === i + 1) {
        body.push(l)
        changed = true
      } else if (l[0] === (reverse ? '+' : '-')) body.push(' ' + l.slice(1))
      else included = false
    } else body.push(l)
  }
  if (!changed) throw Error('No changes')
  return [...header, ...body].join('\n') + '\n'
}
const version = (text: string) => createHash('sha256').update(text).digest('hex')
const network = { timeout: 180000 }
export function review(s: Store, trash?: (file: string) => Promise<unknown>) {
  const root = (p: { sid: number }) => trustedRoot(s, s.thread(p.sid).root)
  const git = async (p: { sid: number }, ...a: string[]) => run(root(p), 'git', ['--no-pager', ...a])
  const gh = (p: { sid: number }, ...args: string[]) => run(root(p), 'gh', ['pr', ...args])
  const flags = ['--no-ext-diff', '--no-textconv', '--no-color', '--unified=3']
  // Git names files from the top of the repository. The opened folder may lie deeper, and everything else
  // here names them from there, so a file of the same name further up must never be taken for it.
  const depth = async (p: { sid: number }) => (await git(p, 'rev-parse', '--show-prefix')).replace(/\n$/, '')
  const status = async (p: { sid: number }) => {
    const prefix = await depth(p)
    return parseStatus(await git(p, 'status', '--porcelain=v1', '-z', '-uall', '--', '.')).flatMap((x) => {
      if (!x.file.startsWith(prefix)) return []
      const original = x.original?.startsWith(prefix) ? x.original.slice(prefix.length) : undefined
      return [{ ...x, file: x.file.slice(prefix.length), original }]
    })
  }
  const reading = (p: { calm?: boolean; whole?: string }) => [
    ...(p.calm ? ['--ignore-all-space'] : []),
    ...(p.whole ? ['--unified=1000000'] : [])
  ]
  const only = (p: { whole?: string }) => (p.whole ? [p.whole] : [])
  async function patch(p: Payload<'patch'>) {
    if (
      !p.file ||
      path.isAbsolute(p.file) ||
      p.file.split(/[\\/]/).some((part) => part === '..' || part.toLowerCase() === '.git')
    )
      throw Error('Path')
    if (p.untracked) {
      const full = path.join(root(p), p.file)
      if (
        fs.realpathSync(full) !== path.join(fs.realpathSync(root(p)), p.file) ||
        fs.statSync(full).size > 2e6
      )
        throw Error('Path / 2 MB')
      return run(root(p), 'git', ['diff', ...flags, '--no-index', '--', '/dev/null', p.file], {
        acceptDiff: true
      })
    }
    return git(
      p,
      'diff',
      ...flags,
      ...reading({ calm: p.calm, whole: p.whole ? p.file : undefined }),
      ...(p.staged ? ['--cached'] : []),
      '--',
      p.file
    )
  }
  return {
    changes: [
      inputs.changes,
      async (p: Payload<'changes'>) => {
        const [files, branch, branches, history, info, stats, cached] = await Promise.all([
          status(p),
          git(p, 'branch', '--show-current'),
          git(p, 'branch', '--format=%(refname:short)'),
          git(p, 'log', '-80', '--format=%h%x09%s').catch(() => ''),
          git(p, 'status', '--porcelain=v2', '--branch', '-z', '-uno').then(parseBranch),
          git(p, 'diff', '--numstat', '--relative', '-z', ...flags).then(parseCounts),
          git(p, 'diff', '--cached', '--numstat', '--relative', '-z', ...flags).then(parseCounts)
        ])
        for (const file of files) Object.assign(file, (file.staged ? cached : stats).get(file.file))
        return {
          files,
          upstream: info.upstream,
          ahead: info.ahead,
          behind: info.behind,
          remote: !!(await git(p, 'remote')).trim(),
          branch: branch.trim(),
          branches: branches.trim().split('\n').filter(Boolean),
          history: history.trim().split('\n').filter(Boolean)
        }
      }
    ] as const,
    patch: [
      inputs.patch,
      async (p: Payload<'patch'>) => {
        const text = await patch(p)
        return { text, version: version(text) }
      }
    ] as const,
    stage: [
      inputs.stage,
      async (p: Payload<'stage'>) => {
        if (p.file !== undefined) {
          const change = (await status(p)).find((c) => c.file === p.file && c.staged === p.staged)
          if (!change) throw Error('File changed')
          // Staging says that a conflict is over, which it is not while its markers stand in the file.
          if (change.code === 'U') {
            const full = path.join(root(p), change.file)
            const text =
              fs.existsSync(full) && fs.statSync(full).size < 5e6 ? fs.readFileSync(full, 'utf8') : ''
            if (openConflicts(text)) throw Error('Conflict markers')
          }
          if (p.line || p.hunk) {
            if (change.code !== 'M') throw Error('Partial staging requires a modified file')
            const text = await patch({ sid: p.sid, file: p.file, staged: p.staged })
            if (p.version !== version(text)) throw Error('File changed')
            return run(
              root(p),
              'git',
              [
                'apply',
                '--cached',
                '--recount',
                '--whitespace=nowarn',
                ...(p.staged ? ['--reverse'] : []),
                '-'
              ],
              { input: selection(text, p.staged, p.line, p.hunk) }
            )
          }
          const files = [p.file, ...(change.original ? [change.original] : [])]
          return p.staged ? git(p, 'reset', '-q', '--', ...files) : git(p, 'add', '--', ...files)
        }
        if (p.line || p.hunk) throw Error('File required')
        return p.staged ? git(p, 'reset', '-q', '--', '.') : git(p, 'add', '-A', '--', '.')
      }
    ] as const,
    commit: [
      inputs.commit,
      async (p: Payload<'commit'>) => {
        const prefix = await depth(p)
        if (!p.staged)
          return git(p, 'commit', ...(prefix ? ['-m', p.message, '--', '.'] : ['-am', p.message]))
        // What is staged elsewhere in the repository is not on the screen, and would silently come along.
        const staged = prefix ? await git(p, 'diff', '--cached', '--name-only', '--no-renames', '-z') : ''
        if (staged.split('\0').some((file) => file && !file.startsWith(prefix))) throw Error('Staged outside')
        return git(p, 'commit', '-m', p.message)
      }
    ] as const,
    discard: [
      inputs.discard,
      async (p: Payload<'discard'>) => {
        const change = (await status(p)).find((c) => c.file === p.file && !c.staged)
        if (!change || change.code === 'U') throw Error('File changed')
        // A file that Git only knows by name has nothing to go back to. Restoring it would empty it.
        const announced = ['A', 'R', 'C'].includes(change.code)
        if (change.code === '?' || announced) {
          const full = fs.realpathSync(path.dirname(path.join(root(p), p.file)))
          if (path.relative(fs.realpathSync(root(p)), full).startsWith('..')) throw Error('Path')
          if (!trash) throw Error('Trash')
          if (announced) {
            const text = await patch({ sid: p.sid, file: p.file, staged: false })
            if (p.version !== version(text)) throw Error('File changed')
          }
          await trash(path.join(full, path.basename(p.file)))
          if (announced) await git(p, 'reset', '-q', '--', p.file)
          return ''
        }
        const text = await patch({ sid: p.sid, file: p.file, staged: false })
        if (p.version !== version(text)) throw Error('File changed')
        return git(p, 'restore', '--worktree', '--', p.file)
      }
    ] as const,
    sync: [
      inputs.sync,
      async (p: Payload<'sync'>) => {
        const cwd = root(p)
        const remotes = (await git(p, 'remote')).split('\n').filter(Boolean)
        const remote = remotes.includes('origin') ? 'origin' : remotes[0]
        if (!remote) throw Error('No remote')
        const upstream = await git(p, 'rev-parse', '--abbrev-ref', '@{upstream}').catch(() => '')
        if (p.action === 'fetch') return run(cwd, 'git', ['fetch', '--prune', remote], network)
        // A merge or a forced update always needs the person to decide, so only fast-forward here.
        if (p.action === 'pull') return run(cwd, 'git', ['pull', '--ff-only'], network)
        const branch = (await git(p, 'branch', '--show-current')).trim()
        if (!branch) throw Error('Branch')
        return run(
          cwd,
          'git',
          upstream ? ['push'] : ['push', '--set-upstream', remote, 'HEAD:refs/heads/' + branch],
          network
        )
      }
    ] as const,
    pr: [
      inputs.pr,
      async (p: Payload<'pr'>) =>
        JSON.parse(
          await gh(
            p,
            'view',
            ...(p.number ? [String(p.number)] : []),
            '--json',
            'number,title,url,state,headRefOid,isDraft,body,author,baseRefName,headRefName,additions,deletions,changedFiles,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup'
          )
        )
    ] as const,
    changePR: [
      inputs.changePR,
      async (p: Payload<'changePR'>) => {
        const number = String(p.number)
        if (p.action === 'rerun') {
          const detail = JSON.parse(await gh(p, 'view', number, '--json', 'statusCheckRollup')) as {
            statusCheckRollup?: { conclusion?: string; detailsUrl?: string }[]
          }
          const failed = new Set(
            (detail.statusCheckRollup || [])
              .filter((x) => /FAILURE|TIMED_OUT|CANCELLED|STARTUP_FAILURE/.test(x.conclusion || ''))
              .map((x) => x.detailsUrl?.match(/\/actions\/runs\/(\d+)/)?.[1])
              .filter((x): x is string => !!x)
          )
          if (!failed.size) throw Error('No failed checks to run again')
          for (const id of failed) await run(root(p), 'gh', ['run', 'rerun', id, '--failed'], network)
          return ''
        }
        if (p.action === 'merge') {
          const { headRefOid } = JSON.parse(await gh(p, 'view', number, '--json', 'headRefOid'))
          if (typeof headRefOid !== 'string' || !headRefOid) throw Error('Pull request')
          // Refuse to merge commits that arrived after the person looked at the page.
          return run(
            root(p),
            'gh',
            [
              'pr',
              'merge',
              number,
              '--' + (p.method || 'squash'),
              '--match-head-commit',
              p.head || headRefOid
            ],
            network
          )
        }
        return gh(p, p.action, number)
      }
    ] as const,
    resolve: [
      inputs.resolve,
      async (p: Payload<'resolve'>) => {
        if (!(await status(p)).some((x) => x.file === p.file && x.code === 'U'))
          throw Error('Conflict changed')
        return git(p, 'checkout', '--' + p.side, '--', p.file)
      }
    ] as const,
    comparison: [
      inputs.comparison,
      (p: Payload<'comparison'>) =>
        p.commit
          ? git(p, 'show', ...flags, ...reading(p), '--format=', p.ref, '--', ...only(p))
          : git(p, 'diff', ...flags, ...reading(p), p.ref + '...HEAD', '--', ...only(p))
    ] as const,
    prDiff: [
      inputs.prDiff,
      (p: Payload<'prDiff'>) => gh(p, 'diff', String(p.number), '--color', 'never')
    ] as const,
    openPR: [
      inputs.openPR,
      async (p: Payload<'openPR'>) => {
        const head = (await git(p, 'branch', '--show-current')).trim()
        if (!head) throw Error('Branch')
        const result = await gh(
          p,
          'create',
          '--base',
          p.base,
          '--head',
          head,
          '--title',
          p.title,
          '--body',
          p.body,
          ...(p.draft ? ['--draft'] : [])
        )
        const item = currentWork(s, p.sid)
        const url = result.match(/^https:\/\/[^\s@?#]+\/pull\/\d+\s*$/m)?.[0].trim()
        if (item.links.length < 500 && item.state === 'open' && url) {
          item.links.push({ kind: 'pr', ref: url.slice(0, 4000) })
          s.set('work:' + p.sid, item)
        }
        return result
      }
    ] as const,
    reviewPR: [
      inputs.reviewPR,
      (p: Payload<'reviewPR'>) => gh(p, 'review', String(p.number), '--comment', '--body', p.body)
    ] as const
  }
}
