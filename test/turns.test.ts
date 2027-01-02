const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const { createHash } = require('node:crypto') as typeof import('node:crypto')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite')
import type { Store } from '../main/context'
import type { Turn } from '../shared/model'

const { capture, turns, safeDelete, dropOldRefs } =
  require('../dist/main/git/turns.js') as typeof import('../main/git/turns')
const { worktrees } = require('../dist/main/git/worktrees.js') as typeof import('../main/git/worktrees')
const { runner } = require('../dist/main/sessions/runner.js') as typeof import('../main/sessions/runner')
const { open } = require('../dist/main/storage/store.js') as typeof import('../main/storage/store')
const { recover, mirror } =
  require('../dist/main/storage/recovery.js') as typeof import('../main/storage/recovery')
const { jobs } = require('../dist/main/sessions/jobs.js') as typeof import('../main/sessions/jobs')
const { diffLines } = require('../dist/shared/review.js') as typeof import('../shared/review')
const { native } = require('./fixtures.ts') as {
  native: (file: string, text: string) => string
}
const approve = require('./fixtureTrust.ts') as (db: Store, root: string) => void

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

const sha256File = (file: string) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')

function makeTemp(t: import('node:test').TestContext, prefix: string) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
  // Windows keeps a folder while a program that ran in it ends. Only the variant with a promise waits for that.
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10 }))
  return dir
}

function initRepo(dir: string, commit = true) {
  git(dir, 'init', '-qb', 'main')
  git(dir, 'config', 'user.email', 'test@example.invalid')
  git(dir, 'config', 'user.name', 'Test')
  if (commit) {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-qm', 'base')
  }
}

// Starting Git takes Windows many times as long.
async function waitIdle(
  active: Map<number, AbortController>,
  ms = process.platform === 'win32' ? 30000 : 5000
) {
  const end = Date.now() + ms
  while (active.size && Date.now() < end) await new Promise((r) => setTimeout(r, 15))
  assert.equal(active.size, 0, 'runner did not become idle')
}

test('capture leaves index, HEAD, stash byte-identical and never executes hooks', async (t) => {
  const root = makeTemp(t, 'turns-index-')
  initRepo(root)
  // Create a stash entry and a staged edit so index and stash are non-trivial.
  fs.writeFileSync(path.join(root, 'a.txt'), 'stashed\n')
  git(root, 'stash', 'push', '-qm', 'keep me')
  fs.writeFileSync(path.join(root, 'staged.txt'), 'staged\n')
  git(root, 'add', 'staged.txt')
  fs.writeFileSync(path.join(root, 'a.txt'), 'working edit\n')
  fs.writeFileSync(path.join(root, 'untracked.txt'), 'new\n')

  const marker = path.join(root, 'HOOK_TRIGGERED')
  for (const hook of ['post-index-change', 'reference-transaction', 'post-commit'])
    fs.writeFileSync(
      path.join(root, '.git/hooks', hook),
      `#!/bin/sh\necho ${hook} >> "${marker.replaceAll('\\', '/')}"\nexit 1\n`,
      { mode: 0o755 }
    )

  const indexBefore = sha256File(path.join(root, '.git/index'))
  const headBefore = git(root, 'rev-parse', 'HEAD').trim()
  const stashBefore = git(root, 'stash', 'list')
  const refsBefore = git(root, 'for-each-ref', '--format=%(refname) %(objectname)')
    .split('\n')
    .filter((l) => l && !l.startsWith('refs/shikaki/'))

  const snap = await capture(root, 'refs/shikaki/turns/1/10/before')
  assert.ok(snap)
  assert.equal(snap.head, headBefore)
  assert.equal(snap.skipped, 0)

  const indexAfter = sha256File(path.join(root, '.git/index'))
  const headAfter = git(root, 'rev-parse', 'HEAD').trim()
  const stashAfter = git(root, 'stash', 'list')
  const refsAfter = git(root, 'for-each-ref', '--format=%(refname) %(objectname)')
    .split('\n')
    .filter((l) => l && !l.startsWith('refs/shikaki/'))

  assert.equal(indexAfter, indexBefore)
  assert.equal(headAfter, headBefore)
  assert.equal(stashAfter, stashBefore)
  assert.deepEqual(refsAfter, refsBefore)
  assert.equal(fs.existsSync(marker), false)

  const meta = git(root, 'show', '-s', '--format=%an|%ae|%cn|%ce', snap.commit).trim()
  assert.equal(meta, 'Shikaki|turns@example.invalid|Shikaki|turns@example.invalid')
  assert.equal(git(root, 'rev-parse', 'refs/shikaki/turns/1/10/before').trim(), snap.commit)
  assert.equal(git(root, 'show', snap.commit + ':a.txt'), 'working edit\n')
  assert.equal(git(root, 'show', snap.commit + ':staged.txt'), 'staged\n')
  assert.equal(git(root, 'show', snap.commit + ':untracked.txt'), 'new\n')
})

