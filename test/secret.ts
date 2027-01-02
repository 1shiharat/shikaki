const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { noteLayer, writeNote } = require('./noteLayer.ts') as import('./noteLayer').NoteLayers
type Host = import('electron').WebContentsView

/** Pages that leave nothing behind, and pages of a project under work: errors, new files, their words. */
const page = (title: string, body: string) => `<!doctype html><html lang="en"><meta charset="utf-8">
<title>${title}</title><link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><title>${title}</title></svg>">
<style>body{margin:0;font:16px/1.6 system-ui;padding:28px;color:#33241f;background:#fbf6f1}</style>
<h1>${title}</h1>${body}</html>`
/** Every file below a folder that holds one of these words, in the ways text is written down. */
function traces(folder: string, words: string[]) {
  const wanted = words.flatMap((x) => [Buffer.from(x, 'utf8'), Buffer.from(x, 'utf16le')])
  return fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((x) => x.isFile())
    .map((x) => path.join(x.parentPath, x.name))
    .filter((file) => {
      if (words.some((x) => path.relative(folder, file).includes(x))) return true
      const data = fs.readFileSync(file)
      return wanted.some((x) => data.includes(x))
    })
}

async function main() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'secret-')))
  const home = path.join(root, 'home')
  const project = path.join(root, 'Orbit')
  const folder = path.join(root, 'Saved')
  for (const x of [home, project, folder]) fs.mkdirSync(x)
  const write = (text: string) =>
    fs.writeFileSync(
      path.join(project, 'index.html'),
      page(
        'Orbit',
        `<p id="words">${text}</p><label>Name <input id="name"></label><script src="/app.js"></script>`
      )
    )
  write('First words')
  fs.writeFileSync(
    path.join(project, 'app.js'),
    "console.error('No room left');console.error('No room left');console.warn('only a hint');setTimeout(()=>{throw new Error('Out of paper')})"
  )
  let echo = false
  const server = http.createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0]
    const html = (text: string, more: Record<string, string> = {}) => {
      res.writeHead(200, { 'Content-Type': 'text/html', ...more })
      res.end(text)
    }
    if (host === 'localhost') {
      const file = req.url === '/app.js' ? 'app.js' : 'index.html'
      if (echo) fs.writeFileSync(path.join(project, 'seen.txt'), String(Math.random()))
      res.writeHead(200, { 'Content-Type': file === 'app.js' ? 'text/javascript' : 'text/html' })
      return res.end(fs.readFileSync(path.join(project, file)))
    }
    if (req.url === '/moonflower.csv') {
      res.writeHead(200, {
        'Content-Type': 'text/csv',
        'Content-Disposition': 'attachment; filename="petals.csv"'
      })
      return res.end('petal\n')
    }
    const name = host.startsWith('plain') ? 'Plainmarker' : 'Moonflower'
    // The words that are looked for later stand on the secret pages only.
    const to = host.startsWith('plain') ? '/next' : '/moonflower-next'
    html(
      page(
        name,
        `<p id="who">${/who=mika/.test(req.headers.cookie ?? '') ? 'Known' : 'Unknown'}</p>
        <a id="next" href="${to}" target="_blank">Next</a> ${to === '/next' ? '' : '<a id="file" href="/moonflower.csv">File</a>'}
        <button id="tell">Notify me</button><p id="state"></p>
        <script>localStorage.setItem('${name}','${name}');
        tell.onclick=()=>Notification.requestPermission().then((x)=>state.textContent='notify '+x)</script>`
      ),
      { 'Set-Cookie': 'who=mika; Max-Age=9999; Path=/', 'Cache-Control': 'max-age=9999' }
    )
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const { port } = server.address() as import('node:net').AddressInfo
  const garden = `http://moonflower.example:${port}/`
  const plain = `http://plain.example:${port}/`
  const here = `http://localhost:${port}/`
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  require('./fixtureTrust.ts')(store, project)
  store.set('active', sid)
  store.db.close()
  const start = async () => {
    const app = await _electron.launch({
      args: [
        '.',
        '--user-data-dir=' + home,
        '--disable-background-networking',
        '--disable-backgrounding-occluded-windows',
        // Nothing of this test leaves the computer, whatever address is typed.
        '--host-resolver-rules=MAP * 127.0.0.1',
        '--unsafely-treat-insecure-origin-as-secure=' + garden.slice(0, -1)
      ],
      env: {
        ...process.env,
        SHIKAKI_CLI_PATH: '',
        SHIKAKI_TEST_AI: '1',
        LANG: 'ja_JP.UTF-8',
        HOME: home,
        SHIKAKI_HOME: home,
        SHIKAKI_DISABLE_LOCAL_MODEL: '1',
        SHELL: '/bin/sh'
      }
    })
    const w = await app.firstWindow()
    w.setDefaultTimeout(12000)
    w.on('pageerror', (error) => {
      throw error
    })
    await app.evaluate(({ app }, folder) => app.setPath('downloads', folder), folder)
    return { app, w }
  }
  let { app, w } = await start()
  const id = (value: string) => w.locator(`[data-id="${value}"]:visible`).first()
  const tabs = () => w.locator('.tabStrip [data-tab=browser]')
  const pane = () => w.locator('.browserPane:not([hidden])')
  const field = () => pane().locator('.browser-url')
  const draft = () => writing(w).inputValue()
  const until = async <T>(read: () => Promise<T>, right: (value: T) => boolean, what: string) => {
    let last: T | undefined
    for (let i = 0; i < 80; i++) {
      last = await read().catch(() => undefined)
      if (last !== undefined && right(last)) return last
      await new Promise((ok) => setTimeout(ok, 100))
    }
    throw Error(what + ': ' + JSON.stringify(last))
  }
  /** Runs something in the page that is seen right now. */
  const inside = <T>(
    code: string,
    press?: { selector: string; button?: 'left' | 'right' } | { type: string }
  ) =>
    app.evaluate(
      async ({ BrowserWindow }, { code, press }) => {
        const seen = () =>
          (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).find(
            (v) => v.getVisible() && v.getBounds().width > 0
          )
        for (let i = 0; i < 40 && !seen(); i++) await new Promise((ok) => setTimeout(ok, 50))
        const wc = seen()?.webContents
        if (!wc) throw Error('No page is shown')
        if (press && 'type' in press) {
          wc.focus()
          for (const letter of press.type)
            for (const type of ['keyDown', 'char', 'keyUp'] as const)
              wc.sendInputEvent({ type, keyCode: letter })
        } else if (press) {
          const { x, y } = await wc.executeJavaScript(
            `(() => { const r = document.querySelector(${JSON.stringify(press.selector)}).getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`
          )
          const button = press.button ?? 'left'
          wc.sendInputEvent({ type: 'mouseMove', x, y })
          wc.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 1 })
          wc.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 1 })
        }
        return Promise.race([
          wc.executeJavaScript(code),
          new Promise((_, no) => setTimeout(() => no(Error('No answer')), 5000))
        ])
      },
      { code, press }
    ) as Promise<T>
  const click = (selector: string, button?: 'right') => inside('1', { selector, button })
  const shows = (selector: string, text: string) =>
    until(
      () => inside<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`),
      (got) => got.includes(text),
      selector + ' ' + text
    )
  const go = async (url: string) => {
    await field().fill(url)
    await field().press('Enter')
  }
  const call = (key: string, value?: unknown) =>
    w.evaluate(([key, value]) => window.shikaki.call(key as 'places', value as { typed: string }), [
      key,
      value
    ] as const)
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(w, path.join(process.env.SCENE_DIR, name + '.png'))
    assert.ok(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const more = async (item: string) => {
    await pane().locator('[data-id=browserMore]').click()
    await w.locator(`.menu [data-id=${item}]`).click()
  }
  try {
    await w.locator('button[data-mode=development]').click()
    await w.keyboard.press('ControlOrMeta+Shift+n')
    await pane().locator('.secretMark').waitFor()
    await shot('secret-start')
    await go(garden + 'moonflower')
    await shows('#who', 'Unknown')
    await go(garden + 'moonflower-again')
    await shows('#who', 'Known')
    assert.equal(await tabs().count(), 1)
    // Asked every time, because nothing about it is written down.
    await click('#tell')
    await w.locator('.pageAsk[data-kind=power]').waitFor()
    assert.equal(await w.locator('.pageAsk [data-id=askAlways], .pageAsk [data-id=askNever]').count(), 0)
    await shot('secret-page')
    await id('askOnce').click()
    await shows('#state', 'notify granted')
    // What is written on it stays in memory as long as it does.
    await id('pickElement').click()
    const layer = await noteLayer(app)
    await writeNote(layer, { x: 60, y: 60 }, 'moonflower wish')
    assert.equal(await layer.locator('.noteBar .noteCount').innerText(), '1')
    await id('pickElement').click()
    await w.locator('[data-id=pickElement][aria-pressed=false]').waitFor()
    await click('#file')
    await w.locator('.toast', { hasText: 'petals.csv' }).waitFor()
    // The system remembers where a file came from. For this one it must not.
    if (process.platform === 'darwin')
      assert.doesNotMatch(
        require('node:child_process').execFileSync('xattr', ['-lx', path.join(folder, 'petals.csv')], {
          encoding: 'latin1'
        }) +
          require('node:child_process').execFileSync('xattr', ['-l', path.join(folder, 'petals.csv')], {
            encoding: 'latin1'
          }),
        /moonflower/i
      )
    // What it opens is secret as well.
    await click('#next')
    await until(
      () => tabs().count(),
      (n) => n === 2,
      'the second page'
    )
    await shows('#who', 'Known')
    await pane().locator('.secretMark').waitFor()
    await field().focus()
    await w.keyboard.press('ControlOrMeta+=')
    await id('zoomReset').filter({ hasText: '110%' }).waitFor()
    // An ordinary page beside it knows nothing of it, and is kept as ever.
    await w.keyboard.press('ControlOrMeta+t')
    await w.locator('.browserPane:not([hidden])[data-secret=false]').waitFor()
    await go(plain)
    await shows('#who', 'Unknown')
    assert.deepEqual(await call('places', { typed: 'moonflower' }), [])
    await until(
      () => call('places', { typed: 'plain' }),
      (x) => x.length > 0,
      'the ordinary history'
    )
    assert.ok(!JSON.stringify(await call('sites')).includes('moonflower'))
    // From an ordinary page to a secret one
    await click('#next', 'right')
    await w.locator('.menu [data-id=openInSecret]').click()
    await until(
      () => tabs().count(),
      (n) => n === 4,
      'the secret page of a link'
    )
    // It does not know who the person is on the ordinary page.
    await shows('#who', 'Unknown')
    await field().focus()
    await w.keyboard.press('ControlOrMeta+w')
    await until(
      () => tabs().count(),
      (n) => n === 3,
      'the closed page'
    )
    // Closing the last one ends all of it.
    for (const n of [2, 1]) {
      await tabs().filter({ hasText: 'Moonflower' }).first().click()
      await pane().locator('.secretMark').waitFor()
      await field().focus()
      await w.keyboard.press('ControlOrMeta+w')
      await until(
        () => tabs().count(),
        (x) => x === n,
        'closed secret pages'
      )
    }
    assert.ok(!JSON.stringify(await call('downloads')).includes('petals'))
    await w.locator('.tabStrip [data-id=addTab]').click()
    await w.locator('.menu [data-id=add-secret]').waitFor()
    assert.equal(await w.locator('.menu', { hasText: 'Moonflower' }).count(), 0)
    await w.locator('.menu [data-id=add-secret]').click()
    await go(garden + 'moonflower')
    await shows('#who', 'Unknown')

    // The window begins anew, also while such a page is open.
    await app.close()
    assert.deepEqual(traces(home, ['Moonflower', 'moonflower', 'petals.csv']), [])
    assert.ok(traces(home, ['Plainmarker']).length > 0)
    ;({ app, w } = await start())
    await tabs().filter({ hasText: 'Plainmarker' }).waitFor()
    assert.equal(await tabs().count(), 1)

    // A page under development: its errors go to the conversation with one press.
    await go(here)
    await shows('#words', 'First words')
    const mark = pane().locator('[data-id=pageErrors]')
    await mark.filter({ hasText: '2' }).waitFor()
    await mark.click()
    await w.locator('.troublePanel:popover-open li').nth(1).waitFor()
    await shot('secret-errors')
    await w.locator('.troublePanel [data-id=tellErrors]').click()
    const told = await draft()
    assert.match(told, /No room left\n {4}http:\/\/localhost:\d+\/app\.js:\d+\n {4}×2/)
    assert.match(told, /Out of paper/)
    assert.doesNotMatch(told, /only a hint/)

    // It follows the files of the project.
    await more('followFiles')
    await pane().locator('[data-id=followOff]').waitFor()
    await new Promise((ok) => setTimeout(ok, 400))
    write('Second words')
    await shows('#words', 'Second words')
    await new Promise((ok) => setTimeout(ok, 1600))
    await inside(`document.querySelector('#name').focus()`)
    await inside('1', { type: 'Mika' })
    assert.equal(await inside(`document.querySelector('#name').value`), 'Mika')
    write('Third words')
    await id('filesHeld').waitFor()
    await shot('secret-held')
    assert.equal(await inside(`document.querySelector('#name').value`), 'Mika')
    await id('filesHeld').locator('button').click()
    await shows('#words', 'Third words')
    await id('filesHeld').waitFor({ state: 'detached' })
    // A page whose server writes files with every request must not go round for ever.
    await new Promise((ok) => setTimeout(ok, 1600))
    echo = true
    write('Fourth words')
    await pane().locator('[data-id=followOff]').waitFor({ state: 'detached' })
    echo = false
    await shows('#words', 'Fourth words')

    // Only so many pages stay awake. The one with something written in it is among them, although it is the oldest.
    await inside(`document.querySelector('#name').focus()`)
    await inside('1', { type: 'Noa' })
    await field().focus()
    await w.keyboard.press('ControlOrMeta+t')
    await until(
      () => tabs().count(),
      (n) => n === 2,
      'an empty page'
    )
    for (let page = 300; page < 309; page++) await call('preview', { sid, page, url: here })
    const asleep = async (page: number) =>
      !!((await call('browse', { sid, page })) as unknown as { state: { asleep?: boolean } }).state.asleep
    assert.deepEqual([await asleep(0), await asleep(300), await asleep(308)], [false, true, false])
    await tabs().filter({ hasText: 'Orbit' }).click()
    await shows('#words', 'Fourth words')
    assert.equal(await inside(`document.querySelector('#name').value`), 'Noa')

    // Its words go along like a file, together with what is wanted.
    await more('translatePage')
    await w.locator('.composer', { hasText: 'Orbit.txt' }).waitFor()
    await until(draft, (x) => x.includes('日本語に訳して'), 'what is wanted')
    await shot('secret-translate')
    console.log('Secret pages, errors, files that change and words of a page OK')
  } catch (error) {
    if (process.env.SCENE_DIR)
      await w
        .screenshot({ path: path.join(process.env.SCENE_DIR, 'secret-failed.png') })
        .catch(() => undefined)
    throw error
  } finally {
    await app.close().catch(() => undefined)
    server.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
