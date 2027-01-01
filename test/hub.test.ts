const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { hubItem, issueBranch, originKey } = require('../dist/shared/hub.js') as typeof import('../shared/hub')
const { trouble, remoteOf } = require('../dist/main/git/hub.js') as typeof import('../main/git/hub')
const { worktrees } = require('../dist/main/git/worktrees.js')
const { inspectFolder } = require('../dist/main/storage/trust.js')
const { open } = require('../dist/main/storage/store')
const { ghDouble } = require('./ghDouble.ts')

const windows = process.platform === 'win32'
const web = 'https://example.org/acme/orbit/'
const row = { number: 7, title: 'Round hours', url: web + 'pull/7', updatedAt: '2026-12-01T10:00:00Z' }

test('a list keeps what can be read and says what the checks and the reviewers think', () => {
  const seen = hubItem.parse({
    ...row,
    author: { login: 'mika' },
    labels: [{ name: 'bug' }],
    headRefName: 'half-hours',
    baseRefName: 'main',
    isDraft: true,
    reviewDecision: 'CHANGES_REQUESTED',
    statusCheckRollup: [{ conclusion: 'SUCCESS' }, { state: 'PENDING' }]
  })
  assert.deepEqual(
    [seen.author, seen.labels, seen.draft, seen.decision, seen.checks, seen.updated > 0],
    ['mika', ['bug'], true, 'changes', 'running', true]
  )
  assert.deepEqual([hubItem.parse(row).checks, hubItem.parse({ ...row, author: null }).author], ['', ''])
  for (const wrong of [{ url: 'javascript:alert(1)' }, { url: 'http://example.org' }, { number: -1 }])
    assert.equal(hubItem.safeParse({ ...row, ...wrong }).success, false)
})

test('troubles with gh lead to different answers', () => {
  assert.equal(trouble('no git remotes found'), 'noRemote')
  const host = 'none of the git remotes configured for this repository point to a known GitHub host.'
  assert.equal(trouble(host), 'noRemote')
  assert.equal(trouble('spawn gh ENOENT'), 'noProgram')
  assert.equal(trouble('To get started with GitHub CLI, please run:  gh auth login'), 'signedOut')
  assert.equal(trouble("the 'acme/orbit' repository has disabled issues"), 'off')
  assert.equal(trouble('HTTP 502'), 'failed')
})

test('an issue names its branch even when the title is written in another script', () => {
  assert.equal(issueBranch(12, 'Fix: hours are wrong!'), 'issue-12-fix-hours-are-wrong')
  assert.equal(issueBranch(12, '時間の丸めがずれる'), 'issue-12')
})

