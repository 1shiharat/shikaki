const fs = require('node:fs'),
  path = require('node:path'),
  test = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
const { program } = require('./fixtures.ts') as { program: (file: string, text: string) => string }
const { recover, mirror } = require('../dist/main/storage/recovery')
const { jobs } = require('../dist/main/sessions/jobs')
const { runner } = require('../dist/main/sessions/runner')
function setup(t: import('node:test').TestContext) {
  const dir = fs.mkdtempSync(
      path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'recovery-')
    ),
    file = dir + '/studio.db'
  const { s } = recover(file),
    j = jobs(s)
  s.db.exec('create table outbox(id text primary key,org text,event text)')
  mirror(s, file)
  s.project(dir)
  t.after(() => {
    if (s.db.isOpen) s.db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return { file, s, j, dir }
}
test('damaged main database keeps original and recovers exact messages and draft', (t) => {
  const { s, file, dir } = setup(t),
    text = '  例\n  🙂\t'
  s.set('draft:1', text)
  s.add(1, 'user', text)
  s.db.close()
  fs.writeFileSync(file, 'damaged file')
  const result = recover(file)
  assert.equal(result.recovered, true)
  assert.ok(fs.readdirSync(dir).some((f: string) => f.includes('.damaged-')))
  assert.equal(result.s.history(1)[0].body, text)
  assert.equal(result.s.read('draft:1'), text)
  result.s.db.close()
})
test('a copy written by an earlier version still restores every conversation', (t) => {
  const { s, file } = setup(t)
  s.add(1, 'user', 'kept')
  s.db.exec('alter table rescue.copy_threads drop column created')
  s.db.exec("delete from rescue.copy_settings where k='accessSince'")
  s.db.close()
  fs.writeFileSync(file, 'damaged file')
  const result = recover(file)
  assert.equal(result.recovered, true)
  assert.equal(result.s.history(1)[0].body, 'kept')
  assert.ok(result.s.get('select created from threads where id=1').created > 0)
  // Conversations from before the choice of access keep reading until somebody allows more.
  assert.equal(result.s.read('accessSince'), 1)
  result.s.db.close()
})
test('real SQLITE_FULL keeps prior commits and permits retry', (t) => {
  const { s } = setup(t)
  s.add(1, 'user', 'stored')
  s.set('draft:1', 'saved')
  s.db.exec('pragma max_page_count=1')
  assert.throws(
    () => s.transaction(() => s.add(1, 'user', 'x'.repeat(1000000))),
    (e: { errcode: number }) => e.errcode === 13
  )
  assert.equal(s.history(1)[0].body, 'stored')
  assert.equal(s.read('draft:1'), 'saved')
  s.db.exec('pragma max_page_count=100000')
  s.add(1, 'user', 'retry')
  assert.equal(s.history(1).at(-1).body, 'retry')
})
test('resume after sleep schedules exactly once, CLI crash preserves prompt and partial response', async (t) => {
  const { s, j, dir } = setup(t)
  const old = process.env.PATH
  t.after(() => {
    process.env.PATH = old
  })
  const item = { type: 'item.completed', item: { type: 'agent_message', text: 'partial' } }
  program(
    dir + '/codex',
    `#!/usr/bin/env node\nrequire('node:fs').readFileSync(0)\nconsole.log('${JSON.stringify(item)}')\nprocess.exitCode = 13\n`
  )
  process.env.PATH = dir + path.delimiter + old
  s.run("update threads set provider='pi' where id=1")
  assert.throws(
    () => j.actions.schedule[1]({ sid: 1, kind: 'interval', expr: '30', zone: 'UTC' }),
    /scheduled/
  )
  s.run("update threads set provider='codex' where id=1")
  j.actions.schedule[1]({
    sid: 1,
    kind: 'interval',
    expr: '30',
    zone: 'UTC',
    body: '  exact  ',
    catchup: true
  })
  const wake = Date.now() + 28800000
  j.tick(wake)
  j.tick(wake)
  assert.equal(s.get('select count(*) n from tasks').n, 1)
  const r = runner(s, () => {})
  r.resume()
  for (let i = 0; i < 100 && r.active.size; i++) await new Promise((ok) => setTimeout(ok, 15))
  assert.deepEqual(
    s.history(1).map((m: { body: string; role: string }) => m.role),
    ['user', 'assistant', 'failed']
  )
  assert.deepEqual(
    s
      .history(1)
      .slice(0, 2)
      .map((m: { body: string; role: string }) => m.body),
    ['  exact  ', 'partial']
  )
})

test('storage pressure before and after CLI startup never replays the process or spins', async (t) => {
  const { s } = setup(t)
  const text = '  雪🙂\n'.repeat(90000)
  const notices: string[] = []
  let calls = 0
  const r = runner(s, (k: string) => notices.push(k), {
    execute: async ({ emit }: { emit: (s: string) => void }) => {
      calls++
      s.db.exec('pragma max_page_count=1')
      emit(text)
      return {}
    }
  })
  s.run("insert into tasks(sid,body,files,state) values(1,?,'[]','queued')", text)
  s.db.exec('pragma max_page_count=1')
  const pause = () => new Promise((ok) => setImmediate(ok))
  r.resume()
  await pause()
  assert.equal(calls, 0)
  assert.deepEqual(notices, ['refresh', 'storageError'])
  s.db.exec('pragma max_page_count=100000')
  r.resume()
  await pause()
  assert.equal(calls, 1)
  assert.equal(s.history(1).length, 1)
  r.resume()
  await pause()
  assert.equal(calls, 1)
  s.db.exec('pragma max_page_count=100000')
  r.resume()
  await pause()
  assert.equal(s.history(1).length, 2)
  assert.ok(s.history(1).every((m: { body: string; role: string }) => m.body === text))
  assert.equal(s.get('select state from tasks').state, 'interrupted')
  assert.equal(calls, 1)
})

test('Malformed settings fail without exposing stored values or enabling permissions', () => {
  const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
  const { currentMembership } =
    require('../dist/main/organization/membership') as typeof import('../main/organization/membership')
  const db = open(':memory:')
  try {
    assert.equal(db.read('consent', false), false)
    assert.equal(currentMembership(db), null)
    db.set('consent', 'false')
    db.set('org', { access: 'owner', person: 'private text' })
    db.run('insert into settings values (?,?)', 'sample', 'private text')
    for (const read of [
      () => db.read('consent', false),
      () => currentMembership(db),
      () => db.read('sample')
    ])
      assert.throws(read, { message: 'Invalid setting' })
    assert.equal(db.read('consent'), 'false')
  } finally {
    db.db.close()
  }
})
