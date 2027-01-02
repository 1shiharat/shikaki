const until = require('../test/until.ts')
const fs = require('node:fs'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process'),
  assert = require('node:assert/strict')
const { open } = require('../dist/main/storage/store.js')
async function bench() {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'shikaki-stress-')),
    root = path.join(home, 'Studio')
  fs.mkdirSync(root)
  const git = (...args) => execFileSync('git', args, { cwd: root })
  git('init', '-q', '-b', 'main')
  fs.writeFileSync(root + '/index.ts', 'export {}\n')
  // A large project whose files Git knows. Reading thousands it does not know takes longer before each request.
  for (let i = 0; i < 50000; i++)
    fs.closeSync(fs.openSync(root + '/file-' + String(i).padStart(5, '0') + '.txt', 'w'))
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Initial')
  fs.appendFileSync(
    root + '/index.ts',
    Array.from({ length: 5000 }, (_, i) => 'export const value' + i + ' = ' + i + '\n').join('')
  )
  const s = open(path.join(home, 'studio.db')),
    sid = s.project(fs.realpathSync(root))
  require('../test/fixtureTrust.ts')(s, fs.realpathSync(root))
  s.transaction(() => {
    for (let n = 0; n < 10000; n++) s.add(sid, n % 2 ? 'assistant' : 'user', 'Long conversation ' + n)
    for (let i = 0; i < 10; i++) s.create(1, 'local', 'Parallel ' + i)
    s.set('active', sid)
  })
  s.db.close()
  let app
  try {
    const start = performance.now()
    app = await require('playwright')._electron.launch({
      args: ['.', '--user-data-dir=' + home],
      env: { ...process.env, SHIKAKI_CLI_PATH: '', SHIKAKI_TEST_AI: '1', HOME: home, SHIKAKI_HOME: home }
    })
    const w = await app.firstWindow()
    w.setDefaultTimeout(20000)
    await w.locator('article').first().waitFor()
    const stats = { boot: performance.now() - start }
    await w.evaluate(() => {
      window.hitches = []
      let last = performance.now()
      setInterval(() => {
        const now = performance.now()
        window.hitches.push(now - last)
        last = now
      }, 20)
    })
    let time = performance.now()
    await w.locator('[data-id=git]').click()
    await w.locator('.plus').first().waitFor()
    stats.diff = performance.now() - time
    stats.lines = await w.locator('.plus').count()
    time = performance.now()
    await w.locator('[data-id=treeToggle]').click()
    await w.locator('.fileRow').first().waitFor()
    stats.files = performance.now() - time
    stats.rows = await w.locator('.fileRow').count()
    time = performance.now()
    await w.evaluate(() =>
      Promise.all(
        Array.from({ length: 10 }, (_, i) => window.shikaki.call('send', { sid: i + 2, body: 'file-123' }))
      )
    )
    await until(w, async () => !(await window.shikaki.call('state')).running.length)
    const elapsed = performance.now() - time
    stats.ten = elapsed
    stats.gap = await w.evaluate(() => Math.max(...window.hitches))
    // Each request first remembers every file, twice, so that it can be taken back. The window never waits for it.
    assert.ok(
      stats.boot < 6000 && stats.diff < 2000 && stats.files < 2000 && stats.ten < 10000 && stats.gap < 300
    )
    assert.ok(stats.lines > 0 && stats.lines < 100 && stats.rows > 0 && stats.rows < 100)
    const results = await w.evaluate(async () =>
      Promise.all(
        Array.from({ length: 10 }, async (_, i) => {
          const state = await window.shikaki.call('state', { sid: i + 2 })
          return (
            state.messages.at(-1)?.role === 'assistant' && state.messages.at(-1).body.includes('file-123')
          )
        })
      )
    )
    assert.ok(results.every(Boolean))
    await w.locator('.fileList').evaluate((el) => (el.scrollTop = el.scrollHeight))
    await w.locator('button.fileRow').filter({ hasText: 'file-49999.txt' }).waitFor()
    const directory = await w.locator('.fileRow').count()
    assert.ok(directory > 0 && directory < 100)
    console.log(JSON.stringify({ ...stats, sessions: results.length, directory }))
  } finally {
    await app?.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
bench().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