function setup(t: import('node:test').TestContext) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hub-')))
  const at = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim()
  const root = path.join(home, 'demo')
  const far = path.join(home, 'acme', 'orbit.git')
  fs.mkdirSync(root)
  fs.mkdirSync(far, { recursive: true })
  at(far, 'init', '-q', '--bare')
  at(root, 'init', '-qb', 'main')
  fs.writeFileSync(root + '/a.txt', 'one\n')
  at(root, 'add', '.')
  at(root, 'commit', '-qm', 'base')
  at(root, 'remote', 'add', 'other', path.join(home, 'elsewhere', 'orbit.git'))
  at(root, 'remote', 'add', 'origin', far)
  at(root, 'push', '-q', 'origin', 'main')
  // Someone else's change.
  at(root, 'switch', '-qc', 'half-hours')
  fs.writeFileSync(root + '/a.txt', 'two\n')
  at(root, 'add', '.')
  at(root, 'commit', '-qm', 'change')
  const sha = at(root, 'rev-parse', 'HEAD')
  at(root, 'push', '-q', 'origin', 'half-hours', 'HEAD:refs/pull/7/head', 'HEAD:refs/pull/8/head')
  at(root, 'switch', '-q', 'main')
  at(root, 'branch', '-qD', 'half-hours')
  at(root, 'update-ref', '-d', 'refs/remotes/origin/half-hours')
  // Hooks of a repository often install dependencies, which runs scripts of whatever is checked out.
  const mark = path.join(home, 'hook-ran')
  const hook = '#!/bin/sh\ntouch ' + mark + '\n'
  fs.writeFileSync(root + '/.git/hooks/post-checkout', hook, { mode: 0o755 })
  const detail = {
    number: 7,
    title: 'Round hours',
    url: web + 'pull/7',
    author: { login: 'mika' },
    body: 'Please look',
    state: 'OPEN',
    headRefOid: sha,
    headRefName: 'half-hours',
    baseRefName: 'main',
    isCrossRepository: false
  }
  const bin = path.join(home, 'bin')
  const gh = ghDouble(bin, {
    reviews: [row, { broken: true }],
    'pr view 7': detail,
    'pr view 8': { ...detail, number: 8, isCrossRepository: true, headRefName: 'main' }
  })
  const before = process.env.PATH
  process.env.PATH = bin + path.delimiter + before
  const s = open(':memory:')
  s.db.exec('create table jobs(id integer primary key,sid integer,paused integer)')
  t.after(() => {
    process.env.PATH = before
    s.db.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  s.project(root)
  require('./fixtureTrust.ts')(s, root)
  s.run("update threads set provider='claude'")
  const actions = worktrees({
    s,
    r: { enqueue: () => assert.fail('Nothing is sent'), busy: () => false, leave: async () => undefined },
    providers: () => ['codex', 'claude', 'local'],
    prepare: async () => assert.fail('Nothing is prepared'),
    terminals: { of: () => 0, close: () => undefined }
  } as never)
  const call = async (key: string, args: object) =>
    actions[key][1](actions[key][0].strict().parse({ project: 1, ...args }))
  return { s, root, at, sha, mark, gh, call, home }
}

test('lists come from gh, and say why there are none', { skip: windows }, async (t) => {
  const { call, gh, root, at } = setup(t)
  const answer = await call('hub', { list: 'reviews' })
  assert.deepEqual([answer.state, answer.items.length, answer.items[0].number], ['ok', 1, 7])
  assert.ok(gh.asked().at(-1).includes('review-requested:@me'))
  assert.equal((await call('hub', { list: 'issues' })).state, 'failed')
  gh.say({ fail: 'please run:  gh auth login' })
  assert.deepEqual(await call('hub', { list: 'mine' }), {
    state: 'signedOut',
    items: [],
    detail: 'please run:  gh auth login'
  })
  const count = gh.asked().length
  at(root, 'remote', 'remove', 'origin')
  at(root, 'remote', 'remove', 'other')
  assert.equal((await call('hub', { list: 'mine' })).state, 'noRemote')
  assert.equal(gh.asked().length, count)
})

test(
  'a pull request opens unread, untrusted and at the commit that was shown',
  { skip: windows },
  async (t) => {
    const { call, s, at, root, sha, mark } = setup(t)
    assert.equal(await remoteOf(root, web + 'pull/7'), 'origin')
    await assert.rejects(remoteOf(root, 'https://example.org/acme/other/pull/1'), /No remote/)
    await assert.rejects(call('openPull', { number: 7, sha: 'a'.repeat(40) }), /changed/)
    assert.equal(at(root, 'worktree', 'list').split('\n').length, 1)

    const { sid, already } = await call('openPull', { number: 7, sha, draft: 'Look at it' })
    const { root: folder, provider, title } = s.thread(sid)
    assert.deepEqual([already, provider, title], [false, 'claude', '#7 Round hours'])
    assert.equal(at(folder, 'rev-parse', 'HEAD'), sha)
    assert.equal(at(folder, 'rev-parse', '--abbrev-ref', '@{upstream}'), 'origin/half-hours')
    assert.equal(inspectFolder(s, folder).accepted, false)
    assert.equal(fs.existsSync(mark), false)
    assert.equal(at(root, 'for-each-ref', 'refs/shikaki'), '')
    assert.deepEqual(
      [s.read('edits:' + sid + ':claude'), s.read('edits:' + sid + ':codex')],
      ['read', 'read']
    )
    assert.equal(s.read('draft:' + sid, ''), 'Look at it')
    assert.equal(s.read(originKey(sid)).kind, 'pull')
    // A second time leads to the same folder.
    assert.deepEqual(await call('openPull', { number: 7, sha }), { sid, already: true })

    // The branch of a fork may be named like one of ours, so it gets a name of its own.
    const fork = await call('openPull', { number: 8, sha })
    const other = s.thread(fork.sid).root
    assert.equal(at(other, 'branch', '--show-current'), 'pr-8')
    assert.equal(at(root, 'config', 'branch.pr-8.merge'), 'refs/pull/8/head')
    assert.equal(fs.readFileSync(root + '/a.txt', 'utf8'), 'one\n')
  }
)