test('capture handles unborn repo, detached HEAD, subfolder root, submodules and embedded repos', async (t) => {
  const home = makeTemp(t, 'turns-modes-')

  // Unborn repo (no commits yet)
  const unborn = path.join(home, 'unborn')
  fs.mkdirSync(unborn)
  initRepo(unborn, false)
  fs.writeFileSync(path.join(unborn, 'hello.txt'), 'first\n')
  const unbornSnap = await capture(unborn, 'refs/shikaki/turns/1/1/before')
  assert.ok(unbornSnap)
  assert.equal(unbornSnap.head, '')
  assert.equal(git(unborn, 'show', unbornSnap.commit + ':hello.txt'), 'first\n')

  // Main repo with submodule, detached HEAD, subfolder, and embedded repos
  const submod = path.join(home, 'submod')
  fs.mkdirSync(submod)
  initRepo(submod)
  const repo = path.join(home, 'repo')
  fs.mkdirSync(repo)
  initRepo(repo)
  git(repo, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', submod, 'mod')
  fs.mkdirSync(path.join(repo, 'sub/empty'), { recursive: true })
  fs.writeFileSync(path.join(repo, 'sub/inside.txt'), 'in\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'with sub and mod')

  const modOidBefore = git(repo, 'rev-parse', 'HEAD:mod').trim()
  // Dirty the submodule commit so gitlink differs from index.
  fs.writeFileSync(path.join(repo, 'mod/a.txt'), 'mod2\n')
  git(path.join(repo, 'mod'), 'config', 'user.name', 'Test')
  git(path.join(repo, 'mod'), 'config', 'user.email', 'test@example.invalid')
  git(path.join(repo, 'mod'), 'commit', '-qam', 'mod2')

  // Untracked embedded repos (both committed and unborn) must not break capture.
  const embCommitted = path.join(repo, 'emb-committed')
  fs.mkdirSync(embCommitted)
  initRepo(embCommitted, true)
  const embUnborn = path.join(repo, 'emb-unborn')
  fs.mkdirSync(embUnborn)
  initRepo(embUnborn, false)
  fs.writeFileSync(path.join(embUnborn, 'draft.txt'), 'x\n')

  // Detached HEAD
  const detachedSha = git(repo, 'rev-parse', 'HEAD').trim()
  git(repo, 'checkout', '-q', '--detach', detachedSha)
  const fullSnap = await capture(repo, 'refs/shikaki/turns/1/2/before')
  assert.ok(fullSnap)
  assert.equal(fullSnap.head, detachedSha)
  // Gitlink left alone at index OID.
  assert.equal(git(repo, 'rev-parse', fullSnap.commit + ':mod').trim(), modOidBefore)

  // Subfolder root captures only below sub/
  const subDir = path.join(repo, 'sub')
  const subSnap1 = await capture(subDir, 'refs/shikaki/turns/1/3/before')
  assert.ok(subSnap1)
  fs.writeFileSync(path.join(repo, 'outside.txt'), 'outside change\n')
  const subSnap2 = await capture(subDir, 'refs/shikaki/turns/1/3/after')
  assert.ok(subSnap2)
  assert.equal(
    git(repo, 'rev-parse', subSnap1.commit + '^{tree}').trim(),
    git(repo, 'rev-parse', subSnap2.commit + '^{tree}').trim()
  )
  assert.equal(git(repo, 'show', subSnap1.commit + ':inside.txt'), 'in\n')

  // Empty subfolder root produces empty tree cleanly
  const emptySnap = await capture(path.join(repo, 'sub/empty'), 'refs/shikaki/turns/1/4/before')
  assert.ok(emptySnap)
  assert.equal(git(repo, 'ls-tree', emptySnap.commit).trim(), '')
})

test('capture handles unmerged conflicts without altering conflict state', async (t) => {
  const root = makeTemp(t, 'turns-conflict-')
  initRepo(root)
  fs.mkdirSync(path.join(root, 'sub'))
  fs.writeFileSync(path.join(root, 'sub/c.txt'), 'base\n')
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'with sub')
  git(root, 'checkout', '-qb', 'side')
  fs.writeFileSync(path.join(root, 'a.txt'), 'side\n')
  fs.writeFileSync(path.join(root, 'sub/c.txt'), 'side sub\n')
  git(root, 'commit', '-qam', 'side')
  git(root, 'checkout', '-q', 'main')
  fs.writeFileSync(path.join(root, 'a.txt'), 'main\n')
  fs.writeFileSync(path.join(root, 'sub/c.txt'), 'main sub\n')
  git(root, 'commit', '-qam', 'main')
  assert.throws(() => git(root, 'merge', 'side'))

  const indexBefore = sha256File(path.join(root, '.git/index'))
  const unmergedBefore = git(root, 'ls-files', '-u')
  assert.ok(unmergedBefore.includes('a.txt'))
  assert.ok(unmergedBefore.includes('sub/c.txt'))

  const wholeSnap = await capture(root, 'refs/shikaki/turns/1/1/before')
  assert.ok(wholeSnap)
  assert.match(git(root, 'show', wholeSnap.commit + ':a.txt'), /<<<<<<</)

  // Capture subfolder even when a.txt outside sub/ is unmerged.
  const subSnap = await capture(path.join(root, 'sub'), 'refs/shikaki/turns/1/2/before')
  assert.ok(subSnap)
  assert.match(git(root, 'show', subSnap.commit + ':c.txt'), /<<<<<<</)

  // Also test when an unmerged file is absent on disk.
  fs.unlinkSync(path.join(root, 'sub/c.txt'))
  const deletedConflictSnap = await capture(path.join(root, 'sub'), 'refs/shikaki/turns/1/3/before')
  assert.ok(deletedConflictSnap)
  assert.equal(git(root, 'ls-tree', deletedConflictSnap.commit).trim(), '')

  assert.equal(sha256File(path.join(root, '.git/index')), indexBefore)
  assert.equal(git(root, 'ls-files', '-u'), unmergedBefore)
})

test('capture handles odd names, symlinks, executable bit, ignored files and skips >5 MB untracked files', async (t) => {
  const root = makeTemp(t, 'turns-odd-')
  initRepo(root)
  fs.writeFileSync(path.join(root, '.gitignore'), 'ignored.log\n')
  fs.writeFileSync(path.join(root, 'ignored.log'), 'secret\n')
  fs.writeFileSync(path.join(root, '-leading-dash.txt'), 'dash\n')
  fs.writeFileSync(path.join(root, '日本語ファイル.txt'), 'こんにちは\n')
  if (process.platform !== 'win32') {
    fs.writeFileSync(path.join(root, 'line\nbreak.txt'), 'nl\n')
    fs.writeFileSync(path.join(root, 'script.sh'), '#!/bin/sh\necho ok\n', { mode: 0o755 })
    fs.symlinkSync('-leading-dash.txt', path.join(root, 'sym'))
  }
  const bigFile = path.join(root, 'huge.bin')
  fs.writeFileSync(bigFile, Buffer.alloc(5 * 1024 * 1024 + 1024, 0x41))

  const snap = await capture(root, 'refs/shikaki/turns/1/1/before')
  assert.ok(snap)
  assert.equal(snap.skipped, 1)

  const tree = git(root, 'ls-tree', '-r', '-z', snap.commit).split('\0').filter(Boolean)
  const paths = tree.map((row) => row.split('\t')[1])
  assert.ok(paths.includes('-leading-dash.txt'))
  assert.ok(paths.includes('日本語ファイル.txt'))
  assert.ok(!paths.includes('ignored.log'))
  assert.ok(!paths.includes('huge.bin'))
  if (process.platform !== 'win32') {
    assert.ok(paths.includes('line\nbreak.txt'))
    assert.ok(tree.some((r) => r.startsWith('100755 ') && r.endsWith('\tscript.sh')))
    assert.ok(tree.some((r) => r.startsWith('120000 ') && r.endsWith('\tsym')))
  }
})

test('capture returns null for non-git, timeout, missing git, and failing capture never loses reply', async (t) => {
  const plain = makeTemp(t, 'turns-plain-')
  assert.equal(await capture(plain, 'refs/shikaki/turns/1/1/before'), null)

  const repo = makeTemp(t, 'turns-slow-')
  initRepo(repo)
  const bin = path.join(plain, 'bin')
  native(path.join(bin, 'git'), `#!${process.execPath}\nsetTimeout(() => {}, 2000)\n`)
  const { PATH: oldPath, ProgramFiles: oldPrograms } = process.env
  const restore = () => {
    process.env.PATH = oldPath
    if (oldPrograms) process.env.ProgramFiles = oldPrograms
  }
  t.after(restore)
  process.env.PATH = bin
  const started = Date.now()
  assert.equal(await capture(repo, 'refs/shikaki/turns/1/1/before', { timeoutMs: 120 }), null)
  assert.ok(Date.now() - started < 1500)

  process.env.PATH = plain
  // Windows also looks where Git is usually installed.
  process.env.ProgramFiles = plain
  assert.equal(await capture(repo, 'refs/shikaki/turns/1/1/before'), null)
  restore()

  // Failing capture hooks must never fail a run or lose the assistant reply.
  const s = open(':memory:')
  t.after(() => s.db.close())
  const sid = Number(s.project(plain))
  const r1 = runner(s, () => undefined, {
    turn: async () => {
      throw Error('before capture exploded')
    },
    execute: async ({ emit }) => {
      emit('reply one')
      return {}
    }
  })
  r1.enqueue(sid, 'hello 1')
  await waitIdle(r1.active)
  assert.equal(s.history(sid).at(-1)?.body, 'reply one')
  assert.equal(s.get<{ state: string }>('select state from tasks order by id desc limit 1').state, 'done')

  const r2 = runner(s, () => undefined, {
    turn: async () => async () => {
      throw Error('after capture exploded')
    },
    execute: async ({ emit }) => {
      emit('reply two')
      return {}
    }
  })
  r2.enqueue(sid, 'hello 2')
  await waitIdle(r2.active)
  assert.equal(s.history(sid).at(-1)?.body, 'reply two')
  assert.equal(s.get<{ state: string }>('select state from tasks order by id desc limit 1').state, 'done')
})

test('runner captures on success/abort/failure, skips tutorial/untrusted/no-op, preserves queue order', async (t) => {
  const root = makeTemp(t, 'turns-runner-')
  initRepo(root)
  const s = open(':memory:')
  t.after(() => s.db.close())
  const sid = Number(s.project(root))
  let activeMap = new Map<number, AbortController>()
  const svc = turns({ s, active: () => activeMap })

  // Untrusted folder: no turn recorded.
  const rUntrusted = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ emit }) => {
      fs.writeFileSync(path.join(root, 'a.txt'), 'untrusted edit\n')
      emit('done')
      return {}
    }
  })
  activeMap = rUntrusted.active
  rUntrusted.enqueue(sid, 'untrusted req')
  await waitIdle(rUntrusted.active)
  assert.equal(svc.list(sid).length, 0)
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\n')

  // Trust folder now.
  approve(s, root)

  // Tutorial run: no turn recorded.
  s.set('tutorial:' + sid, { sid, kind: 'read', evidence: 'a.txt', file: '', provider: 'local' })
  rUntrusted.enqueue(sid, 'tutorial req')
  await waitIdle(rUntrusted.active)
  assert.equal(svc.list(sid).length, 0)
  s.set('tutorial:' + sid, null)

  // No-op run: no turn kept and refs cleaned up.
  const rNoop = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ emit }) => {
      emit('no edits')
      return {}
    }
  })
  activeMap = rNoop.active
  rNoop.enqueue(sid, 'noop req')
  await waitIdle(rNoop.active)
  assert.equal(svc.list(sid).length, 0)
  assert.equal(git(root, 'for-each-ref', 'refs/shikaki/turns').trim(), '')

  // Abort run: partial edits ARE captured.
  const rAbort = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ signal }) => {
      fs.writeFileSync(path.join(root, 'a.txt'), 'partial before abort\n')
      rAbort.active.get(sid)?.abort()
      signal.throwIfAborted()
      return {}
    }
  })
  activeMap = rAbort.active
  rAbort.enqueue(sid, 'abort req')
  await waitIdle(rAbort.active)
  assert.equal(svc.list(sid).length, 1)
  assert.equal(svc.list(sid)[0].files[0].file, 'a.txt')

  // Failure run: edits before failure ARE captured.
  const rFail = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async () => {
      fs.writeFileSync(path.join(root, 'a.txt'), 'partial before fail\n')
      throw Error('boom')
    }
  })
  activeMap = rFail.active
  rFail.enqueue(sid, 'fail req')
  await waitIdle(rFail.active)
  assert.equal(svc.list(sid).length, 2)

  // Queue order: second queued request starts ONLY after the first after-capture completes.
  const order: string[] = []
  let reqCount = 0
  const rQueue = runner(s, () => undefined, {
    turn: async (thread, msg) => {
      const n = ++reqCount
      order.push(`before:${n}`)
      const after = await svc.begin(thread, msg)
      return async () => {
        if (n === 1) await new Promise((r) => setTimeout(r, 120))
        await after()
        order.push(`after:${n}`)
      }
    },
    execute: async ({ body, emit }) => {
      order.push(`exec:${body}`)
      fs.writeFileSync(path.join(root, 'a.txt'), body + '\n')
      emit('ok')
      return {}
    }
  })
  activeMap = rQueue.active
  rQueue.enqueue(sid, 'q1')
  rQueue.enqueue(sid, 'q2')
  await waitIdle(rQueue.active)
  assert.deepEqual(order, ['before:1', 'exec:q1', 'after:1', 'before:2', 'exec:q2', 'after:2'])
})

