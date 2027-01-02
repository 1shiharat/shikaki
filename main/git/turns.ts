import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { inputs, type Payload } from '../../shared/ipc'
import type { RewindAction, RewindPlan, Thread, Turn, TurnFile } from '../../shared/model'
import type { Store } from '../context'
import { inspectFolder, trustedRoot } from '../storage/trust'
import { gitProgram } from '../system/launch'

const CAPTURE_TIMEOUT_MS = 8000
const GIT_OP_TIMEOUT_MS = 25000
const MAX_UNTRACKED_BYTES = 5 * 1024 * 1024
const MAX_PATCH_BYTES = 2 * 1024 * 1024
const MAX_FILES_STORED = 400
const MAX_TURNS_PER_CONVERSATION = 60
const DAY_MS = 24 * 60 * 60 * 1000
const RETENTION_MS = 30 * DAY_MS
const PLAN_TTL_MS = 5 * 60 * 1000

const SAFE_GIT_ARGS = [
  '--no-pager',
  '-c',
  'core.hooksPath=' + os.devNull,
  '-c',
  'core.fsmonitor=false',
  '-c',
  'commit.gpgsign=false',
  '-c',
  'gc.auto=0',
  // Only Windows knows it. Without it, one deep file keeps the whole folder from being captured.
  '-c',
  'core.longpaths=true'
]

const IDENTITY_ENV = {
  GIT_AUTHOR_NAME: 'Shikaki',
  GIT_AUTHOR_EMAIL: 'turns@example.invalid',
  GIT_COMMITTER_NAME: 'Shikaki',
  GIT_COMMITTER_EMAIL: 'turns@example.invalid'
}

type RepoInfo = {
  realRoot: string
  toplevel: string
  gitDir: string
  commonDir: string
  indexFile: string
  prefix: string
  head: string
}

/**
 * How long files were on the disk. Git keeps one form of the ends of lines and writes another, so that alone
 * does not tell which one a file had.
 */
type Sizes = Map<string, number>

type DetailedCapture = {
  commit: string
  sizes: Sizes
  tree: string
  head: string
  skipped: number
  info: RepoInfo
}

type TurnRow = {
  message: number
  sid: number
  root: string
  repo: string
  before: string
  after: string
  head: string
  shared: number
  files: string
  more: number
  created: number
  sizes: string | null
}

type PlanEntry = {
  sid: number
  message: number
  root: string
  repo: string
  currentTree: string
  currentCommit: string
  targetCommit: string
  sizes: Sizes
  files: RewindAction[]
  expiresAt: number
}

type UndoEntry = {
  sid: number
  root: string
  repo: string
  expectedTree: string
  restoreCommit: string
  sizes: Sizes
  actions: RewindAction[]
  ref: string
}

type ActiveTurn = {
  worktree: string
  sid: number
  message: number
  shared: boolean
}

const realPath = (dir: string) => {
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

const turnRef = (sid: number, message: number, kind: 'before' | 'after') =>
  `refs/shikaki/turns/${sid}/${message}/${kind}`

function gitEnv(extra?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_OPTIONAL_LOCKS: '0',
    GIT_LITERAL_PATHSPECS: '1',
    GIT_TERMINAL_PROMPT: '0',
    ...extra
  }
}

type GitOptions = {
  input?: string
  env?: NodeJS.ProcessEnv
  timeout?: number
  signal?: AbortSignal
  maxBuffer?: number
}

const execGit = async (cwd: string, args: string[], opts: GitOptions = {}) =>
  (await readGit(cwd, args, opts)).toString('utf8')

function readGit(cwd: string, args: string[], opts: GitOptions = {}) {
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      gitProgram('git'),
      [...SAFE_GIT_ARGS, ...args],
      {
        cwd,
        windowsHide: true,
        timeout: Math.max(1, opts.timeout ?? GIT_OP_TIMEOUT_MS),
        killSignal: 'SIGKILL',
        signal: opts.signal,
        maxBuffer: opts.maxBuffer ?? 20e6,
        encoding: 'buffer',
        env: gitEnv(opts.env)
      },
      (err, out, stderr) => {
        if (!err) resolve(out)
        else if (err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') reject(Error('Output is too large'))
        else reject(Error(stderr.toString('utf8').slice(0, 800) || err.message))
      }
    )
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(opts.input)
  })
}

