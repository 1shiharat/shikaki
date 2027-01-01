const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { dialogues } = require('../dist/main/agents/residents') as typeof import('../main/agents/residents')
const { serverBook } = require('../dist/main/agents/servers') as typeof import('../main/agents/servers')
const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
const { goOn, parkActions } =
  require('../dist/main/sessions/again') as typeof import('../main/sessions/again')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { editKey } = require('../dist/shared/catalog') as typeof import('../shared/catalog')
const { inputs } = require('../dist/shared/ipc') as typeof import('../shared/ipc')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { codexDouble } = require('./codexDouble.ts') as { codexDouble: (dir: string) => string }

const skip = process.platform === 'win32'
type Told = {
  args?: string[]
  text?: string
  control?: { subtype: string; servers?: Record<string, { type?: string; env?: object }> }
  method?: string
  params?: { config?: { mcp_servers?: object } }
}
/** Stands in for the key storage of the computer. */
const keys = {
  seal: (value: string) => Buffer.from(value).toString('base64'),
  unseal: (value: string) => Buffer.from(value, 'base64').toString()
}
const kept = ['a', 'value', 'to', 'hide'].join('-')
const notes = { kind: 'program' as const, command: 'notes-server', args: ['--fast'], env: { TOKEN: kept } }
const maps = {
  kind: 'url' as const,
  url: 'https://example.org/mcp',
  transport: 'sse' as const,
  headers: { Authorization: 'Bearer ' + kept }
}
function setup(t: import('node:test').TestContext, provider: 'claude' | 'codex', env = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'given-')))
  const file = (provider === 'claude' ? claudeDouble : codexDouble)(root)
  const s = open(':memory:')
  const sid = Number(s.project(root))
  s.run('update threads set provider=? where id=?', provider, sid)
  s.set(editKey(sid, provider), 'edit')
  const book = serverBook(s, keys, () => undefined)
  const lost: string[][] = []
  let isolated = false
  const live = dialogues({ woke: () => undefined, unlinked: (_, names) => void lost.push(names) })
  const r: ReturnType<typeof runner> = runner(s, () => undefined, {
    live,
    servers: book.given,
    guard: (_, task) => {
      task.isolated = isolated
    },
    execute: (options) => live.run({ ...options, env: { ...process.env, ...env } }, file)
  })
  t.after(async () => {
    await live.stop()
    s.db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  return {
    s,
    sid,
    root,
    book,
    live,
    lost,
    isolate: () => (isolated = true),
    send: async (body: string) => {
      r.enqueue(sid, body)
      for (let i = 0; i < 1000 && r.active.size; i++) await new Promise((ok) => setTimeout(ok, 5))
      assert.equal(r.active.size, 0)
    },
    log: () =>
      fs
        .readFileSync(path.join(root, 'log'), 'utf8')
        .trim()
        .split('\n')
        .map((x) => JSON.parse(x) as Told)
  }
}
test('servers are kept sealed and shown without what is secret', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const { actions, given } = serverBook(s, keys, () => undefined)
  assert.equal(given(), undefined)
  const rows = actions.addServers[1]({
    servers: [
      { name: 'notes', plan: notes },
      { name: 'maps', plan: maps }
    ]
  })
  assert.deepEqual(rows[0], {
    name: 'notes',
    on: true,
    kind: 'program',
    place: 'notes-server --fast',
    keys: ['TOKEN'],
    sse: false
  })
  assert.equal(rows[1].sse, true)
  const shown = JSON.stringify([rows, actions.serverPlan[1]({ name: 'notes' }), s.load.length])
  assert.ok(!shown.includes(kept))
  assert.ok(!s.all<{ v: string }>('select v from settings').some((x) => x.v.includes(kept)))
  assert.throws(() => actions.addServers[1]({ servers: [{ name: 'notes', plan: notes }] }), /exists/)
  // An empty value keeps the old one, but never for another program or another place.
  const plan = () => given()!.list[0].plan
  actions.editServer[1]({ name: 'notes', to: 'diary', plan: { ...notes, args: [], env: { TOKEN: '' } } })
  assert.deepEqual(plan(), { ...notes, args: [] })
  actions.editServer[1]({ name: 'diary', to: 'diary', plan: { ...notes, command: 'x', env: { TOKEN: '' } } })
  assert.deepEqual(plan(), { ...notes, command: 'x', env: { TOKEN: '' } })
  const before = given()!.version
  actions.switchServer[1]({ name: 'maps', on: false })
  assert.notEqual(given()!.version, before)
  assert.deepEqual(
    given()!.list.map((x) => x.name),
    ['diary']
  )
  assert.equal(actions.dropServer[1]({ name: 'diary' }).length, 1)
  assert.equal(given(), undefined)
  const broken = serverBook(s, { ...keys, seal: () => '' }, () => undefined)
  assert.throws(() => broken.actions.addServers[1]({ servers: [{ name: 'a', plan: notes }] }), /Key storage/)
  // The name of the tools of Shikaki is taken.
  assert.throws(() => inputs.addServers.parse({ servers: [{ name: 'shikaki', plan: notes }] }))
})
test('Claude Code hears of servers over its line and never in its arguments', { skip }, async (t) => {
  const it = setup(t, 'claude', { LINK: '150' })
  const { actions } = it.book
  actions.addServers[1]({
    servers: [
      { name: 'notes', plan: notes },
      { name: 'broken', plan: { ...notes, command: 'nowhere' } }
    ]
  })
  await it.send('who')
  await it.send('who')
  const sets = () => it.log().filter((x) => x.control?.subtype === 'mcp_set_servers')
  // Nothing changed for the second request, so nothing is said again.
  assert.equal(sets().length, 1)
  assert.deepEqual(sets()[0].control!.servers!.notes, {
    type: 'stdio',
    command: 'notes-server',
    args: ['--fast'],
    env: { TOKEN: kept }
  })
  assert.ok(!JSON.stringify(it.log().map((x) => x.args)).includes(kept))
  assert.deepEqual(it.lost, [['broken']])
  const states = (await it.live.sources(it.sid))!.map((x) => [x.name, x.state, x.own, x.tools.length])
  assert.deepEqual(states, [
    ['notes', 'on', true, 2],
    ['broken', 'failed', true, 0],
    ['mine', 'login', false, 0]
  ])
  await assert.rejects(it.live.relink(it.sid, 'broken'), /ENOENT/)
  fs.writeFileSync(path.join(it.root, 'mended'), '')
  await it.live.relink(it.sid, 'broken')
  assert.deepEqual(it.lost.at(-1), [])
  // A change reaches the same process.
  actions.dropServer[1]({ name: 'broken' })
  await it.send('who')
  assert.deepEqual(Object.keys(sets().at(-1)!.control!.servers!), ['notes'])
  assert.equal(it.log().filter((x) => x.args).length, 1)
  // Reading only, and rules against tools from outside, leave them away.
  it.s.set(editKey(it.sid, 'claude'), 'read')
  await it.send('who')
  assert.equal(sets().length, 2)
  it.s.set(editKey(it.sid, 'claude'), 'edit')
  it.isolate()
  await it.send('who')
  assert.equal(sets().length, 2)
})
test('a request waits for the servers, but not for ever', { skip }, async (t) => {
  const it = setup(t, 'claude', { LINK: '400' })
  it.book.actions.addServers[1]({ servers: [{ name: 'notes', plan: notes }] })
  const begun = Date.now()
  await it.send('who')
  assert.ok(Date.now() - begun >= 400)
  const order = it.log().flatMap((x) => (x.text ? ['said'] : (x.control?.subtype ?? [])))
  assert.ok(order.indexOf('mcp_set_servers') < order.indexOf('said'))
})
test('Codex gets them with the conversation, and not the ones it cannot speak to', { skip }, async (t) => {
  const it = setup(t, 'codex')
  it.book.actions.addServers[1]({
    servers: [
      { name: 'notes', plan: notes },
      { name: 'maps', plan: maps },
      { name: 'broken', plan: { ...notes, command: 'nowhere' } }
    ]
  })
  await it.send('who')
  const states = (await it.live.sources(it.sid))!.map((x) => [x.name, x.state])
  assert.deepEqual(states, [
    ['notes', 'on'],
    ['broken', 'failed'],
    ['maps', 'off']
  ])
  assert.deepEqual(it.lost.at(-1), ['broken'])
  assert.ok(!JSON.stringify(it.log().map((x) => x.args)).includes(kept))
  it.isolate()
  await it.send('who')
  assert.ok(!(await it.live.sources(it.sid))!.some((x) => x.own))
})
test('what an update stopped goes on in the new version only', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'again-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const first = Number(s.project(root))
  const [second, timed, idle] = [0, 0, 0].map(() => Number(s.create(s.thread(first).project)))
  const run = (sid: number, job: number | null = null) =>
    s.run("insert into tasks(sid,body,files,state,job) values(?,'x','[]','running',?)", sid, job)
  run(first)
  run(second)
  run(timed, 1)
  const park = () => parkActions(s).park[1]({ body: 'Go on' })
  const said: unknown[][] = []
  const wake = (version?: string) => goOn(s, (...args) => said.push(args), version)
  assert.equal(park(), 2)
  for (const sid of [first, second, timed, idle]) s.add(sid, 'interrupted', '')
  // The update did not happen.
  assert.deepEqual(wake(), [])
  park()
  // Somebody went on by hand.
  s.add(second, 'user', 'Never mind')
  assert.deepEqual(wake('9.9.9'), [first])
  assert.deepEqual(said, [[first, 'Go on', [], null, null, true]])
  assert.deepEqual(wake('9.9.9'), [])
})