test('overlap flag marks shared: true for concurrent runs in the same git worktree', async (t) => {
  const home = makeTemp(t, 'turns-overlap-')
  const root = path.join(home, 'main')
  fs.mkdirSync(root)
  initRepo(root)
  const sub = path.join(root, 'sub')
  fs.mkdirSync(sub)
  const linked = path.join(home, 'linked')
  git(root, 'worktree', 'add', '-q', '-b', 'linked', linked)

  const s = open(':memory:')
  t.after(() => s.db.close())
  const sid1 = Number(s.project(root))
  const sid2 = Number(s.project(sub))
  const sidLinked = Number(s.project(linked))
  approve(s, root)
  approve(s, sub)
  approve(s, linked)

  let activeMap = new Map<number, AbortController>()
  const svc = turns({ s, active: () => activeMap })
  let bothEntered!: () => void
  let entered = 0
  const gate = new Promise<void>((resolve) => {
    bothEntered = resolve
  })

  const r = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ thread, emit }) => {
      if (thread.id === sid1 || thread.id === sid2) {
        entered++
        if (entered === 2) bothEntered()
        await gate
        fs.writeFileSync(path.join(thread.root, `f-${thread.id}.txt`), `by ${thread.id}\n`)
      } else {
        fs.writeFileSync(path.join(thread.root, 'linked.txt'), 'solo\n')
      }
      emit('ok')
      return {}
    }
  })
  activeMap = r.active
  r.enqueue(sid1, 'r1')
  r.enqueue(sid2, 'r2')
  r.enqueue(sidLinked, 'r3')
  await waitIdle(r.active)

  const t1 = svc.list(sid1)
  const t2 = svc.list(sid2)
  const t3 = svc.list(sidLinked)
  assert.equal(t1.length, 1)
  assert.equal(t2.length, 1)
  assert.equal(t3.length, 1)
  assert.equal(t1[0].shared, true)
  assert.equal(t2[0].shared, true)
  assert.equal(t3[0].shared, false)

  // A subsequent sequential run in root is not shared.
  const rSeq = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ emit }) => {
      fs.writeFileSync(path.join(root, 'seq.txt'), 'alone\n')
      emit('ok')
      return {}
    }
  })
  activeMap = rSeq.active
  rSeq.enqueue(sid1, 'seq')
  await waitIdle(rSeq.active)
  assert.equal(svc.list(sid1).at(-1)?.shared, false)
})