async function inspectRepo(
  root: string,
  opts: { timeout?: number; signal?: AbortSignal } = {}
): Promise<RepoInfo> {
  const realRoot = fs.realpathSync.native(root)
  // Starting a program takes long on Windows, so what does not depend on each other runs side by side.
  const [raw, shown, head] = await Promise.all([
    execGit(
      realRoot,
      [
        'rev-parse',
        '--is-inside-work-tree',
        '--path-format=absolute',
        '--show-toplevel',
        '--git-dir',
        '--git-common-dir',
        '--git-path',
        'index'
      ],
      opts
    ),
    execGit(realRoot, ['rev-parse', '--show-prefix'], opts),
    execGit(realRoot, ['rev-parse', '--verify', '--quiet', 'HEAD'], opts).then(
      (out) => out.trim(),
      () => ''
    )
  ])
  const lines = raw.replace(/\r?\n$/, '').split(/\r?\n/)
  if (lines.length < 5 || lines[0] !== 'true') throw Error('Not a git worktree')
  const prefix = shown.replace(/\r?\n$/, '')
  return {
    realRoot,
    toplevel: realPath(lines[1]),
    gitDir: realPath(lines[2]),
    commonDir: realPath(lines[3]),
    indexFile: lines[4],
    prefix,
    head
  }
}

/** Reads the sizes that the index remembers, for a folder below its top without the part above. */
export function parseSizes(listing: string, prefix = ''): Sizes {
  const sizes: Sizes = new Map()
  const parts = listing.split('\0')
  // What is known about a file stands in front of the name of the next one.
  for (let i = 1, file = parts[0]; i < parts.length; i++) {
    const [, size, next] = /\n {2}size: (\d+)\t[^\n]*\n([\s\S]*)$/.exec(parts[i]) ?? []
    if (size === undefined) break
    if (file.startsWith(prefix)) sizes.set(file.slice(prefix.length), Number(size))
    file = next
  }
  return sizes
}

