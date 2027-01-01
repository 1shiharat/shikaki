const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { open } = require('../dist/main/storage/store')
const { tidy } = require('../dist/main/sessions/tidy.js')
const { gather, repositoriesIn } = require('../dist/main/files/gather.js')
const { cloneUrl, cloneName, newName } = require('../dist/shared/gather.js')

const load = async (file: string) => {
  const { outputFiles } = await (require('esbuild') as typeof import('esbuild')).build({
    entryPoints: [file],
    format: 'cjs',
    bundle: true,
    write: false
  })
  const m = { exports: {} as any }
  const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  new Function('module', 'exports', 'localStorage', outputFiles[0].text)(m, m.exports, store)
  return m.exports
}
const folder = (t: import('node:test').TestContext) => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tidy-')))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  return home
}
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' })
function commit(root: string) {
  fs.mkdirSync(root, { recursive: true })
  git(root, 'init', '-qb', 'main')
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\n')
  git(root, 'add', '.')
  git(root, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'base')
}

test('deleting a conversation takes everything of it, and nothing of another', async (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  s.db.exec('create table jobs(id integer primary key,sid integer,paused integer)')
  // The memories live in tables of their own module.
  s.db.exec('create table if not exists memories(id integer primary key,sid integer)')
  const one = Number(s.project('/work/one'))
  const project = s.thread(one).project
  const [two, three, busy, bot] = [2, 3, 4, 5].map(() => Number(s.create(project)))
  for (const sid of [one, two, three]) {
    s.add(sid, 'user', 'words ' + sid)
    s.set('draft:' + sid, { body: 'half ' + sid })
    s.set('goal:' + sid + ':claude', 'x')
    s.run('insert into jobs(sid) values(?)', sid)
    s.run('insert into memories(sid) values(?)', sid)
  }
  s.run('update threads set bot=1,origin=null where id=?', bot)
  const closed: number[] = [],
    left: number[] = []
  const actions = tidy({
    s,
    r: { busy: (sid: number) => sid === busy, stop: () => {}, leave: async (sid: number) => left.push(sid) },
    terminals: { close: (ids: number[]) => closed.push(...ids) }
  })
  const call = (args: object) => actions.tidy[1](actions.tidy[0].parse(args))
  s.set('active', two)
  assert.deepEqual(await call({ sids: [two, three, busy, bot, 999], act: 'remove' }), {
    done: [two, three],
    left: 2
  })
  assert.deepEqual(
    [closed, left],
    [
      [two, three],
      [two, three]
    ]
  )
  const numbers = (sql: string) => s.all(sql).map((x: Record<string, unknown>) => Object.values(x)[0])
  assert.deepEqual(numbers('select id from threads order by id'), [one, busy, bot])
  assert.deepEqual(numbers('select distinct sid from messages'), [one])
  assert.deepEqual(numbers('select sid from jobs'), [one])
  assert.deepEqual(numbers("select k from settings where k like 'draft:%' or k like 'goal:%' order by k"), [
    'draft:' + one,
    'goal:' + one + ':claude'
  ])
  // What was learned there is kept, without a place to go back to.
  assert.deepEqual(numbers('select sid from memories'), [one, null, null])
  // Another conversation is shown, never one of a bot.
  assert.notEqual(s.read('active', 0), two)
  assert.ok([one, busy].includes(s.read('active', 0)))

  // A number that was deleted never comes back for another conversation.
  assert.deepEqual((await call({ sids: [busy], act: 'archive' })).done, [busy])
  s.run('delete from threads where id=?', bot)
  s.run('delete from threads where id=?', busy)
  s.set('lastThread', 40)
  assert.equal(Number(s.create(project)), 41)

  await call({ sids: [one], act: 'unread' })
  assert.equal(s.thread(one).unread, 1)
  await call({ sids: [one], act: 'archive' })
  assert.equal(s.thread(one).archived, 1)
  await call({ sids: [one], act: 'restore' })
  assert.equal(s.thread(one).archived, 0)
})

test('only addresses that Git reads as a repository are copied', () => {
  for (const good of [
    'https://example.com/team/app.git',
    'https://example.com/app',
    'ssh://git@example.com/team/app.git',
    'git@example.com:team/app.git'
  ])
    assert.ok(cloneUrl.safeParse(good).success, good)
  for (const bad of [
    '--upload-pack=touch /tmp/x',
    '-oProxyCommand=x@example.com:a',
    'ext::sh -c id',
    'file:///etc',
    '/etc',
    'http://example.com/app',
    'https://' + 'user:words' + '@example.com/app',
    'ssh://-oProxyCommand=x/app',
    'git@-oProxyCommand=x:app'
  ])
    assert.ok(!cloneUrl.safeParse(bad).success, bad)
  assert.equal(cloneName('https://example.com/team/app.git/'), 'app')
  assert.equal(cloneName('git@example.com:app.git'), 'app')
  for (const bad of ['..', '.git', 'a/b', 'a\\b', '-x', 'a.', 'con:', ''])
    assert.ok(!newName.safeParse(bad).success, bad)
  assert.ok(newName.safeParse('新しい 仕事').success)
})