test('linked worktree turns and treeRemove drops its turn refs', async (t) => {
  const home = makeTemp(t, 'turns-wt-')
  const root = path.join(home, 'demo')
  fs.mkdirSync(root)
  initRepo(root)
  const s = open(':memory:')
  t.after(() => s.db.close())
  s.db.exec('create table jobs(id integer primary key,sid integer,paused integer)')
  s.project(root)
  approve(s, root)

  const wtActions = worktrees({
    s,
    r: {
      active: new Map(),
      started: new Map(),
      questions: new Map(),
      enqueue: () => undefined,
      hold: () => undefined,
      resume: () => undefined,
      follow: () => undefined,
      wake: () => undefined,
      insert: () => undefined,
      busy: () => false,
      leave: async () => undefined,
      hurry: async () => undefined,
      withdraw: async () => false,
      stop: () => undefined,
      release: () => undefined,
      steers: () => false,
      steered: new Map()
    },
    prepare: async () => undefined,
    providers: () => ['local'],
    terminals: { of: () => 0, close: () => undefined }
  })
  const wtCall = async <K extends keyof typeof wtActions>(k: K, args: unknown) =>
    (wtActions[k][1] as (p: unknown) => Promise<unknown>)(wtActions[k][0].strict().parse(args))

  const [wtSid] = (await wtCall('startTree', {
    project: 1,
    branch: 'feat-turns',
    base: 'main',
    access: 'edit',
    agents: [{ provider: 'local', model: '', effort: '' }]
  })) as number[]
  const wtThread = s.thread(wtSid)

  let activeMap = new Map<number, AbortController>()
  const svc = turns({ s, active: () => activeMap })
  const r = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ emit }) => {
      fs.writeFileSync(path.join(wtThread.root, 'wt.txt'), 'hello\n')
      emit('ok')
      return {}
    }
  })
  activeMap = r.active
  r.enqueue(wtSid, 'edit in worktree')
  await waitIdle(r.active)

  const wtTurns = svc.list(wtSid)
  assert.equal(wtTurns.length, 1)
  assert.match(git(root, 'for-each-ref', `refs/shikaki/turns/${wtSid}`), /before/)
  assert.match(git(root, 'for-each-ref', `refs/shikaki/turns/${wtSid}`), /after/)

  const review = (await wtCall('treeReview', { project: wtThread.project })) as { token: string }
  assert.equal(
    await wtCall('treeRemove', { project: wtThread.project, token: review.token, discard: true }),
    true
  )
  assert.equal(svc.list(wtSid).length, 0)
  assert.equal(git(root, 'for-each-ref', `refs/shikaki/turns/${wtSid}`).trim(), '')
})

test('rewindPlan, rewind, undoRewind roundtrip byte-for-byte with modes, symlinks, CRLF, ignored/skipped files and turnPatch', async (t) => {
  const root = makeTemp(t, 'turns-rewind-')
  initRepo(root, false)
  fs.writeFileSync(path.join(root, '.gitignore'), 'ignored.log\n')
  fs.writeFileSync(path.join(root, '.gitattributes'), '*.crlf text eol=crlf\n')
  fs.writeFileSync(path.join(root, 'keep.txt'), 'same\n')
  fs.writeFileSync(path.join(root, 'mod.txt'), 'v0\n')
  fs.writeFileSync(path.join(root, 'exec.sh'), '#!/bin/sh\necho v0\n', { mode: 0o644 })
  fs.writeFileSync(path.join(root, 'del.txt'), 'to be deleted\n')
  fs.mkdirSync(path.join(root, 'nested'))
  fs.writeFileSync(path.join(root, 'nested/gone.txt'), 'nested\n')
  fs.writeFileSync(path.join(root, 'win.crlf'), 'line1\r\nline2\r\n')
  fs.writeFileSync(path.join(root, 'sym'), 'regular before\n')
  fs.writeFileSync(path.join(root, 'rename-old.txt'), 'alpha\nbeta\ngamma\ndelta\n')
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'base')

  fs.writeFileSync(path.join(root, 'ignored.log'), 'do not touch\n')
  const hugePath = path.join(root, 'huge.bin')
  fs.writeFileSync(hugePath, Buffer.alloc(5 * 1024 * 1024 + 512, 0x7a))

  const s = open(':memory:')
  t.after(() => s.db.close())
  const sid = Number(s.project(root))
  approve(s, root)
  const active = new Map<number, AbortController>()
  const svc = turns({ s, active: () => active })
  const call = async <K extends keyof typeof svc.actions>(k: K, args: unknown) =>
    (svc.actions[k][1] as (p: unknown) => Promise<unknown>)(svc.actions[k][0].strict().parse(args))

  const r = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ body, emit }) => {
      if (body === 'turn1') {
        fs.writeFileSync(path.join(root, 'mod.txt'), 'v1\n')
        fs.writeFileSync(path.join(root, 'exec.sh'), '#!/bin/sh\necho v1\n')
        if (process.platform !== 'win32') fs.chmodSync(path.join(root, 'exec.sh'), 0o755)
        fs.unlinkSync(path.join(root, 'del.txt'))
        fs.unlinkSync(path.join(root, 'nested/gone.txt'))
        fs.mkdirSync(path.join(root, 'added/sub'), { recursive: true })
        fs.writeFileSync(path.join(root, 'added/sub/new.txt'), 'brand new\n')
        fs.writeFileSync(path.join(root, 'win.crlf'), 'line1\r\nchanged\r\n')
        fs.unlinkSync(path.join(root, 'sym'))
        if (process.platform !== 'win32') fs.symlinkSync('keep.txt', path.join(root, 'sym'))
        else fs.writeFileSync(path.join(root, 'sym'), 'changed sym\n')
        fs.renameSync(path.join(root, 'rename-old.txt'), path.join(root, 'rename-new.txt'))
      } else if (body === 'turn2') {
        fs.writeFileSync(path.join(root, 'mod.txt'), 'v2\n')
        fs.writeFileSync(path.join(root, 't2.txt'), 'from turn2\n')
      }
      emit('ok')
      return {}
    }
  })
  // Bind active map for runner checks
  const svc2 = turns({ s, active: () => r.active })
  const call2 = async <K extends keyof typeof svc2.actions>(k: K, args: unknown) =>
    (svc2.actions[k][1] as (p: unknown) => Promise<unknown>)(svc2.actions[k][0].strict().parse(args))

  r.enqueue(sid, 'turn1')
  r.enqueue(sid, 'turn2')
  await waitIdle(r.active)

  const list: Turn[] = svc2.list(sid)
  assert.equal(list.length, 2)
  assert.ok(list[0].message < list[1].message)
  const renamed = list[0].files.find((f) => f.file === 'rename-new.txt')
  assert.equal(renamed?.code, 'R')
  assert.equal(renamed?.original, 'rename-old.txt')

  // Verify turnPatch works with diffLines (whole turn + single renamed file).
  const fullPatch = (await call2('turnPatch', { sid, message: list[0].message })) as string
  const parsedLines = diffLines(fullPatch)
  assert.ok(parsedLines.some((l) => l.file === 'mod.txt' && l.raw === '+v1'))
  const filePatch = (await call2('turnPatch', {
    sid,
    message: list[0].message,
    file: 'rename-new.txt'
  })) as string
  assert.match(filePatch, /rename from rename-old\.txt/)

  // Hand-edit t2.txt after Turn 2 and advance HEAD with a commit.
  fs.writeFileSync(path.join(root, 't2.txt'), 'hand edited\n')
  git(root, 'commit', '-q', '--allow-empty', '-m', 'user commit')

  const plan = (await call2('rewindPlan', {
    sid,
    message: list[0].message
  })) as import('../shared/model').RewindPlan
  assert.equal(plan.committed, true)
  assert.equal(plan.skipped, 1)
  assert.deepEqual(plan.later, ['t2.txt'])
  const actionMap = new Map(plan.files.map((f) => [f.file, f.action]))
  assert.equal(actionMap.get('mod.txt'), 'restore')
  assert.equal(actionMap.get('exec.sh'), 'restore')
  assert.equal(actionMap.get('win.crlf'), 'restore')
  assert.equal(actionMap.get('sym'), 'restore')
  assert.equal(actionMap.get('del.txt'), 'create')
  assert.equal(actionMap.get('nested/gone.txt'), 'create')
  assert.equal(actionMap.get('rename-old.txt'), 'create')
  assert.equal(actionMap.get('rename-new.txt'), 'delete')
  assert.equal(actionMap.get('added/sub/new.txt'), 'delete')
  assert.equal(actionMap.get('t2.txt'), 'delete')
  assert.equal(actionMap.has('ignored.log'), false)
  assert.equal(actionMap.has('huge.bin'), false)

  const indexBefore = sha256File(path.join(root, '.git/index'))
  const headBefore = git(root, 'rev-parse', 'HEAD').trim()

  const { undo } = (await call2('rewind', { sid, token: plan.token })) as { undo: string }
  assert.ok(undo)
  // Rewind left index, HEAD, ignored and skipped files untouched.
  assert.equal(sha256File(path.join(root, '.git/index')), indexBefore)
  assert.equal(git(root, 'rev-parse', 'HEAD').trim(), headBefore)
  assert.equal(fs.readFileSync(path.join(root, 'ignored.log'), 'utf8'), 'do not touch\n')
  assert.equal(fs.statSync(hugePath).size, 5 * 1024 * 1024 + 512)

  // Working tree matches exact pre-turn1 state.
  assert.equal(fs.readFileSync(path.join(root, 'mod.txt'), 'utf8'), 'v0\n')
  assert.equal(fs.readFileSync(path.join(root, 'del.txt'), 'utf8'), 'to be deleted\n')
  assert.equal(fs.readFileSync(path.join(root, 'nested/gone.txt'), 'utf8'), 'nested\n')
  assert.equal(fs.readFileSync(path.join(root, 'rename-old.txt'), 'utf8'), 'alpha\nbeta\ngamma\ndelta\n')
  assert.equal(fs.readFileSync(path.join(root, 'win.crlf'), 'utf8'), 'line1\r\nline2\r\n')
  assert.equal(fs.existsSync(path.join(root, 'rename-new.txt')), false)
  assert.equal(fs.existsSync(path.join(root, 't2.txt')), false)
  assert.equal(fs.existsSync(path.join(root, 'added')), false)
  assert.equal(fs.existsSync(root), true)
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(root, 'exec.sh')).mode & 0o777, 0o644)
    assert.equal(fs.lstatSync(path.join(root, 'sym')).isSymbolicLink(), false)
    assert.equal(fs.readFileSync(path.join(root, 'sym'), 'utf8'), 'regular before\n')
  }

  // Undo restores the exact pre-rewind state byte-for-byte.
  assert.equal(await call2('undoRewind', { sid, token: undo }), true)
  assert.equal(sha256File(path.join(root, '.git/index')), indexBefore)
  assert.equal(git(root, 'rev-parse', 'HEAD').trim(), headBefore)
  assert.equal(fs.readFileSync(path.join(root, 'mod.txt'), 'utf8'), 'v2\n')
  assert.equal(fs.readFileSync(path.join(root, 't2.txt'), 'utf8'), 'hand edited\n')
  assert.equal(fs.readFileSync(path.join(root, 'added/sub/new.txt'), 'utf8'), 'brand new\n')
  assert.equal(fs.readFileSync(path.join(root, 'win.crlf'), 'utf8'), 'line1\r\nchanged\r\n')
  assert.equal(fs.existsSync(path.join(root, 'del.txt')), false)
  assert.equal(fs.existsSync(path.join(root, 'rename-old.txt')), false)
  assert.equal(fs.existsSync(path.join(root, 'rename-new.txt')), true)
  assert.equal(fs.readFileSync(path.join(root, 'ignored.log'), 'utf8'), 'do not touch\n')
  assert.equal(fs.statSync(hugePath).size, 5 * 1024 * 1024 + 512)
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(root, 'exec.sh')).mode & 0o777, 0o755)
    assert.equal(fs.lstatSync(path.join(root, 'sym')).isSymbolicLink(), true)
    assert.equal(fs.readlinkSync(path.join(root, 'sym')), 'keep.txt')
  }

  // Reusing undo token fails.
  await assert.rejects(call2('undoRewind', { sid, token: undo }), /not found/i)

  // Patch larger than 2 MB throws a clear Error.
  const bigTracked = path.join(root, 'big-text.txt')
  fs.writeFileSync(bigTracked, 'x'.repeat(2 * 1024 * 1024 + 4096) + '\n')
  const rBig = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ emit }) => {
      fs.writeFileSync(bigTracked, 'y'.repeat(2 * 1024 * 1024 + 4096) + '\n')
      emit('ok')
      return {}
    }
  })
  rBig.enqueue(sid, 'big patch')
  await waitIdle(rBig.active)
  const bigTurn = svc.list(sid).at(-1)!
  await assert.rejects(call('turnPatch', { sid, message: bigTurn.message }), /too large/)
})

