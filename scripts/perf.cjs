const { open } = require('../dist/main/storage/store.js'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs')
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'shikaki-perf-')),
  s = open(path.join(dir, 'studio.db'))
const sid = s.project(dir)
require('../test/fixtureTrust.ts')(s, dir)
s.transaction(() => {
  for (let i = 0; i < 2000; i++) s.create(1, 'local', 'Session ' + i)
  s.set('active', sid)
  for (let i = 0; i < 20010; i++) s.add(sid, i % 2 ? 'assistant' : 'user', String(i) + ' '.repeat(256))
  s.add(sid, 'assistant', 'x'.repeat(1000000))
})
const times = []
for (let i = 0; i < 100; i++) {
  const t = performance.now()
  assert.equal(s.history(sid).length, 80)
  times.push(performance.now() - t)
}
const p95 = times.sort((a, b) => a - b)[94]
s.db.close()
async function measure() {
  const start = performance.now()
  const app = await require('playwright')._electron.launch({
    args: ['.', '--user-data-dir=' + dir],
    env: { ...process.env, SHIKAKI_CLI_PATH: '', SHIKAKI_TEST_AI: '1', SHIKAKI_HOME: dir, HOME: dir }
  })
  try {
    const w = await app.firstWindow()
    await w.locator('.assistant').last().waitFor()
    const launch = performance.now() - start
    const count = await w.locator('article').count(),
      threads = await w.locator('.thread').count()
    const search = performance.now()
    const found = await w.evaluate(() => window.shikaki.call('search', { sid: 1, q: '19999' }))
    const lookup = performance.now() - search
    console.log({ count, threads, p95, launch, lookup })
    assert.equal(found.length, 1)
    assert.ok(count <= 80 && threads <= 50 && p95 < 30 && launch < 6000 && lookup < 1000)
  } finally {
    await app.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
measure().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