test('folders are cloned, made, found and dropped, and a clone that fails leaves nothing', async (t) => {
  const home = folder(t)
  const place = path.join(home, 'work')
  fs.mkdirSync(place)
  commit(path.join(home, 'served', 'app'))
  commit(path.join(place, 'alpha'))
  commit(path.join(place, 'group', 'beta'))
  commit(path.join(place, 'node_modules', 'hidden'))
  fs.mkdirSync(path.join(place, 'plain'))
  assert.deepEqual(
    (await repositoriesIn(place)).found.map((x: string) => path.relative(place, x)),
    ['alpha', path.join('group', 'beta')]
  )
  const s = open(':memory:')
  t.after(() => s.db.close())
  const told: unknown[] = []
  let chosen = place
  const actions = gather({
    s,
    win: { on: () => {} },
    dialog: { showOpenDialog: async () => ({ canceled: !chosen, filePaths: [chosen] }) },
    events: (_: string, data: unknown) => told.push(data)
  })
  const call = (command: object) => actions.gather[1](actions.gather[0].parse({ command }))
  assert.deepEqual(await call({ do: 'choose' }), { parent: place })
  // Git itself turns the address into the folder of this test. Nothing goes over the network.
  const before = { ...process.env }
  t.after(() => {
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key]
  })
  Object.assign(process.env, {
    SHIKAKI_TEST_CLONE: '1',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.file://${home}/served/.insteadOf`,
    GIT_CONFIG_VALUE_0: 'https://example.invalid/'
  })
  const { sid } = await call({ do: 'clone', url: 'https://example.invalid/app' })
  const root = () =>
    s.get('select root from projects p join threads t on t.project=p.id where t.id=?', sid).root
  assert.equal(root(), path.join(place, 'app'))
  assert.equal(fs.readFileSync(path.join(place, 'app', 'a.txt'), 'utf8'), 'one\n')
  assert.equal(told.at(-1), null)
  await assert.rejects(call({ do: 'clone', url: 'https://example.invalid/app' }), /Folder exists/)
  await assert.rejects(call({ do: 'clone', url: 'https://example.invalid/none' }), /none/)
  assert.ok(!fs.existsSync(path.join(place, 'none')))

  await call({ do: 'make', name: 'fresh', git: true })
  assert.ok(fs.existsSync(path.join(place, 'fresh', '.git')))
  const look = await call({ do: 'look' })
  assert.deepEqual(
    look.found.map((x: { name: string; known: boolean }) => [x.name, x.known]),
    [
      ['alpha', false],
      ['app', true],
      ['fresh', true],
      ['beta', false]
    ]
  )
  const shown = s.read('active', 0)
  await call({ do: 'add', picked: [0, 3] })
  // Several at once do not take the person away from where they are.
  assert.equal(s.read('active', 0), shown)
  assert.equal(s.all('select id from projects').length, 4)
  await call({ do: 'dropped', paths: [path.join(place, 'plain'), path.join(place, 'alpha', 'a.txt')] })
  assert.equal(s.all('select id from projects').length, 5)
  await assert.rejects(call({ do: 'dropped', paths: ['plain'] }), /Folder/)
  chosen = ''
  assert.deepEqual(await call({ do: 'look' }), {})
})

test('the list keeps the order the person gave it', async () => {
  const { moved } = await load('renderer/sidebar/order.ts')
  const { treeRows, recentRows } = await load('renderer/sidebar/rows.ts')
  assert.deepEqual(moved(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b'])
  assert.deepEqual(moved(['a', 'b', 'c'], 'a', null), ['b', 'c', 'a'])
  assert.deepEqual(moved(['a', 'b'], 'x', null), ['a', 'b'])
  const thread = (id: number, project: number, title: string, updated: number) => ({
    id,
    project,
    title,
    updated,
    created: id,
    pinned: 0,
    archived: 0,
    unread: 0,
    provider: 'local'
  })
  const source = {
    projects: [
      { id: 1, root: '/w/one' },
      { id: 2, root: '/w/two' },
      { id: 3, root: '/w/item 10' },
      { id: 4, root: '/w/item 9' }
    ],
    threads: [thread(1, 1, 'b', 5), thread(2, 1, 'a', 9), thread(3, 2, 'c', 20), thread(4, 3, 'd', 1)],
    running: [],
    waiting: [],
    checkouts: { list: [], unopened: [] },
    alias: () => null
  }
  const usual = { folders: 'recent', talks: 'made', chats: 'recent', line: true, mark: true, hand: [] }
  const base = { query: '', folded: new Set(), archived: false }
  const folders = (order: object) =>
    treeRows(source, { ...base, order: { ...usual, ...order } }).flatMap(
      (x: { type: string; name: string }) => (x.type === 'checkout' ? [x.name] : [])
    )
  assert.deepEqual(folders({}), ['two', 'one', 'item 10', 'item 9'])
  assert.deepEqual(folders({ folders: 'name' }), ['item 9', 'item 10', 'one', 'two'])
  assert.deepEqual(folders({ folders: 'hand', hand: ['/w/item 10', '/w/one'] }), [
    'item 10',
    'one',
    'two',
    'item 9'
  ])
  const talks = (order: object) =>
    treeRows(source, { ...base, order: { ...usual, ...order } })
      .flatMap((x: { type: string; thread: { id: number } }) => (x.type === 'thread' ? [x.thread.id] : []))
      .filter((x: number) => x < 3)
  assert.deepEqual(talks({}), [1, 2])
  assert.deepEqual(talks({ talks: 'recent' }), [2, 1])
  assert.deepEqual(talks({ talks: 'name' }), [2, 1])
  assert.deepEqual(
    recentRows(source, { ...base, order: { ...usual, chats: 'name' } }, 100).map(
      (x: { type: string; label: string; thread: { title: string } }) =>
        x.type === 'section' ? x.label : x.thread.title
    ),
    ['conversation', 'a', 'b', 'c', 'd']
  )
})