test('refusal cases, symlink escape on delete, and mid-way failure rollback', async (t) => {
  const home = makeTemp(t, 'turns-refuse-')
  const root = path.join(home, 'repo')
  const outside = path.join(home, 'outside')
  fs.mkdirSync(root)
  fs.mkdirSync(outside)
  initRepo(root)

  const s = open(':memory:')
  t.after(() => s.db.close())
  const sid1 = Number(s.project(root))
  const sid2 = Number(s.create(1, 'local'))
  approve(s, root)

  const active = new Map<number, AbortController>()
  const svc = turns({ s, active: () => active })
  const call = async <K extends keyof typeof svc.actions>(k: K, args: unknown) =>
    (svc.actions[k][1] as (p: unknown) => Promise<unknown>)(svc.actions[k][0].strict().parse(args))

  const r = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ emit }) => {
      fs.writeFileSync(path.join(root, 'a.txt'), 'edited\n')
      fs.mkdirSync(path.join(root, 'd/e'), { recursive: true })
      fs.writeFileSync(path.join(root, 'd/e/f.txt'), 'new\n')
      emit('ok')
      return {}
    }
  })
  r.enqueue(sid1, 'change')
  await waitIdle(r.active)
  const turn = svc.list(sid1)[0]

  // Message belongs to sid1, not sid2.
  await assert.rejects(call('turnPatch', { sid: sid2, message: turn.message }), /Turn not found/)
  await assert.rejects(call('rewindPlan', { sid: sid2, message: turn.message }), /Turn not found/)

  // Plan token is single-use and bound to sid.
  const planWrongSid = (await call('rewindPlan', {
    sid: sid1,
    message: turn.message
  })) as import('../shared/model').RewindPlan
  await assert.rejects(call('rewind', { sid: sid2, token: planWrongSid.token }), /not found/i)

  // Refuses when a run is active in the same worktree.
  active.set(sid2, new AbortController())
  await assert.rejects(call('rewind', { sid: sid1, token: planWrongSid.token }), /active/i)
  active.clear()
  // Token was consumed on attempt -> reusing fails.
  await assert.rejects(call('rewind', { sid: sid1, token: planWrongSid.token }), /not found/i)

  // Refuses when working tree changes after plan.
  const planStale = (await call('rewindPlan', {
    sid: sid1,
    message: turn.message
  })) as import('../shared/model').RewindPlan
  fs.writeFileSync(path.join(root, 'a.txt'), 'drifted\n')
  await assert.rejects(call('rewind', { sid: sid1, token: planStale.token }), /changed/i)

  // Refuses when folder is no longer trusted.
  const planUntrusted = (await call('rewindPlan', {
    sid: sid1,
    message: turn.message
  })) as import('../shared/model').RewindPlan
  s.set('trusted:' + root, '')
  await assert.rejects(call('turnPatch', { sid: sid1, message: turn.message }), /trust/i)
  await assert.rejects(call('rewindPlan', { sid: sid1, message: turn.message }), /trust/i)
  await assert.rejects(call('rewind', { sid: sid1, token: planUntrusted.token }), /trust/i)
  approve(s, root)

  // Refuses undoRewind when tree changed after rewind.
  const planOk = (await call('rewindPlan', {
    sid: sid1,
    message: turn.message
  })) as import('../shared/model').RewindPlan
  const { undo } = (await call('rewind', { sid: sid1, token: planOk.token })) as { undo: string }
  fs.writeFileSync(path.join(root, 'a.txt'), 'edited after rewind\n')
  await assert.rejects(call('undoRewind', { sid: sid1, token: undo }), /changed/i)

  // Symlink escape on delete: never traverse symlinked parent directory out of root.
  const victim = path.join(outside, 'victim.txt')
  fs.writeFileSync(victim, 'precious\n')
  fs.symlinkSync(outside, path.join(root, 'escape'), 'junction')
  assert.throws(() => safeDelete(root, 'escape/victim.txt'), /symlink/i)
  assert.equal(fs.readFileSync(victim, 'utf8'), 'precious\n')
  fs.unlinkSync(path.join(root, 'escape'))

  // Empty parent directories are cleaned up, never root itself.
  fs.mkdirSync(path.join(root, 'p/q'), { recursive: true })
  fs.writeFileSync(path.join(root, 'p/q/temp.txt'), 'x')
  safeDelete(root, 'p/q/temp.txt')
  assert.equal(fs.existsSync(path.join(root, 'p')), false)
  assert.equal(fs.existsSync(root), true)

  // Mid-way rollback: corrupt target commit OID in DB so delete runs, checkout fails, and rollback restores deleted file.
  fs.writeFileSync(path.join(root, 'a.txt'), 'before-fail\n')
  fs.writeFileSync(path.join(root, 'extra.txt'), 'must survive rollback\n')
  const rRoll = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ emit }) => {
      fs.writeFileSync(path.join(root, 'a.txt'), 'after-roll\n')
      fs.writeFileSync(path.join(root, 'extra2.txt'), 'to delete then rollback\n')
      emit('ok')
      return {}
    }
  })
  rRoll.enqueue(sid1, 'roll')
  await waitIdle(rRoll.active)
  const rollTurn = svc.list(sid1).at(-1)!
  const rollPlan = (await call('rewindPlan', {
    sid: sid1,
    message: rollTurn.message
  })) as import('../shared/model').RewindPlan
  // Delete the target blob object so checkout-index fails AFTER extra2.txt is deleted.
  const targetBlob = git(
    root,
    'rev-parse',
    `refs/shikaki/turns/${sid1}/${rollTurn.message}/before:a.txt`
  ).trim()
  const blobFile = path.join(root, '.git/objects', targetBlob.slice(0, 2), targetBlob.slice(2))
  fs.chmodSync(blobFile, 0o600)
  fs.unlinkSync(blobFile)
  await assert.rejects(call('rewind', { sid: sid1, token: rollPlan.token }))
  assert.equal(fs.readFileSync(path.join(root, 'extra2.txt'), 'utf8'), 'to delete then rollback\n')
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'after-roll\n')
})

