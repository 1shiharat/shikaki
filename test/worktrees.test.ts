const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict'),
  { execFileSync, spawn } = require('node:child_process') as typeof import('node:child_process'),
  fs = require('node:fs'),
  path = require('node:path')
const { worktrees } = require('../dist/main/git/worktrees.js')
const { review, parseCounts } = require('../dist/main/git/git.js')
const { parseBranch } = require('../dist/main/git/status.js')
const { open } = require('../dist/main/storage/store')
const { native } = require('./fixtures.ts') as {
  native: (file: string, text: string) => string
}

function setup(t: import('node:test').TestContext) {
  const home = fs.realpathSync(
    fs.mkdtempSync(path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'trees-'))
  )
  const root = path.join(home, 'demo')
  fs.mkdirSync(root)
  const at = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  at(root, 'init', '-qb', 'main')
  at(root, 'config', 'user.email', 'test@example.invalid')
  at(root, 'config', 'user.name', 'Test')
  fs.writeFileSync(root + '/.gitignore', 'node_modules\n')
  fs.writeFileSync(root + '/a.txt', 'one\n')
  at(root, 'add', '.')
  at(root, 'commit', '-qm', 'base')
  const s = open(':memory:')
  t.after(() => {
    s.db.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  s.db.exec('create table jobs(id integer primary key,sid integer,paused integer)')
  const first = Number(s.project(root))
  require('./fixtureTrust.ts')(s, root)
  const sent: { sid: number; body: string }[] = [],
    closed: number[] = [],
    left: number[] = [],
    prepared: number[] = [],
    live = new Set<number>()
  const active = new Map()
  const actions = worktrees({
    s,
    r: {
      enqueue: (sid: number, body: string) => sent.push({ sid, body }),
      busy: (sid: number) => active.has(sid),
      leave: async (sid: number) => left.push(sid)
    },
    providers: () => ['codex', 'claude', 'local'],
    prepare: async (sid: number, request: () => void) => {
      prepared.push(sid)
      request()
    },
    terminals: {
      of: (ids: number[]) => ids.filter((id) => live.has(id)).length,
      close: (ids: number[]) => ids.forEach((id) => (live.delete(id), closed.push(id)))
    }
  })
  const call = async (key: string, args: object) => actions[key][1](actions[key][0].strict().parse(args))
  const git = review(s)
  const act = async (key: string, args: object) => git[key][1](git[key][0].strict().parse(args))
  return { home, root, at, s, first, sent, closed, left, prepared, live, active, call, act }
}
const agent = (provider: string) => ({ provider, model: '', effort: '' })

test('one request starts several agents in separate trusted worktrees of the same repository', async (t) => {
  const { call, sent, s, root, home, at } = setup(t)
  const options = await call('treeOptions', { project: 1 })
  assert.equal(options.base, 'main')
  assert.equal(options.folder, path.join(home, 'demo.worktrees'))
  const ids = await call('startTree', {
    project: 1,
    branch: 'feature/search',
    base: 'main',
    prompt: 'Fix search',
    access: 'edit',
    agents: [agent('codex'), agent('claude'), agent('claude')]
  })
  assert.equal(ids.length, 3)
  assert.deepEqual(
    sent.map((x) => x.body),
    ['Fix search', 'Fix search', 'Fix search']
  )
  const { list } = await call('checkouts', {})
  assert.equal(list.length, 4)
  assert.equal(new Set(list.map((x: { repo: string }) => x.repo)).size, 1)
  assert.deepEqual(
    list.map((x: { branch: string; main: boolean; state: string }) => [x.branch, x.main, x.state]),
    [
      ['main', true, 'ready'],
      ['feature/search-codex', false, 'ready'],
      ['feature/search-claude', false, 'ready'],
      ['feature/search-claude-2', false, 'ready']
    ]
  )
  assert.equal(s.thread(ids[1]).provider, 'claude')
  assert.equal(s.read('edits:' + ids[0] + ':codex'), 'edit')
  // Existing names, unknown agents and unknown bases must not leave anything behind.
  const before = at(root, 'worktree', 'list')
  for (const wrong of [
    { branch: 'main', agents: [agent('codex')] },
    { branch: 'other', agents: [agent('missing')] },
    { branch: 'other', base: 'nowhere', agents: [agent('codex')] },
    { branch: 'feature/search', agents: [agent('local'), agent('claude')] }
  ])
    await assert.rejects(call('startTree', { project: 1, base: 'main', access: 'read', ...wrong }))
  assert.equal(at(root, 'worktree', 'list'), before)
  assert.equal(at(root, 'branch', '--list', 'feature/search-local').trim(), '')
})

test('removal ignores dependencies, protects work and keeps the branch', async (t) => {
  const { call, s, at, root, live, closed, left, active } = setup(t)
  const [sid] = await call('startTree', {
    project: 1,
    branch: 'side',
    base: 'main',
    access: 'read',
    agents: [agent('codex')]
  })
  const { project, root: folder } = s.thread(sid)
  assert.deepEqual((await call('treeReview', { project: 1 })).stops, ['main'])
  fs.mkdirSync(folder + '/node_modules')
  fs.writeFileSync(folder + '/node_modules/x', 'cache')
  let look = await call('treeReview', { project })
  assert.deepEqual([look.changes.length, look.ignored, look.stops.length], [0, 1, 0])
  // A file added after the review invalidates that review.
  fs.writeFileSync(folder + '/new.txt', 'unsaved')
  await assert.rejects(call('treeRemove', { project, token: look.token, discard: true }), /File changed/)
  look = await call('treeReview', { project })
  assert.deepEqual(look.changes, ['new.txt'])
  await assert.rejects(call('treeRemove', { project, token: look.token, discard: false }), /busy/)
  assert.ok(fs.existsSync(folder + '/new.txt'))
  active.set(sid, {})
  look = await call('treeReview', { project })
  assert.deepEqual(look.stops, ['running'])
  await assert.rejects(call('treeRemove', { project, token: look.token, discard: true }), /busy/)
  active.clear()
  live.add(sid)
  look = await call('treeReview', { project })
  assert.equal(look.terminals, 1)
  assert.equal(await call('treeRemove', { project, token: look.token, discard: true }), true)
  // The agent that stays with the conversation works in that folder, so it goes as well.
  assert.deepEqual([closed, left], [[sid], [sid]])
  assert.equal(fs.existsSync(folder), false)
  assert.match(at(root, 'branch', '--list', 'side'), /side/)
  assert.equal(s.thread(sid).archived, 1)
  assert.equal(s.read('active', 0), 1)
})

test('group untrusted, missing, plain and unopened folders without running Git in them', async (t) => {
  const { call, s, home, root, at } = setup(t)
  const plain = path.join(home, 'notes'),
    gone = path.join(home, 'gone'),
    foreign = path.join(home, 'foreign'),
    extra = path.join(home, 'extra')
  for (const dir of [plain, gone, foreign]) {
    fs.mkdirSync(dir)
    s.project(dir)
  }
  require('./fixtureTrust.ts')(s, plain)
  fs.rmdirSync(gone)
  at(root, 'worktree', 'add', '-q', '-b', 'extra', extra)
  const { list, unopened } = await call('checkouts', {})
  assert.deepEqual(
    list.map((x: { state: string }) => x.state),
    ['ready', 'plain', 'missing', 'untrusted']
  )
  assert.deepEqual(
    unopened.map((x: { path: string; branch: string }) => [x.path, x.branch]),
    [[extra, 'extra']]
  )
  assert.deepEqual(await call('checkouts', { cached: true }), { list, unopened })
  await assert.rejects(call('openTree', { project: 1, path: plain }))
  const sid = await call('openTree', { project: 1, path: extra })
  assert.equal(s.thread(sid).root, extra)
})

test('publish, fetch and fast-forward without ever forcing', async (t) => {
  const { home, root, at, act, first, call } = setup(t)
  await assert.rejects(act('sync', { sid: first, action: 'push' }), /No remote/)
  const server = path.join(home, 'server.git'),
    other = path.join(home, 'other')
  at(home, 'init', '-q', '--bare', '-b', 'main', server)
  at(root, 'remote', 'add', 'origin', server)
  await act('sync', { sid: first, action: 'push' })
  let info = await act('changes', { sid: first })
  assert.deepEqual([info.upstream, info.ahead, info.behind, info.remote], ['origin/main', 0, 0, true])
  at(home, 'clone', '-q', server, other)
  at(other, 'config', 'user.email', 'test@example.invalid')
  at(other, 'config', 'user.name', 'Test')
  fs.writeFileSync(other + '/b.txt', 'two\n')
  at(other, 'add', '.')
  at(other, 'commit', '-qm', 'second')
  at(other, 'push', '-q')
  await act('sync', { sid: first, action: 'fetch' })
  assert.equal((await call('checkouts', {})).list[0].behind, 1)
  await act('sync', { sid: first, action: 'pull' })
  assert.ok(fs.existsSync(root + '/b.txt'))
  at(root, 'commit', '-q', '--allow-empty', '-m', 'mine')
  at(other, 'commit', '-q', '--allow-empty', '-m', 'theirs')
  at(other, 'push', '-q')
  await assert.rejects(act('sync', { sid: first, action: 'push' }))
  await act('sync', { sid: first, action: 'fetch' })
  await assert.rejects(act('sync', { sid: first, action: 'pull' }))
  info = await act('changes', { sid: first })
  assert.deepEqual([info.ahead, info.behind], [1, 1])
})

test('discard only the change that was shown', async (t) => {
  const { root, act, first } = setup(t)
  fs.writeFileSync(root + '/a.txt', 'one\ntwo\n')
  const shown = await act('patch', { sid: first, file: 'a.txt', staged: false })
  const info = await act('changes', { sid: first })
  assert.deepEqual([info.files[0].added, info.files[0].removed], [1, 0])
  fs.writeFileSync(root + '/a.txt', 'one\nthree\n')
  await assert.rejects(act('discard', { sid: first, file: 'a.txt', version: shown.version }), /File changed/)
  const next = await act('patch', { sid: first, file: 'a.txt', staged: false })
  await act('discard', { sid: first, file: 'a.txt', version: next.version })
  assert.equal(fs.readFileSync(root + '/a.txt', 'utf8'), 'one\n')
})

test('read branch state and counts with unusual names', () => {
  const info = parseBranch(
    [
      '# branch.oid 0123456789',
      '# branch.head side',
      '# branch.upstream origin/side',
      '# branch.ab +2 -3',
      '1 .M N... 100644 100644 100644 a a 1 dir/a b',
      '2 R. N... 100644 100644 100644 a a R100 new',
      'u old name',
      'u UU N... 1 2 3 4 a b c conflict',
      '? extra',
      ''
    ].join('\0')
  )
  assert.deepEqual(
    [info.branch, info.upstream, info.ahead, info.behind, info.changes, info.conflicts],
    ['side', 'origin/side', 2, 3, 4, 1]
  )
  const counts = parseCounts('1\t2\tplain\0' + '3\t0\t\0old\0new\0' + '-\t-\timage.png\0')
  assert.deepEqual(counts.get('new'), { added: 3, removed: 0 })
  assert.deepEqual(counts.get('image.png'), { added: 0, removed: 0 })
})

test('pull request actions use the head that was reviewed', async (t) => {
  const { home, act, first } = setup(t)
  const bin = path.join(home, 'bin'),
    log = path.join(home, 'log'),
    before = process.env.PATH
  t.after(() => {
    process.env.PATH = before
  })
  native(
    path.join(bin, 'gh'),
    `#!${process.execPath}
const words = process.argv.slice(2).join(' ')
require('fs').appendFileSync(${JSON.stringify(log)}, words + '\\n')
if (words.includes('statusCheckRollup')) console.log('{"number":7,"statusCheckRollup":[{"conclusion":"FAILURE","detailsUrl":"https://example.org/a/b/actions/runs/91/job/3"},{"conclusion":"SUCCESS","detailsUrl":"https://example.org/a/b/actions/runs/92/job/4"}]}')
else if (words.includes('headRefOid')) console.log('{"headRefOid":"${'b'.repeat(40)}"}')
`
  )
  process.env.PATH = bin + path.delimiter + before
  assert.equal((await act('pr', { sid: first })).number, 7)
  await act('changePR', { sid: first, number: 7, action: 'rerun' })
  await act('changePR', { sid: first, number: 7, action: 'merge', method: 'rebase', head: 'a'.repeat(40) })
  await act('changePR', { sid: first, number: 7, action: 'ready' })
  const lines = fs.readFileSync(log, 'utf8').trim().split('\n')
  assert.ok(lines.includes('run rerun 91 --failed'))
  assert.ok(!lines.some((x: string) => x.includes('92')))
  assert.ok(lines.includes('pr merge 7 --rebase --match-head-commit ' + 'a'.repeat(40)))
  assert.equal(lines.at(-1), 'pr ready 7')
})

test('a worktree goes although a program still stands in its folder', async (t) => {
  const { call, s, home } = setup(t)
  const [sid] = await call('startTree', {
    project: 1,
    branch: 'held',
    base: 'main',
    prompt: 'Go',
    access: 'read',
    agents: [agent('codex')]
  })
  const folder = path.join(home, 'demo.worktrees', 'held')
  const child = spawn(process.execPath, ['-e', 'console.log(1); setTimeout(() => {}, 1500)'], { cwd: folder })
  t.after(() => child.kill())
  await new Promise((ready) => child.stdout.once('data', ready))
  const { project } = s.thread(sid)
  const { token } = await call('treeReview', { project })
  assert.equal(await call('treeRemove', { project, token, discard: false }), true)
  assert.equal(fs.existsSync(folder), false)
  assert.equal(s.thread(sid).archived, 1)
})

test('a new worktree gets the chosen files and its setup before the request', async (t) => {
  const { call, s, root, home, sent, prepared } = setup(t)
  fs.appendFileSync(root + '/.gitignore', '.env\n')
  fs.writeFileSync(root + '/.env', 'A=1')
  const kept = { setup: 'npm ci', start: '', test: '', copy: ['.env'], auto: true }
  s.set('commands:' + fs.realpathSync.native(path.join(root, '.git')), kept)
  assert.deepEqual((await call('treeOptions', { project: 1 })).commands, kept)
  const begin = (branch: string, prepare?: boolean) =>
    call('startTree', {
      project: 1,
      branch,
      base: 'main',
      prompt: 'Go',
      access: 'read',
      prepare,
      agents: [agent('codex')]
    })
  const [sid] = await begin('ready', true)
  assert.equal(fs.readFileSync(path.join(home, 'demo.worktrees', 'ready', '.env'), 'utf8'), 'A=1')
  assert.deepEqual([prepared, sent.map((x) => x.sid)], [[sid], [sid]])
  await begin('plain')
  assert.deepEqual([prepared.length, sent.length], [1, 2])
})