async function captureDetailed(
  root: string,
  ref?: string,
  opts: { timeoutMs?: number; signal?: AbortSignal; info?: RepoInfo } = {}
): Promise<DetailedCapture | null> {
  const timeoutMs = opts.timeoutMs ?? CAPTURE_TIMEOUT_MS
  const controller = new AbortController()
  const onParentAbort = () => controller.abort()
  if (opts.signal?.aborted) return null
  opts.signal?.addEventListener('abort', onParentAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const deadline = Date.now() + timeoutMs
  const remaining = () => {
    const left = deadline - Date.now()
    if (left <= 0 || controller.signal.aborted) throw Error('Capture timed out')
    return left
  }
  let tmpDir: string | undefined
  try {
    const info = opts.info ?? (await inspectRepo(root, { timeout: remaining(), signal: controller.signal }))
    tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'shikaki-turn-'))
    const tempIndex = path.join(tmpDir, 'index')
    const idxStat = fs.statSync(info.indexFile, { throwIfNoEntry: false })
    if (idxStat?.isFile()) {
      await fs.promises.copyFile(info.indexFile, tempIndex)
      // Preserve mtime so racy-git detection matches the real index.
      await fs.promises.utimes(tempIndex, idxStat.atime, idxStat.mtime).catch(() => undefined)
    }
    const idxEnv = { GIT_INDEX_FILE: tempIndex }
    const scopeArgs = info.prefix ? ['--', info.prefix.slice(0, -1)] : []
    const toRemove = new Set<string>()
    const toAdd = new Set<string>()
    const gitlinkResolutions: { oid: string; file: string }[] = []

    const readIndex = (args: string[]) =>
      execGit(info.toplevel, args, { env: idxEnv, timeout: remaining(), signal: controller.signal })
    const [unmergedOut, diffOut, othersOut] = await Promise.all([
      readIndex(['ls-files', '-u', '-z']),
      readIndex(['diff-files', '-z', ...scopeArgs]),
      readIndex(['ls-files', '--others', '--exclude-standard', '-z', ...scopeArgs])
    ])
    if (unmergedOut) {
      const stagesByFile = new Map<string, { mode: string; oid: string; stage: number }[]>()
      for (const entry of unmergedOut.split('\0')) {
        if (!entry) continue
        const tab = entry.indexOf('\t')
        if (tab < 0) continue
        const [mode, oid, stageStr] = entry.slice(0, tab).split(' ')
        const file = entry.slice(tab + 1)
        const list = stagesByFile.get(file) || []
        list.push({ mode, oid, stage: Number(stageStr) })
        stagesByFile.set(file, list)
      }
      for (const [file, stages] of stagesByFile) {
        if (info.prefix && !file.startsWith(info.prefix)) {
          toRemove.add(file)
          continue
        }
        if (stages.every((e) => e.mode === '160000')) {
          const picked = stages.find((e) => e.stage === 2) || stages.find((e) => e.stage === 3) || stages[0]
          toRemove.add(file)
          gitlinkResolutions.push({ oid: picked.oid, file })
          continue
        }
        const st = fs.lstatSync(path.join(info.toplevel, file), { throwIfNoEntry: false })
        if (st && (st.isFile() || st.isSymbolicLink())) toAdd.add(file)
        else toRemove.add(file)
      }
    }

    if (diffOut) {
      const parts = diffOut.split('\0')
      for (let i = 0; i + 1 < parts.length; i += 2) {
        const meta = parts[i]
        const file = parts[i + 1]
        if (!meta.startsWith(':') || !file) continue
        const cols = meta.slice(1).split(' ')
        const srcMode = cols[0]
        const dstMode = cols[1]
        const status = cols[4] || ''
        if (srcMode === '160000' || dstMode === '160000') continue
        if (status === 'U') continue
        if (status === 'D') {
          toRemove.add(file)
          continue
        }
        const st = fs.lstatSync(path.join(info.toplevel, file), { throwIfNoEntry: false })
        if (!st || st.isDirectory()) toRemove.add(file)
        else if (st.isFile() || st.isSymbolicLink()) toAdd.add(file)
      }
    }

    let skipped = 0
    if (othersOut) {
      for (const file of othersOut.split('\0')) {
        // Git lists untracked embedded repositories with a trailing slash.
        if (!file || file.endsWith('/')) continue
        const st = fs.lstatSync(path.join(info.toplevel, file), { throwIfNoEntry: false })
        if (!st || st.isDirectory()) continue
        if (st.isFile()) {
          if (st.size > MAX_UNTRACKED_BYTES) {
            skipped++
            continue
          }
          toAdd.add(file)
        } else if (st.isSymbolicLink()) {
          toAdd.add(file)
        }
      }
    }

    for (const file of toAdd) toRemove.delete(file)

    if (toRemove.size > 0) {
      await execGit(info.toplevel, ['update-index', '--force-remove', '-z', '--stdin'], {
        env: idxEnv,
        input: [...toRemove].join('\0') + '\0',
        timeout: remaining(),
        signal: controller.signal
      })
    }
    for (const { oid, file } of gitlinkResolutions) {
      await execGit(info.toplevel, ['update-index', '--add', '--cacheinfo', `160000,${oid},${file}`], {
        env: idxEnv,
        timeout: remaining(),
        signal: controller.signal
      })
    }
    if (toAdd.size > 0) {
      await execGit(info.toplevel, ['update-index', '--add', '--replace', '-z', '--stdin'], {
        env: idxEnv,
        input: [...toAdd].join('\0') + '\0',
        timeout: remaining(),
        signal: controller.signal
      })
    }

    // Runs beside the rest. Without it everything works, only the ends of lines may come back changed.
    const sizes = readIndex(['ls-files', '--debug', '-z', ...scopeArgs]).then(
      (out) => parseSizes(out, info.prefix),
      (): Sizes => new Map()
    )

    let tree: string
    if (info.prefix) {
      const listed = await execGit(info.toplevel, ['ls-files', '-z', '--', info.prefix.slice(0, -1)], {
        env: idxEnv,
        timeout: remaining(),
        signal: controller.signal
      })
      if (!listed) {
        // Git for Windows cannot open the empty device by the name that Node has for it.
        tree = (
          await execGit(info.toplevel, ['hash-object', '-t', 'tree', '--stdin'], {
            env: idxEnv,
            input: '',
            timeout: remaining(),
            signal: controller.signal
          })
        ).trim()
      } else {
        tree = (
          await execGit(info.toplevel, ['write-tree', '--prefix=' + info.prefix], {
            env: idxEnv,
            timeout: remaining(),
            signal: controller.signal
          })
        ).trim()
      }
    } else {
      tree = (
        await execGit(info.toplevel, ['write-tree'], {
          env: idxEnv,
          timeout: remaining(),
          signal: controller.signal
        })
      ).trim()
    }

    const commit = (
      await execGit(info.toplevel, ['commit-tree', tree, '-m', 'shikaki turn'], {
        env: IDENTITY_ENV,
        timeout: remaining(),
        signal: controller.signal
      })
    ).trim()

    if (ref) {
      await execGit(info.toplevel, ['update-ref', ref, commit], {
        timeout: remaining(),
        signal: controller.signal
      })
    }

    return { commit, tree, head: info.head, skipped, info, sizes: await sizes }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onParentAbort)
    // After a failure, what ran beside it would still read from the folder that goes now.
    controller.abort()
    if (tmpDir) await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function capture(
  root: string,
  ref?: string,
  opts?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<{ commit: string; head: string; skipped: number } | null> {
  const result = await captureDetailed(root, ref, opts)
  if (!result) return null
  return { commit: result.commit, head: result.head, skipped: result.skipped }
}

export function parseTurnDiff(output: string): TurnFile[] {
  const parts = output.split('\0')
  const files: TurnFile[] = []
  let i = 0
  while (i < parts.length) {
    const token = parts[i]
    if (!token) {
      i++
      continue
    }
    if (!token.startsWith(':')) break
    const status = token.split(' ').at(-1) || ''
    const letter = status[0]
    if (letter === 'R' || letter === 'C') {
      const original = parts[++i]
      const file = parts[++i]
      files.push({
        file,
        ...(letter === 'R' ? { original } : {}),
        code: letter === 'R' ? 'R' : 'A',
        added: null,
        removed: null
      })
    } else {
      const file = parts[++i]
      const code: TurnFile['code'] = letter === 'A' || letter === 'D' || letter === 'T' ? letter : 'M'
      files.push({ file, code, added: null, removed: null })
    }
    i++
  }
  let idx = 0
  while (i < parts.length && idx < files.length) {
    const token = parts[i]
    if (!token) {
      i++
      continue
    }
    const match = token.match(/^(\d+|-)\t(\d+|-)\t([\s\S]*)$/)
    if (match) {
      files[idx].added = match[1] === '-' ? null : Number(match[1])
      files[idx].removed = match[2] === '-' ? null : Number(match[2])
      if (!match[3]) i += 2
      idx++
    }
    i++
  }
  return files
}

function parseRawActions(output: string): RewindAction[] {
  const parts = output.split('\0')
  const actions: RewindAction[] = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const meta = parts[i]
    const file = parts[i + 1]
    if (!meta.startsWith(':') || !file) continue
    const cols = meta.slice(1).split(' ')
    const srcMode = cols[0]
    const dstMode = cols[1]
    const status = cols[4] || ''
    if (srcMode === '160000' || dstMode === '160000') continue
    const action: RewindAction['action'] = status === 'A' ? 'create' : status === 'D' ? 'delete' : 'restore'
    actions.push({ file, action })
  }
  return actions
}