test('retention prunes >60 turns and >30 days together with refs even when worktree folder is missing', async (t) => {
  const home = makeTemp(t, 'turns-retain-')
  const root = path.join(home, 'main')
  const goneWt = path.join(home, 'gone-wt')
  fs.mkdirSync(root)
  initRepo(root)
  git(root, 'worktree', 'add', '-q', '-b', 'gone', goneWt)
  const commonDir = fs.realpathSync(path.join(root, '.git'))
  const head = git(root, 'rev-parse', 'HEAD').trim()

  const s = open(':memory:')
  t.after(() => s.db.close())
  const sid1 = Number(s.project(root))
  const sid2 = Number(s.project(goneWt))
  const now = Date.now()
  const oldTs = now - 35 * 24 * 60 * 60 * 1000

  // Insert 65 turns for sid1 (first 2 also expired by age).
  for (let i = 1; i <= 65; i++) {
    git(root, 'update-ref', `refs/shikaki/turns/${sid1}/${i}/before`, head)
    git(root, 'update-ref', `refs/shikaki/turns/${sid1}/${i}/after`, head)
    s.run(
      'insert into turns(message,sid,root,repo,before,after,head,shared,files,more,created) values(?,?,?,?,?,?,?,?,?,?,?)',
      i,
      sid1,
      root,
      commonDir,
      head,
      head,
      head,
      0,
      '[{"file":"a.txt","code":"M","added":1,"removed":0}]',
      0,
      i <= 2 ? oldTs : now - (66 - i) * 1000
    )
  }

  // Insert an expired turn for goneWt, then remove goneWt folder from disk.
  git(root, 'update-ref', `refs/shikaki/turns/${sid2}/900/before`, head)
  git(root, 'update-ref', `refs/shikaki/turns/${sid2}/900/after`, head)
  s.run(
    'insert into turns(message,sid,root,repo,before,after,head,shared,files,more,created) values(?,?,?,?,?,?,?,?,?,?,?)',
    900,
    sid2,
    goneWt,
    commonDir,
    head,
    head,
    head,
    0,
    '[{"file":"a.txt","code":"M","added":1,"removed":0}]',
    0,
    oldTs
  )
  fs.rmSync(goneWt, { recursive: true, force: true })

  const svc = turns({ s, active: () => new Map() })
  await svc.prune(undefined, now)

  const remaining1 = svc.list(sid1)
  assert.equal(remaining1.length, 60)
  assert.equal(remaining1[0].message, 6)
  assert.equal(remaining1.at(-1)?.message, 65)
  assert.equal(svc.list(sid2).length, 0)

  const refs = git(root, 'for-each-ref', '--format=%(refname)', 'refs/shikaki/turns')
    .trim()
    .split('\n')
    .filter(Boolean)
  assert.equal(refs.length, 120)
  assert.ok(!refs.includes(`refs/shikaki/turns/${sid1}/1/before`))
  assert.ok(!refs.includes(`refs/shikaki/turns/${sid1}/5/after`))
  assert.ok(!refs.includes(`refs/shikaki/turns/${sid2}/900/before`))
  assert.ok(refs.includes(`refs/shikaki/turns/${sid1}/6/before`))
  assert.ok(refs.includes(`refs/shikaki/turns/${sid1}/65/after`))
})

