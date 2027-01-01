const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs') as typeof import('node:fs')
const { tmpdir } = require('node:os') as typeof import('node:os')
const { join } = require('node:path') as typeof import('node:path')
const { follower, matters } = require('../dist/main/files/follow.js') as typeof import('../main/files/follow')
const { troubles } = require('../dist/main/browser/trouble.js') as typeof import('../main/browser/trouble')
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

test('only files a person or an agent would change count', () => {
  for (const x of ['index.html', 'src/app.tsx', 'public/logo.svg', 'dist/main.js', 'catalog/list.json'])
    assert.ok(matters(x), x)
  for (const x of [
    '.git/index',
    'node_modules/a/b.js',
    'web/.next/trace',
    'server.log',
    'logs/today.txt',
    'data/app.sqlite3-wal',
    'a.db-journal',
    'notes.md~',
    'src/.app.ts.swp',
    'sub\\node_modules\\x.js'
  ])
    assert.ok(!matters(x), x)
})
test('many changes are told once, and nothing after it stopped', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'shikaki-follow-'))
  const other = mkdtempSync(join(tmpdir(), 'shikaki-follow-'))
  t.after(() => [dir, other].forEach((x) => rmSync(x, { recursive: true, force: true })))
  mkdirSync(join(dir, 'src'))
  const told: number[] = []
  const f = follower((sid) => told.push(sid))
  t.after(f.stop)
  f.follow(1, dir)
  await pause(400)
  told.length = 0
  for (let i = 0; i < 5; i++) {
    writeFileSync(join(dir, 'src', i + '.js'), 'x')
    await pause(40)
  }
  await pause(900)
  assert.deepEqual(told, [1])
  writeFileSync(join(dir, 'server.log'), 'x')
  await pause(700)
  assert.deepEqual(told, [1])
  // One conversation at a time. Somebody else letting go does not end it.
  f.follow(2, other)
  await pause(400)
  told.length = 0
  f.follow(1)
  writeFileSync(join(dir, 'a.js'), 'x')
  writeFileSync(join(other, 'a.js'), 'x')
  await pause(900)
  assert.deepEqual(told, [2])
  f.follow(2)
  writeFileSync(join(other, 'b.js'), 'x')
  await pause(700)
  assert.deepEqual(told, [2])
})
test('errors are counted once each, and a flood is told in one go', async () => {
  let changes = 0
  const list = troubles(() => changes++)
  for (let i = 0; i < 300; i++) list.add('Same', 'http://localhost/app.js', 3)
  for (let i = 0; i < 80; i++) list.add('Other ' + i, 'node:internal', 1)
  list.add('   ', '', 0)
  assert.equal(list.count(), 50)
  assert.deepEqual(list.list()[0], { text: 'Same', at: 'http://localhost/app.js:3', times: 300 })
  assert.equal(list.list()[1].at, '')
  await pause(250)
  assert.equal(changes, 1)
  list.clear()
  assert.equal(list.count(), 0)
})
