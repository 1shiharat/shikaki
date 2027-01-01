const packaged = require('./packaged.ts') as import('./packaged').LaunchPackage
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert = require('node:assert/strict')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')

async function smoke() {
  const executablePath = process.env.TEST_PACKAGE
  if (process.platform !== 'win32' || !executablePath) throw Error('Requires a Windows package')
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'desktop-'))
  const home = path.join(tmp, 'profile'),
    root = path.join(tmp, '資料 sample')
  fs.mkdirSync(home)
  fs.mkdirSync(root)
  const db = open(path.join(home, 'studio.db'))
  const sid = db.project(root)
  require('./fixtureTrust.ts')(db, root)
  db.db.close()
  const file = 'Hello world.txt'
  fs.writeFileSync(path.join(root, file), 'hello\r\n')
  require('node:child_process').execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: root })
  const launch = () => packaged(executablePath, tmp, home)
  try {
    const app = await launch()
    try {
      const page = await app.firstWindow()
      await page.locator('[data-id=settings]').first().waitFor()
      assert.equal(await page.locator('[data-id=voice]').count(), 0)
      // Configure round-trips the key through the real OS vault before saving.
      await page.evaluate(async () => {
        const { call } = window.shikaki
        await call('configure', {
          provider: 'OpenAI',
          url: 'https://example.org/api',
          key: crypto.randomUUID(),
          models: ['demo']
        })
        await call('clearKey', { provider: 'OpenAI' })
      })
      const result = await page.evaluate(
        async ({ sid, file }) => {
          const { call } = window.shikaki
          const original = await call('read', { sid, file })
          await call('save', { sid, file, original, body: 'saved\n' })
          const checkouts = await call('checkouts', {})
          const shells = await call('shells')
          return {
            original,
            checkout: checkouts.list[0],
            shells,
            voice: (await call('state')).canDictate
          }
        },
        { sid, file }
      )
      assert.equal(result.original, 'hello\n')
      assert.equal(result.checkout?.state, 'ready')
      assert.equal(result.checkout?.main, true)
      assert.equal(result.voice, false)
      assert.deepEqual(result.shells.slice(0, 2), ['PowerShell', 'cmd'])
      for (const shell of ['cmd', 'PowerShell'] as const) {
        const pane = shell === 'cmd' ? 0 : 1
        await page.evaluate(
          async ({ sid, pane, shell }) => {
            const { call } = window.shikaki
            await call('terminal', { sid, pane, shell })
            await call('input', { sid, pane, value: 'echo smoke > ' + shell + '.txt\r' })
          },
          { sid, pane, shell }
        )
        const marker = path.join(root, shell + '.txt')
        for (let i = 0; i < 150 && !fs.existsSync(marker); i++)
          await new Promise((resolve) => setTimeout(resolve, 100))
        assert.ok(fs.existsSync(marker), shell)
        await page.evaluate(
          async ({ sid, pane, shell }) => {
            await window.shikaki.call('terminal', { sid, pane, shell })
            await window.shikaki.call('kill', { sid, pane })
          },
          { sid, pane, shell }
        )
      }
      assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), 'saved\r\n')
      assert.equal(fs.existsSync(path.join(home, 'models', 'qwen-coder-q4.gguf')), false)
    } finally {
      await app.close()
    }
    const second = await launch()
    try {
      const w = await second.firstWindow()
      await w.locator('[data-id=settings]').first().waitFor()
      assert.ok(
        await w.evaluate(
          async (sid) => (await window.shikaki.call('state')).threads.some((t) => t.id === sid),
          sid
        )
      )
    } finally {
      await second.close()
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
  }
}
void smoke()