test('migration upgrades old database without turns table and recovery works with and without copy_turns', (t) => {
  const dir = makeTemp(t, 'turns-migrate-')
  const oldFile = path.join(dir, 'old.db')
  const raw = new DatabaseSync(oldFile)
  raw.exec(`
    CREATE TABLE settings(k TEXT PRIMARY KEY,v TEXT);
    CREATE TABLE projects(id INTEGER PRIMARY KEY,root TEXT UNIQUE NOT NULL);
    CREATE TABLE threads(id INTEGER PRIMARY KEY,project INTEGER REFERENCES projects(id),title TEXT,provider TEXT,model TEXT DEFAULT '',effort TEXT DEFAULT '',remote TEXT,updated INTEGER);
    CREATE TABLE messages(id INTEGER PRIMARY KEY,sid INTEGER REFERENCES threads(id),role TEXT,body TEXT,created INTEGER);
    CREATE TABLE tasks(id INTEGER PRIMARY KEY,sid INTEGER REFERENCES threads(id),body TEXT,files TEXT,state TEXT,job INTEGER,slot INTEGER,attempt INTEGER DEFAULT 0,ready INTEGER DEFAULT 0,unique(job,slot,attempt));
    INSERT INTO projects(id,root) VALUES(1,'/tmp/demo');
    INSERT INTO threads(id,project,title,provider,updated) VALUES(1,1,'Old','local',1000);
    INSERT INTO messages(id,sid,role,body,created) VALUES(1,1,'user','hi',1000);
  `)
  raw.close()

  // Opening an old DB creates the turns table and preserves existing data.
  const upgraded = open(oldFile)
  const cols = upgraded.all<{ name: string }>('pragma table_info(turns)').map((c) => c.name)
  assert.ok(cols.includes('message') && cols.includes('files') && cols.includes('more'))
  assert.equal(upgraded.history(1)[0].body, 'hi')
  upgraded.db.close()

  // Recovery from an older rescue DB without copy_turns succeeds.
  const fileA = path.join(dir, 'a.db')
  const { s: sA } = recover(fileA)
  jobs(sA)
  sA.db.exec('create table outbox(id text primary key,org text,event text)')
  mirror(sA, fileA)
  sA.project(dir)
  sA.add(1, 'user', 'preserved')
  sA.db.exec('drop table rescue.copy_turns')
  sA.db.close()
  fs.writeFileSync(fileA, 'corrupted')
  const resA = recover(fileA)
  assert.equal(resA.recovered, true)
  assert.equal(resA.s.history(1)[0].body, 'preserved')
  assert.equal(resA.s.all('select * from turns').length, 0)
  resA.s.db.close()

  // Recovery from a current rescue DB restores turns rows.
  const fileB = path.join(dir, 'b.db')
  const { s: sB } = recover(fileB)
  jobs(sB)
  sB.db.exec('create table outbox(id text primary key,org text,event text)')
  mirror(sB, fileB)
  sB.project(dir)
  sB.run(
    'insert into turns(message,sid,root,repo,before,after,head,shared,files,more,created) values(?,?,?,?,?,?,?,?,?,?,?)',
    42,
    1,
    dir,
    dir + '/.git',
    'aaa',
    'bbb',
    'ccc',
    1,
    '[{"file":"x.ts","code":"M","added":2,"removed":1}]',
    3,
    123456
  )
  sB.db.close()
  fs.writeFileSync(fileB, 'corrupted')
  const resB = recover(fileB)
  assert.equal(resB.recovered, true)
  const restored = resB.s.get<{ message: number; more: number; shared: number }>(
    'select message,more,shared from turns where message=42'
  )
  assert.deepEqual({ ...restored }, { message: 42, more: 3, shared: 1 })
  resB.s.db.close()
})

test('subfolder rewind and undo leave parent files untouched and >400 files records more count', async (t) => {
  const root = makeTemp(t, 'turns-subrewind-')
  initRepo(root)
  const sub = path.join(root, 'sub')
  fs.mkdirSync(sub)
  fs.writeFileSync(path.join(sub, 'item.txt'), 'before\n')
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'add sub')

  const s = open(':memory:')
  t.after(() => s.db.close())
  const sid = Number(s.project(sub))
  approve(s, sub)

  let activeMap = new Map<number, AbortController>()
  const svc = turns({ s, active: () => activeMap })
  const call = async <K extends keyof typeof svc.actions>(k: K, args: unknown) =>
    (svc.actions[k][1] as (p: unknown) => Promise<unknown>)(svc.actions[k][0].strict().parse(args))

  const r = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ body, emit }) => {
      if (body === 'sub-edit') {
        fs.writeFileSync(path.join(sub, 'item.txt'), 'after\n')
        fs.writeFileSync(path.join(sub, 'added.txt'), 'new\n')
        fs.writeFileSync(path.join(root, 'a.txt'), 'parent changed\n')
      } else if (body === 'many') {
        const bulk = path.join(sub, 'bulk')
        fs.mkdirSync(bulk, { recursive: true })
        for (let i = 0; i < 405; i++) fs.writeFileSync(path.join(bulk, `f-${i}.txt`), `${i}\n`)
      }
      emit('ok')
      return {}
    }
  })
  activeMap = r.active
  r.enqueue(sid, 'sub-edit')
  await waitIdle(r.active)

  const turn = svc.list(sid)[0]
  assert.deepEqual(turn.files.map((f) => f.file).sort(), ['added.txt', 'item.txt'])

  const plan = (await call('rewindPlan', {
    sid,
    message: turn.message
  })) as import('../shared/model').RewindPlan
  const { undo } = (await call('rewind', { sid, token: plan.token })) as { undo: string }
  assert.equal(fs.readFileSync(path.join(sub, 'item.txt'), 'utf8'), 'before\n')
  assert.equal(fs.existsSync(path.join(sub, 'added.txt')), false)
  // Parent file outside subfolder root must remain untouched.
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'parent changed\n')

  assert.equal(await call('undoRewind', { sid, token: undo }), true)
  assert.equal(fs.readFileSync(path.join(sub, 'item.txt'), 'utf8'), 'after\n')
  assert.equal(fs.readFileSync(path.join(sub, 'added.txt'), 'utf8'), 'new\n')
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'parent changed\n')

  r.enqueue(sid, 'many')
  await waitIdle(r.active)
  const manyTurn = svc.list(sid).at(-1)!
  assert.equal(manyTurn.files.length, 400)
  assert.equal(manyTurn.more, 5)
})

test('close() abandons in-flight capture cleanly for fast quit', async (t) => {
  const home = makeTemp(t, 'turns-quit-')
  const root = path.join(home, 'repo')
  fs.mkdirSync(root)
  initRepo(root)
  const s = open(':memory:')
  t.after(() => s.db.close())
  const sid = Number(s.project(root))
  approve(s, root)

  const svc = turns({ s, active: () => new Map() })
  const bin = path.join(home, 'bin')
  native(path.join(bin, 'git'), `#!${process.execPath}\nsetTimeout(() => {}, 5000)\n`)
  const oldPath = process.env.PATH
  t.after(() => {
    process.env.PATH = oldPath
  })
  process.env.PATH = bin

  const started = Date.now()
  const promise = svc.begin(s.thread(sid), 1)
  setTimeout(() => svc.close(), 80)
  const after = await promise
  await after()
  assert.ok(Date.now() - started < 1200)
})