async function deleteRefs(repo: string, refs: string[], signal?: AbortSignal) {
  if (!refs.length || !repo || !fs.existsSync(repo)) return
  const input = refs.map((ref) => `delete ${ref}\0\0`).join('')
  try {
    await execGit(repo, ['--git-dir', repo, 'update-ref', '--stdin', '-z'], { input, signal })
  } catch {
    for (const ref of refs) {
      try {
        await execGit(repo, ['--git-dir', repo, 'update-ref', '-d', ref], { signal })
      } catch {
        continue
      }
    }
  }
}

async function deleteRefsForRows(
  rows: { message: number; sid: number; repo: string }[],
  signal?: AbortSignal
) {
  const byRepo = new Map<string, string[]>()
  for (const row of rows) {
    const list = byRepo.get(row.repo) || []
    list.push(turnRef(row.sid, row.message, 'before'), turnRef(row.sid, row.message, 'after'))
    byRepo.set(row.repo, list)
  }
  for (const [repo, refs] of byRepo) await deleteRefs(repo, refs, signal)
}

/** A crash or an unused undo leaves references behind that no row knows about. */
export async function dropOldRefs(repo: string, signal?: AbortSignal, now = Date.now()) {
  if (!fs.existsSync(repo)) return
  const format = '--format=%(committerdate:unix) %(refname)'
  const list = await execGit(repo, ['--git-dir', repo, 'for-each-ref', format, 'refs/shikaki/'], { signal })
  const old = list
    .split('\n')
    .map((line) => line.split(' '))
    .filter(
      ([date, ref]) =>
        ref && now - Number(date) * 1000 > (ref.startsWith('refs/shikaki/undo/') ? DAY_MS : RETENTION_MS)
    )
  await deleteRefs(
    repo,
    old.map((x) => x[1]),
    signal
  )
}

export async function dropSessionTurns(s: Store, sessions: number[]) {
  if (!sessions.length) return
  const placeholders = sessions.map(() => '?').join(',')
  const rows = s.all<{ message: number; sid: number; repo: string }>(
    `select message,sid,repo from turns where sid in (${placeholders})`,
    ...sessions
  )
  if (!rows.length) return
  await deleteRefsForRows(rows)
  s.run(`delete from turns where sid in (${placeholders})`, ...sessions)
}

function validateRelPath(rel: string) {
  if (!rel || path.isAbsolute(rel) || rel.includes('\0')) throw Error('Invalid path')
  const parts = rel.split('/')
  if (parts.some((p) => !p || p === '.' || p === '..' || p.toLowerCase() === '.git'))
    throw Error('Invalid path')
  return parts
}

function assertSafeParents(realRoot: string, rel: string) {
  const parts = validateRelPath(rel)
  let cur = realRoot
  for (let i = 0; i < parts.length - 1; i++) {
    cur = path.join(cur, parts[i])
    const st = fs.lstatSync(cur, { throwIfNoEntry: false })
    if (!st) return
    if (st.isSymbolicLink() || !st.isDirectory()) throw Error('Refusing to follow symlinked directory')
  }
}

export function safeDelete(realRoot: string, rel: string) {
  const parts = validateRelPath(rel)
  let cur = realRoot
  const parents: string[] = []
  for (let i = 0; i < parts.length - 1; i++) {
    cur = path.join(cur, parts[i])
    const st = fs.lstatSync(cur, { throwIfNoEntry: false })
    if (!st) return
    if (st.isSymbolicLink() || !st.isDirectory())
      throw Error('Refusing to delete through symlinked directory')
    parents.push(cur)
  }
  const target = path.join(cur, parts[parts.length - 1])
  const targetStat = fs.lstatSync(target, { throwIfNoEntry: false })
  if (!targetStat) return
  if (targetStat.isDirectory()) throw Error('Refusing to delete directory')
  fs.unlinkSync(target)
  for (let i = parents.length - 1; i >= 0; i--) {
    const dir = parents[i]
    if (dir === realRoot) break
    try {
      fs.rmdirSync(dir)
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      // Windows keeps a folder that a terminal or another program still stands in.
      if (['ENOTEMPTY', 'EEXIST', 'ENOENT', 'EBUSY', 'EPERM'].includes(code!)) break
      throw e
    }
  }
}

