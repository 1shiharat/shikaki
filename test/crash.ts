const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  path = require('node:path')
const home = fs.mkdtempSync(path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'restart-'))
const s = require('../dist/main/storage/store.js').open(home + '/studio.db')
s.project(home)
require('./fixtureTrust.ts')(s, home)
s.add(1, 'user', '  text\n🙂  ')
s.db.close()
const env = { ...process.env, HOME: home, SHIKAKI_HOME: home }
const args = ['.', '--user-data-dir=' + home, '--disable-background-networking']
const launch = () => (require('playwright') as typeof import('playwright'))._electron.launch({ args, env })
async function test() {
  let app = await launch()
  try {
    const w = await app.firstWindow()
    const draft = '  再起動 🙂\n続き  '
    await w.locator('.composer textarea').fill(draft)
    await require('./until.ts')(
      w,
      async (t: string) => (await window.shikaki.call('state')).draft === t,
      draft
    )
    const second = require('node:child_process').spawn(require('electron'), args, { env, stdio: 'ignore' })
    const timer = setTimeout(() => second.kill(), 5000)
    const code = await new Promise((resolve) => second.on('exit', resolve))
    clearTimeout(timer)
    assert.equal(code, 0)
    assert.equal(await w.locator('.composer textarea').inputValue(), draft)
    const processRef = app.process()
    const exit = new Promise((ok) => processRef.once('exit', ok))
    processRef.kill('SIGKILL')
    await exit
    app = await launch()
    const next = await app.firstWindow()
    await next.locator('article.user').waitFor()
    await require('./until.ts')(
      next,
      (t: string) => document.querySelector<HTMLInputElement>('.composer textarea')?.value === t,
      draft
    )
    assert.equal(
      await next.evaluate(async () => (await window.shikaki.call('state')).messages[0].body),
      '  text\n🙂  '
    )
    const newer = draft + '  追加  '
    await next.evaluate((value) => {
      localStorage.setItem('draft:1', value)
      localStorage.setItem('unsaved:1', '1')
    }, newer)
    await next.reload()
    await require('./until.ts')(
      next,
      async (value: string) => (await window.shikaki.call('state')).draft === value,
      newer
    )
    assert.equal(await next.locator('.composer textarea').inputValue(), newer)
    console.log('single instance, hard restart, exact Unicode and whitespace OK')
  } finally {
    await app.close().catch(() => {})
  }
}
test()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => fs.rmSync(home, { recursive: true, force: true }))