test('a restore never clears a folder, waits out new runs and expires unused references', async (t) => {
  const root = makeTemp(t, 'turns-folder-')
  initRepo(root)
  fs.writeFileSync(path.join(root, '.gitignore'), '*.secret\n')
  fs.writeFileSync(path.join(root, 'config'), 'a file\n')
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'config')
  const s = open(':memory:')
  t.after(() => s.db.close())
  const sid = Number(s.project(root))
  approve(s, root)
  let edit = () => {
    fs.rmSync(path.join(root, 'config'))
    fs.mkdirSync(path.join(root, 'config'))
    fs.writeFileSync(path.join(root, 'config/keys.secret'), 'do not lose me')
  }
  const seen: string[] = []
  const active = new Map<number, AbortController>()
  const svc = turns({ s, active: () => active })
  const call = async <K extends keyof typeof svc.actions>(k: K, args: unknown) =>
    (svc.actions[k][1] as (p: unknown) => Promise<unknown>)(svc.actions[k][0].strict().parse(args))
  const r = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ emit }) => {
      seen.push(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'))
      edit()
      emit('ok')
      return {}
    }
  })
  const plan = async (at: number) =>
    (await call('rewindPlan', {
      sid,
      message: svc.list(sid).at(at)!.message
    })) as import('../shared/model').RewindPlan

  r.enqueue(sid, 'replace the file by a folder')
  await waitIdle(r.active)
  await assert.rejects(call('rewind', { sid, token: (await plan(0)).token }), /folder is in the way/i)
  assert.equal(fs.readFileSync(path.join(root, 'config/keys.secret'), 'utf8'), 'do not lose me')

  edit = () => fs.writeFileSync(path.join(root, 'a.txt'), 'two\n')
  r.enqueue(sid, 'edit')
  await waitIdle(r.active)
  const { token } = await plan(-1)
  const restore = call('rewind', { sid, token })
  // The next request starts while files are being put back, and must see the finished result.
  r.enqueue(sid, 'edit again')
  const { undo } = (await restore) as { undo: string }
  await waitIdle(r.active)
  assert.deepEqual(seen, ['one\n', 'one\n', 'one\n'])

  const repo = path.join(root, '.git')
  const refs = () => git(root, 'for-each-ref', '--format=%(refname)', 'refs/shikaki/undo/')
  await dropOldRefs(repo)
  assert.match(refs(), new RegExp(undo))
  await dropOldRefs(repo, undefined, Date.now() + 2 * 86_400_000)
  assert.equal(refs(), '')
  assert.match(git(root, 'for-each-ref', '--format=%(refname)', 'refs/shikaki/turns/'), /before/)
})

test('a rewind gives back the ends of lines that each file had, also below long folders', async (t) => {
  const root = makeTemp(t, 'turns-ends-')
  initRepo(root)
  // What the installer of Git for Windows chooses. Git then writes every text with CRLF.
  git(root, 'config', 'core.autocrlf', 'true')
  const sub = path.join(root, 'sub')
  const long = path.join(...Array.from({ length: 6 }, (_, i) => String(i).repeat(50)), 'long 長い.txt')
  const files = ['run.sh', 'windows.txt', 'mixed.txt', 'later.sh', long]
  for (const [round, folder] of [sub, root].entries()) {
    const write = (file: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true })
      fs.writeFileSync(path.join(folder, file), text)
    }
    const bytes = () => files.map((file) => fs.readFileSync(path.join(folder, file), 'utf8'))
    write('run.sh', '#!/bin/sh\necho one\n')
    write('windows.txt', 'one\r\ntwo\r\n')
    write('mixed.txt', 'one\r\ntwo\n')
    write('later.sh', 'one\ntwo\n')
    write(long, 'one\ntwo\nthree\n')
    const s = open(':memory:')
    t.after(() => s.db.close())
    const sid = Number(s.project(folder))
    approve(s, folder)
    const svc = turns({ s, active: () => new Map() })
    const call = async (k: 'rewindPlan' | 'rewind' | 'undoRewind', args: unknown) =>
      (svc.actions[k][1] as (p: unknown) => Promise<unknown>)(svc.actions[k][0].strict().parse(args))
    const start = bytes()
    const first = await svc.begin(s.thread(sid), 10 * round + 1)
    write('run.sh', '#!/bin/sh\necho two\n')
    write('windows.txt', 'one\r\n')
    fs.rmSync(path.join(folder, 'mixed.txt'))
    write(long, 'other\n')
    await first()
    const second = await svc.begin(s.thread(sid), 10 * round + 2)
    write('run.sh', '#!/bin/sh\r\necho three\r\n')
    write('mixed.txt', 'new\n')
    write('later.sh', 'two\n')
    await second()
    assert.equal(svc.list(sid).length, 2)
    const end = bytes()
    const plan = (await call('rewindPlan', { sid, message: 10 * round + 1 })) as { token: string }
    const { undo } = (await call('rewind', { sid, token: plan.token })) as { undo: string }
    const back = bytes()
    // Git keeps no mark of where a file mixed both.
    back[2] = start[2]
    assert.deepEqual(back, start)
    await call('undoRewind', { sid, token: undo })
    assert.deepEqual(bytes(), end)
  }
})

test('a rewind leaves files alone that Git began to ignore', async (t) => {
  const root = makeTemp(t, 'turns-ignored-')
  initRepo(root)
  const env = path.join(root, '.env')
  const big = path.join(root, 'notes.txt')
  const s = open(':memory:')
  t.after(() => s.db.close())
  const sid = Number(s.project(root))
  approve(s, root)
  const active = new Map<number, AbortController>()
  const svc = turns({ s, active: () => active })
  const call = async <K extends keyof typeof svc.actions>(k: K, args: unknown) =>
    (svc.actions[k][1] as (p: unknown) => Promise<unknown>)(svc.actions[k][0].strict().parse(args))
  const r = runner(s, () => undefined, {
    turn: svc.begin,
    execute: async ({ emit }) => {
      fs.writeFileSync(path.join(root, '.gitignore'), '.env\n')
      fs.writeFileSync(path.join(root, 'made.txt'), 'made')
      emit('ok')
      return {}
    }
  })
  fs.writeFileSync(env, 'KEY=old')
  fs.writeFileSync(big, 'small')
  r.enqueue(sid, 'ignore it')
  await waitIdle(r.active)
  fs.writeFileSync(env, 'KEY=mine')
  const grown = Buffer.alloc(6 * 1024 * 1024, 'x')
  fs.writeFileSync(big, grown)

  const plan = (await call('rewindPlan', {
    sid,
    message: svc.list(sid)[0].message
  })) as import('../shared/model').RewindPlan
  assert.deepEqual(plan.files.map((f) => f.file).sort(), ['.gitignore', 'made.txt'])
  assert.ok(plan.skipped >= 2)
  const { undo } = (await call('rewind', { sid, token: plan.token })) as { undo: string }
  assert.equal(fs.existsSync(path.join(root, 'made.txt')), false)
  assert.equal(fs.readFileSync(env, 'utf8'), 'KEY=mine')
  assert.ok(fs.readFileSync(big).equals(grown))
  assert.equal(await call('undoRewind', { sid, token: undo }), true)
  assert.equal(fs.readFileSync(path.join(root, 'made.txt'), 'utf8'), 'made')
  assert.equal(fs.readFileSync(env, 'utf8'), 'KEY=mine')
  assert.ok(fs.readFileSync(big).equals(grown))
})