const withCarriage = (data: Buffer) =>
  Buffer.from(data.toString('latin1').replace(/\r?\n/g, '\r\n'), 'latin1')
const withoutCarriage = (data: Buffer) =>
  Buffer.from(data.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')

/**
 * Git writes the ends of lines the way the repository is set up, which need not be how the file had them: with
 * the usual setting of Git for Windows, a file that an agent wrote would come back with other ones.
 */
async function restoreLineEnds(
  info: RepoInfo,
  commit: string,
  files: string[],
  sizes: Sizes,
  signal?: AbortSignal
) {
  for (const file of files) {
    const size = sizes.get(file)
    const full = path.join(info.realRoot, file)
    const now = fs.lstatSync(full, { throwIfNoEntry: false })
    if (!size || !now?.isFile() || now.size === size) continue
    const written = await fs.promises.readFile(full)
    const kept = await readGit(info.toplevel, ['cat-file', 'blob', commit + ':' + file], {
      signal,
      maxBuffer: 1 << 28
    })
    // Another filter may have changed more than that, and then Git knows best.
    if (!withoutCarriage(written).equals(withoutCarriage(kept))) continue
    const right = [kept, withCarriage(kept), withoutCarriage(kept)].find((x) => x.length === size)
    if (right) await fs.promises.writeFile(full, right)
  }
}

async function checkoutFiles(
  info: RepoInfo,
  commit: string,
  files: string[],
  sizes: Sizes,
  signal?: AbortSignal
) {
  if (!files.length) return
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'shikaki-restore-'))
  try {
    const tempIndex = path.join(tmpDir, 'index')
    const idxEnv = { GIT_INDEX_FILE: tempIndex }
    const readArgs = info.prefix ? ['read-tree', '--prefix=' + info.prefix, commit] : ['read-tree', commit]
    await execGit(info.toplevel, readArgs, { env: idxEnv, signal })
    const paths = info.prefix ? files.map((f) => info.prefix + f) : files
    await execGit(info.toplevel, ['checkout-index', '-f', '-z', '--stdin'], {
      env: idxEnv,
      input: paths.join('\0') + '\0',
      signal
    })
    await restoreLineEnds(info, commit, files, sizes, signal)
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

/**
 * Files that a restore would create although something already stands there. The saved state did not know
 * about them: they became ignored, or grew too large. Nobody could bring back what they hold.
 */
function inTheWay(realRoot: string, actions: RewindAction[]) {
  const fold = (file: string) => file.normalize('NFC').toLowerCase()
  // Where case does not matter, a renamed file seems to stand in its own way.
  const leaving = new Set(actions.filter((a) => a.action === 'delete').map((a) => fold(a.file)))
  return actions
    .filter((a) => a.action === 'create' && !leaving.has(fold(a.file)))
    .filter((a) => {
      const there = fs.lstatSync(path.join(realRoot, a.file), { throwIfNoEntry: false })
      return !!there && !there.isDirectory()
    })
    .map((a) => a.file)
}

async function applyRestore(
  info: RepoInfo,
  from: { commit: string; sizes: Sizes },
  target: { commit: string; sizes: Sizes },
  actions: RewindAction[],
  signal?: AbortSignal
) {
  // Before anything changes, and before the way back would clear what it believes it created.
  if (inTheWay(info.realRoot, actions).length)
    throw Error('Working tree changed since rewind plan was created')
  const toDelete = actions.filter((a) => a.action === 'delete').map((a) => a.file)
  const toCreate = actions.filter((a) => a.action === 'create').map((a) => a.file)
  const toRestore = actions.filter((a) => a.action === 'restore').map((a) => a.file)
  const toCheckout = [...toRestore, ...toCreate]
  try {
    for (const file of toDelete) safeDelete(info.realRoot, file)
    for (const file of toCheckout) {
      assertSafeParents(info.realRoot, file)
      // Git would clear the whole folder, including files it was told to ignore.
      if (fs.lstatSync(path.join(info.realRoot, file), { throwIfNoEntry: false })?.isDirectory())
        throw Error('A folder is in the way')
    }
    await checkoutFiles(info, target.commit, toCheckout, target.sizes, signal)
  } catch (error) {
    try {
      for (const file of toCreate) {
        try {
          safeDelete(info.realRoot, file)
        } catch {
          continue
        }
      }
      await checkoutFiles(info, from.commit, [...toDelete, ...toRestore], from.sizes, signal)
    } catch {
      throw Error('Restore failed half way. Saved state: ' + from.commit)
    }
    throw error
  }
}

function rowToTurn(row: TurnRow): Turn {
  let files: TurnFile[] = []
  try {
    const parsed = JSON.parse(row.files) as TurnFile[]
    if (Array.isArray(parsed)) files = parsed
  } catch {
    files = []
  }
  let added = 0
  let removed = 0
  for (const f of files) {
    added += f.added ?? 0
    removed += f.removed ?? 0
  }
  return {
    message: row.message,
    files,
    more: row.more || 0,
    shared: Boolean(row.shared),
    added,
    removed
  }
}

export function turns({ s, active }: { s: Store; active: () => Map<number, AbortController> }) {
  const closing = new AbortController()
  const running = new Set<ActiveTurn>()
  const plans = new Map<string, PlanEntry>()
  const undos = new Map<string, UndoEntry>()
  // A restore and the start of a run must not overlap in one worktree.
  const restoring = new Map<string, Promise<unknown>>()
  // Folders too large to capture in time, so that requests there do not wait for nothing.
  const slow = new Set<string>()
  let prunedAtStart = false

  async function exclusively<T>(worktree: string, work: () => Promise<T>) {
    if (restoring.has(worktree)) throw Error('Another restore is running')
    const pending = work()
    restoring.set(
      worktree,
      pending.catch(() => undefined)
    )
    try {
      return await pending
    } finally {
      restoring.delete(worktree)
    }
  }

  function close() {
    closing.abort()
  }

  function list(sid: number): Turn[] {
    const rows = s.all<TurnRow>(
      'select * from turns where sid=? order by message desc limit ?',
      sid,
      MAX_TURNS_PER_CONVERSATION
    )
    return rows.reverse().map(rowToTurn)
  }

  async function prune(sid?: number, now = Date.now()) {
    if (closing.signal.aborted) return
    const cutoff = now - RETENTION_MS
    const stale = new Map<number, { message: number; sid: number; repo: string }>()
    const expired =
      sid == null
        ? s.all<{ message: number; sid: number; repo: string }>(
            'select message,sid,repo from turns where created<?',
            cutoff
          )
        : s.all<{ message: number; sid: number; repo: string }>(
            'select message,sid,repo from turns where sid=? and created<?',
            sid,
            cutoff
          )
    for (const row of expired) stale.set(row.message, row)

    const sids =
      sid == null ? s.all<{ sid: number }>('select distinct sid from turns').map((r) => r.sid) : [sid]
    for (const id of sids) {
      const overflow = s.all<{ message: number; sid: number; repo: string }>(
        'select message,sid,repo from turns where sid=? order by message desc limit -1 offset ?',
        id,
        MAX_TURNS_PER_CONVERSATION
      )
      for (const row of overflow) stale.set(row.message, row)
    }
    if (!stale.size) return
    const rows = [...stale.values()]
    await deleteRefsForRows(rows, closing.signal)
    if (closing.signal.aborted) return
    const ids = rows.map((r) => r.message)
    const placeholders = ids.map(() => '?').join(',')
    s.run(`delete from turns where message in (${placeholders})`, ...ids)
  }

  async function pruneOnce() {
    if (prunedAtStart) return
    prunedAtStart = true
    try {
      const repos = s.all<{ repo: string }>('select distinct repo from turns').map((x) => x.repo)
      await prune()
      for (const repo of repos) await dropOldRefs(repo, closing.signal)
    } catch {
      return
    }
  }

  async function hasActiveRunInWorktree(targetToplevel: string) {
    for (const entry of running) if (entry.worktree === targetToplevel) return true
    for (const activeSid of active().keys()) {
      const thread = s.thread(activeSid)
      if (!thread) continue
      const root = realPath(thread.root)
      if (root === targetToplevel) return true
      if (contains(targetToplevel, root)) {
        try {
          const info = await inspectRepo(root, { timeout: 3000, signal: closing.signal })
          if (info.toplevel === targetToplevel) return true
        } catch {
          return true
        }
      }
    }
    return false
  }

  async function begin(t: Thread, message: number): Promise<() => Promise<void>> {
    const noop = async () => undefined
    if (closing.signal.aborted) return noop
    if (s.read('tutorial:' + t.id)) return noop
    const trust = inspectFolder(s, t.root)
    if (!trust.accepted) return noop

    let info: RepoInfo
    try {
      info = await inspectRepo(trust.path, { timeout: CAPTURE_TIMEOUT_MS, signal: closing.signal })
    } catch {
      return noop
    }

    await restoring.get(info.toplevel)
    if (slow.has(info.toplevel)) return noop
    const entry: ActiveTurn = { worktree: info.toplevel, sid: t.id, message, shared: false }
    for (const other of running) {
      if (other.worktree === entry.worktree) {
        other.shared = true
        entry.shared = true
      }
    }
    running.add(entry)

    const beforeRef = turnRef(t.id, message, 'before')
    const afterRef = turnRef(t.id, message, 'after')
    const started = Date.now()
    const before = await captureDetailed(trust.path, beforeRef, { signal: closing.signal, info })
    if (!before && Date.now() - started >= CAPTURE_TIMEOUT_MS) slow.add(info.toplevel)
    if (!before || closing.signal.aborted) {
      running.delete(entry)
      await deleteRefs(info.commonDir, [beforeRef])
      return noop
    }

    return async () => {
      try {
        if (closing.signal.aborted) return
        const after = await captureDetailed(trust.path, afterRef, { signal: closing.signal })
        if (!after || closing.signal.aborted) {
          await deleteRefs(before.info.commonDir, [beforeRef, afterRef])
          return
        }
        if (before.tree === after.tree) {
          await deleteRefs(before.info.commonDir, [beforeRef, afterRef])
          return
        }
        const diffOut = await execGit(
          before.info.commonDir,
          [
            '--git-dir',
            before.info.commonDir,
            'diff',
            '--raw',
            '--numstat',
            '-z',
            '-M',
            '--no-ext-diff',
            '--no-textconv',
            before.commit,
            after.commit
          ],
          { signal: closing.signal }
        )
        const allFiles = parseTurnDiff(diffOut)
        if (!allFiles.length) {
          await deleteRefs(before.info.commonDir, [beforeRef, afterRef])
          return
        }
        const sizes: Record<string, number> = {}
        for (const { file, original = file } of allFiles) {
          const size = before.sizes.get(original)
          if (size) sizes[original] = size
        }
        const storedFiles = allFiles.slice(0, MAX_FILES_STORED)
        const more = Math.max(0, allFiles.length - MAX_FILES_STORED)
        if (closing.signal.aborted) return
        s.run(
          'insert or replace into turns(message,sid,root,repo,before,after,head,shared,files,more,created,sizes) values(?,?,?,?,?,?,?,?,?,?,?,?)',
          message,
          t.id,
          before.info.realRoot,
          before.info.commonDir,
          before.commit,
          after.commit,
          before.head,
          entry.shared ? 1 : 0,
          JSON.stringify(storedFiles),
          more,
          Date.now(),
          JSON.stringify(sizes)
        )
        await prune(t.id)
      } catch (e) {
        void e
      } finally {
        running.delete(entry)
      }
    }
  }

  function cleanExpiredPlans() {
    const now = Date.now()
    for (const [token, entry] of plans) if (entry.expiresAt <= now) plans.delete(token)
  }

  /** How long the files were before a turn: what it changed itself, and what later ones changed first. */
  function sizesAt(row: TurnRow) {
    const sizes: Sizes = new Map()
    const later = s.all<{ sizes: string | null }>(
      'select sizes from turns where sid=? and repo=? and message>=? order by message',
      row.sid,
      row.repo,
      row.message
    )
    for (const turn of later)
      for (const [file, size] of Object.entries(JSON.parse(turn.sizes || '{}') as Record<string, number>))
        if (!sizes.has(file)) sizes.set(file, size)
    return sizes
  }

  function requireTurn(sid: number, message: number) {
    const t = s.thread(sid)
    if (!t) throw Error('Conversation not found')
    const root = trustedRoot(s, t.root)
    const row = s.get<TurnRow | undefined>('select * from turns where message=? and sid=?', message, sid)
    if (!row) throw Error('Turn not found')
    return { t, root, row }
  }

  const actions = {
    turnPatch: [
      inputs.turnPatch,
      async (p: Payload<'turnPatch'>): Promise<string> => {
        const { row } = requireTurn(p.sid, p.message)
        const pathArgs: string[] = []
        if (p.file !== undefined) {
          validateRelPath(p.file)
          let parsed: TurnFile[] = []
          try {
            parsed = JSON.parse(row.files) as TurnFile[]
          } catch {
            parsed = []
          }
          const match = parsed.find((f) => f.file === p.file && f.original)
          pathArgs.push('--', ...(match?.original ? [match.original, p.file] : [p.file]))
        }
        return execGit(
          row.repo,
          [
            '--git-dir',
            row.repo,
            'diff',
            '--no-ext-diff',
            '--no-textconv',
            '--no-color',
            '-M',
            row.before,
            row.after,
            ...pathArgs
          ],
          { maxBuffer: MAX_PATCH_BYTES, signal: closing.signal }
        )
      }
    ] as const,
    rewindPlan: [
      inputs.rewindPlan,
      async (p: Payload<'rewindPlan'>): Promise<RewindPlan> => {
        cleanExpiredPlans()
        const { root, row } = requireTurn(p.sid, p.message)
        const current = await captureDetailed(root, undefined, { signal: closing.signal })
        if (!current) throw Error('Unable to capture current folder state')
        const rawPlan = await execGit(
          row.repo,
          [
            '--git-dir',
            row.repo,
            'diff',
            '--raw',
            '-z',
            '--no-renames',
            '--no-ext-diff',
            '--no-textconv',
            current.commit,
            row.before
          ],
          { signal: closing.signal }
        )
        const all = parseRawActions(rawPlan)
        const kept = new Set(inTheWay(current.info.realRoot, all))
        const files = all.filter((f) => !kept.has(f.file))
        const newest = s.get<TurnRow | undefined>(
          'select * from turns where sid=? order by message desc limit 1',
          p.sid
        )
        let later: string[] = []
        if (newest && files.length) {
          try {
            const rawLater = await execGit(
              row.repo,
              [
                '--git-dir',
                row.repo,
                'diff',
                '--raw',
                '-z',
                '--no-renames',
                '--no-ext-diff',
                '--no-textconv',
                newest.after,
                current.commit
              ],
              { signal: closing.signal }
            )
            const changed = new Set(parseRawActions(rawLater).map((a) => a.file))
            later = files.filter((f) => changed.has(f.file)).map((f) => f.file)
          } catch {
            later = files.map((f) => f.file)
          }
        }
        const committed = current.head !== row.head
        const token = randomUUID()
        plans.set(token, {
          sid: p.sid,
          message: p.message,
          root,
          repo: row.repo,
          currentTree: current.tree,
          currentCommit: current.commit,
          targetCommit: row.before,
          sizes: sizesAt(row),
          files,
          expiresAt: Date.now() + PLAN_TTL_MS
        })
        return { token, files, later, committed, skipped: current.skipped + kept.size }
      }
    ] as const,
    rewind: [
      inputs.rewind,
      async (p: Payload<'rewind'>): Promise<{ undo: string }> => {
        cleanExpiredPlans()
        const plan = plans.get(p.token)
        if (!plan || plan.sid !== p.sid) throw Error('Rewind plan not found or expired')
        plans.delete(p.token)
        if (Date.now() > plan.expiresAt) throw Error('Rewind plan expired')

        const t = s.thread(p.sid)
        if (!t) throw Error('Conversation not found')
        const root = trustedRoot(s, t.root)
        if (root !== plan.root) throw Error('Folder changed')

        const info = await inspectRepo(root, { signal: closing.signal })
        return exclusively(info.toplevel, async () => {
          if (await hasActiveRunInWorktree(info.toplevel))
            throw Error('Cannot rewind while a run is active in this worktree')

          const now = await captureDetailed(root, undefined, { signal: closing.signal })
          if (!now) throw Error('Unable to capture current folder state')
          if (now.tree !== plan.currentTree) throw Error('Working tree changed since rewind plan was created')

          // Keep the present state reachable before anything on disk changes.
          const undoToken = randomUUID()
          const undoRef = `refs/shikaki/undo/${undoToken}`
          await execGit(
            now.info.commonDir,
            ['--git-dir', now.info.commonDir, 'update-ref', undoRef, now.commit],
            { signal: closing.signal }
          )
          const target = { commit: plan.targetCommit, sizes: plan.sizes }
          await applyRestore(now.info, now, target, plan.files, closing.signal)

          const afterRewind = await captureDetailed(root, undefined, { signal: closing.signal })
          if (!afterRewind) throw Error('Unable to verify folder state after rewind')

          const inverse: RewindAction[] = plan.files.map((f) => ({
            file: f.file,
            action: f.action === 'delete' ? 'create' : f.action === 'create' ? 'delete' : 'restore'
          }))
          undos.set(undoToken, {
            sid: p.sid,
            root,
            repo: now.info.commonDir,
            expectedTree: afterRewind.tree,
            restoreCommit: now.commit,
            sizes: now.sizes,
            actions: inverse,
            ref: undoRef
          })
          return { undo: undoToken }
        })
      }
    ] as const,
    undoRewind: [
      inputs.undoRewind,
      async (p: Payload<'undoRewind'>): Promise<true> => {
        const entry = undos.get(p.token)
        if (!entry || entry.sid !== p.sid) throw Error('Undo token not found')

        const t = s.thread(p.sid)
        if (!t) throw Error('Conversation not found')
        const root = trustedRoot(s, t.root)
        if (root !== entry.root) throw Error('Folder changed')

        const info = await inspectRepo(root, { signal: closing.signal })
        return exclusively(info.toplevel, async () => {
          if (await hasActiveRunInWorktree(info.toplevel))
            throw Error('Cannot undo rewind while a run is active in this worktree')

          const now = await captureDetailed(root, undefined, { signal: closing.signal })
          if (!now) throw Error('Unable to capture current folder state')
          if (now.tree !== entry.expectedTree) throw Error('Working tree changed since rewind')

          const target = { commit: entry.restoreCommit, sizes: entry.sizes }
          await applyRestore(now.info, now, target, entry.actions, closing.signal)
          undos.delete(p.token)
          await deleteRefs(entry.repo, [entry.ref], closing.signal)
          return true as const
        })
      }
    ] as const
  }

  return { begin, list, prune, pruneOnce, close, actions }
}
