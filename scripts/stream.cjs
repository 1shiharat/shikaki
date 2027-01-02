const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'stream-'))
async function run() {
  const s = require('../dist/main/storage/store.js').open(home + '/studio.db')
  const sid = s.project(home)
  require('../test/fixtureTrust.ts')(s, home)
  fs.writeFileSync(
    path.join(home, 'pi'),
    '#!' +
      process.execPath +
      '\n' +
      "let n=0;const timer=setInterval(()=>{process.stdout.write('data '.repeat(400)+'\\n');if(++n===160)clearInterval(timer)},20)",
    { mode: 0o755 }
  )
  s.transaction(() => {
    for (let n = 0; n < 10000; n++) s.add(sid, n % 2 ? 'assistant' : 'user', 'Example ' + n)
    s.run("update threads set title='Studio',provider='pi'")
    for (let n = 1; n < 2000; n++) s.create(1, 'pi', 'Run ' + n)
    const { editKey } = require('../dist/shared/catalog.js')
    for (let id = 1; id <= 10; id++) s.set(editKey(id, 'pi'), 'full')
    s.set('active', sid)
  })
  s.db.close()
  const app = await require('playwright')._electron.launch({
    args: ['.', '--user-data-dir=' + home],
    env: {
      ...process.env,
      SHIKAKI_CLI_PATH: home,
      SHIKAKI_TEST_AI: '1',
      HOME: home,
      SHIKAKI_HOME: home,
      PATH: home + path.delimiter + process.env.PATH
    }
  })
  try {
    const w = await app.firstWindow()
    await w.locator('article').last().waitFor()
    const measurements = await w.evaluate(async () => {
      const frame = () => new Promise((ok) => requestAnimationFrame(ok))
      async function measure(f, check) {
        const start = performance.now()
        f()
        while (!check()) {
          await frame()
          if (performance.now() - start > 8000) throw Error('Timeout ' + String(check))
        }
        await frame()
        return performance.now() - start
      }
      const shown = () => document.querySelectorAll('aside .rowMain.thread')
      const field = document.querySelector('aside input[type=search]')
      const filter = await measure(
        () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'Run 1999')
          field.dispatchEvent(new Event('input', { bubbles: true }))
        },
        () => shown().length === 1
      )
      const change = await measure(
        () => shown()[0].click(),
        () => document.querySelector('.chatTitle strong').textContent === 'Run 1999'
      )
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'Studio')
      field.dispatchEvent(new Event('input', { bubbles: true }))
      await frame()
      await frame()
      const load = await measure(
        () => shown()[0].click(),
        () =>
          document.querySelector('.chatTitle strong').textContent === 'Studio' &&
          document.querySelector('article')
      )
      const box = document.querySelector('.composer .cm-content')
      box.focus()
      window.lag = []
      box.addEventListener('input', (e) => {
        requestAnimationFrame(() => window.lag.push(performance.now() - e.timeStamp))
      })
      return {
        first:
          performance.getEntriesByName('chat-ready')[0]?.startTime -
          performance.getEntriesByName('chat-start')[0]?.startTime,
        filter,
        change,
        load
      }
    })
    await w.evaluate(() =>
      Promise.all(
        Array.from({ length: 10 }, (_, i) => window.shikaki.call('send', { sid: i + 1, body: 'stream' }))
      )
    )
    const count = await w.evaluate(async () => (await window.shikaki.call('state')).running.length)
    assert.equal(count, 10)
    for (let i = 0; i < 60; i++) {
      await w.keyboard.press('x')
      await w.waitForTimeout(30)
    }
    const lag = await w.evaluate(() => window.lag.sort((a, b) => a - b))
    console.log({ ...measurements, samples: lag.length, p95: lag[56], max: lag.at(-1) })
    await require('../test/until.ts')(w, async () => !(await window.shikaki.call('state')).running.length)
    assert.equal((await require('../test/writing.ts')(w).inputValue()).length, 60)
    assert.equal(
      await w.evaluate(async () => (await window.shikaki.call('state')).messages.at(-1).body.length),
      320160
    )
    // Typing stays smooth while ten agents write. Only the moment they all begin may be felt.
    assert.ok(lag.length === 60 && lag[56] < 50 && lag.at(-1) < 300)
    assert.ok(measurements.first < 2000 && measurements.filter < 200)
    assert.ok(measurements.change < 800 && measurements.load < 800)
  } finally {
    await app.close()
  }
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => fs.rmSync(home, { recursive: true, force: true }))
