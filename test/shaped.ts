const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
type Host = import('electron').WebContentsView

/** Changing how something looks: on a page of the browser, and in a file that is shown the way it looks. */
const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Orbit</title>
    <link rel="stylesheet" href="css/site.css" />
  </head>
  <body>
    <header class="top"><b>Orbit</b><nav><a href="/plans">Plans</a><a href="/help">Help</a></nav></header>
    <main>
      <!-- the first thing people see -->
      <h1 class="title">Keep   every
        hour &amp; minute</h1>
      <p class="lead">Rooms, people and hours in one place.</p>
      <button class="go" onclick="document.title='pressed'">Start now</button>
      <div class="cards"><article>One</article><article>Two</article><article>Three</article></div>
      <img src="pictures/a.png" alt="A" width="120" height="60">
      <p id="made"></p>
    </main>
    <script src="app.js"></script>
  </body>
</html>
`
const css = `body{margin:0;font:16px/1.6 system-ui;color:#33241f;background:#fbf6f1}
.top{display:flex;justify-content:space-between;padding:14px 28px;background:#fff;border-bottom:1px solid #e6dcd4}
nav{display:flex;gap:16px}main{padding:28px}.title{font-size:34px;line-height:1.2;margin:0 0 10px;color:#7a3b1d}
.go{padding:10px 18px;border:0;border-radius:8px;color:#fff;background:#7a3b1d !important;font:600 15px system-ui}
.cards{display:flex;gap:12px;margin:22px 0}article{flex:1;padding:18px;border-radius:10px;background:#fff}`

async function main() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'shaped-')))
  const home = path.join(root, 'home')
  const project = path.join(root, 'Orbit')
  for (const x of [home, project, path.join(project, 'css'), path.join(project, 'pictures')]) fs.mkdirSync(x)
  const file = path.join(project, 'index.html')
  fs.writeFileSync(file, html)
  fs.writeFileSync(path.join(project, 'css/site.css'), css)
  fs.writeFileSync(path.join(project, '.env'), 'KEY=mango')
  fs.writeFileSync(
    path.join(project, 'app.js'),
    `document.getElementById('made').textContent = 'Made by a script'
fetch('/.env').then((r) => r.text(), () => 'nothing').then((x) => { document.documentElement.dataset.env = x })`
  )
  const dot = (rgb: string) =>
    Buffer.from(
      {
        a: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
      }['a'] + rgb.slice(0, 0),
      'base64'
    )
  for (const x of ['a', 'b']) fs.writeFileSync(path.join(project, `pictures/${x}.png`), dot(x))
  const server = http.createServer((req, res) => {
    const name = req.url === '/' || !req.url ? 'index.html' : req.url.slice(1).split('?')[0]
    const at = path.join(project, name)
    if (!fs.existsSync(at) || !fs.statSync(at).isFile()) return res.writeHead(404).end()
    res.writeHead(200, {
      'Content-Type':
        { html: 'text/html', css: 'text/css', js: 'text/javascript' }[name.split('.').pop()!] ?? 'image/png'
    })
    res.end(fs.readFileSync(at))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const { port } = server.address() as import('node:net').AddressInfo
  const here = `http://localhost:${port}/`
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  require('./fixtureTrust.ts')(store, project)
  store.set('active', sid)
  store.db.close()
  const app = await _electron.launch({
    args: [
      '.',
      '--user-data-dir=' + home,
      '--disable-background-networking',
      '--disable-backgrounding-occluded-windows'
    ],
    env: {
      ...process.env,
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
  const id = (value: string) => w.locator(`[data-id="${value}"]:visible`).first()
  const until = async <T>(read: () => Promise<T>, right: (value: T) => boolean, what: string) => {
    let last: T | undefined
    for (let i = 0; i < 80; i++) {
      last = await read().catch(() => undefined)
      if (last !== undefined && right(last)) return last
      await new Promise((ok) => setTimeout(ok, 100))
    }
    throw Error(what + ': ' + JSON.stringify(last))
  }
  type Press =
    | { on: string; times?: number; shift?: boolean; drag?: [number, number]; alt?: boolean; pull?: 'corner' }
    | { key: string; with?: ('meta' | 'control' | 'shift')[] }
    | { type: string }
  /** Does something in the page that is seen right now, the way a hand would, and reads from it. */
  const inside = <T>(code: string, press?: Press) =>
    app.evaluate(
      async ({ BrowserWindow }, { code, press }) => {
        const seen = () =>
          (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).find(
            (v) => v.getVisible() && v.getBounds().width > 0
          )
        for (let i = 0; i < 40 && !seen(); i++) await new Promise((ok) => setTimeout(ok, 50))
        const wc = seen()?.webContents
        if (!wc) throw Error('No page is shown')
        const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
        if (press && 'type' in press) {
          wc.focus()
          await wc.insertText(press.type)
        } else if (press && 'key' in press) {
          wc.focus()
          const modifiers = press.with ?? []
          wc.sendInputEvent({ type: 'keyDown', keyCode: press.key, modifiers })
          wc.sendInputEvent({ type: 'keyUp', keyCode: press.key, modifiers })
        } else if (press) {
          const at = await wc.executeJavaScript(
            `(() => { const e = document.querySelector(${JSON.stringify(press.on)}); e.scrollIntoView({block:'nearest'}); const r = e.getBoundingClientRect(); return ${press.pull ? '{ x: Math.round(r.right + 1), y: Math.round(r.bottom + 1) }' : '{ x: Math.round(r.x + Math.min(r.width / 2, 40)), y: Math.round(r.y + r.height / 2) }'} })()`
          )
          // A page laid out wider than its place is shown smaller.
          const by = seen()!.getBounds().width / (await wc.executeJavaScript('innerWidth'))
          at.x = Math.round(at.x * by)
          at.y = Math.round(at.y * by)
          const modifiers = [
            ...(press.shift ? ['shift' as const] : []),
            ...(press.alt ? ['alt' as const] : [])
          ]
          wc.sendInputEvent({ type: 'mouseMove', ...at, modifiers })
          await wait(60)
          for (let n = 1; n <= (press.times ?? 1); n++) {
            wc.sendInputEvent({ type: 'mouseDown', ...at, button: 'left', clickCount: n, modifiers })
            if (press.drag)
              for (const part of [0.3, 0.7, 1]) {
                wc.sendInputEvent({
                  type: 'mouseMove',
                  x: Math.round(at.x + press.drag[0] * part),
                  y: Math.round(at.y + press.drag[1] * part),
                  button: 'left',
                  modifiers: [...modifiers, 'leftbuttondown']
                })
                await wait(30)
              }
            const [dx, dy] = press.drag ?? [0, 0]
            wc.sendInputEvent({
              type: 'mouseUp',
              x: at.x + dx,
              y: at.y + dy,
              button: 'left',
              clickCount: n,
              modifiers
            })
          }
        }
        await wait(press ? 120 : 0)
        return Promise.race([
          wc.executeJavaScript(code),
          new Promise((_, no) => setTimeout(() => no(Error('No answer')), 5000))
        ])
      },
      { code, press }
    ) as Promise<T>
  const hand = (press: Press) => inside('1', press)
  const css1 = (selector: string, name: string) =>
    inside<string>(
      `getComputedStyle(document.querySelector(${JSON.stringify(selector)})).getPropertyValue('${name}')`
    )
  const becomes = (selector: string, name: string, value: string | RegExp) =>
    until(
      () => css1(selector, name),
      (x) => (typeof value === 'string' ? x === value : value.test(x)),
      `${selector} ${name}`
    )
  const picked = (text: string) => w.locator('.lookHead code', { hasText: text }).waitFor()
  const number = async (name: string, value: string) => {
    await id('look-' + name)
      .locator('input')
      .fill(value)
    await id('look-' + name)
      .locator('input')
      .press('Enter')
  }
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) {
      await picture(w, path.join(process.env.SCENE_DIR, name + '.png'))
      const data = await app.evaluate(async ({ BrowserWindow }) => {
        const view = (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).find((v) =>
          v.getVisible()
        )
        return (await view?.webContents.capturePage())?.toPNG().toString('base64') ?? ''
      })
      fs.writeFileSync(path.join(process.env.SCENE_DIR, name + '-page.png'), Buffer.from(data, 'base64'))
    }
    assert.ok(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const writing = () =>
    until(() => inside<boolean>('!!document.querySelector("[contenteditable]")'), Boolean, 'a place to write')
  const draft = () => w.locator('.composer textarea').inputValue()
  const read = () => fs.readFileSync(file, 'utf8')
  const step = (name: string) => console.log('·', name)
  try {
    await w.locator('button[data-mode=development]').click()
    step('a page of the browser')
    await id('preview').click()
    await w.locator('.browser-url').fill(here)
    await w.locator('.browser-url').press('Enter')
    await until(
      () => inside<string>('document.title'),
      (x) => x === 'Orbit',
      'the page'
    )
    await until(
      () => css1('.title', 'font-size'),
      (x) => x === '34px',
      'its style'
    )
    const was = await inside<string>('document.body.outerHTML')
    await id('pageLooks').click()
    await w.locator('.lookDock').waitFor()
    // Nothing the page would do itself happens now.
    await hand({ on: '.go' })
    await picked('button.go')
    assert.equal(await inside('document.title'), 'Orbit')
    await shot('shaped-page')
    // The rule of the page insists on its own color, and gives way nevertheless.
    await id('lookTab-fill').click()
    await id('look-background-color').locator('input').fill('#1d5c7a')
    await id('look-background-color').locator('input').press('Enter')
    await becomes('.go', 'background-color', 'rgb(29, 92, 122)')
    await number('border-radius', '24')
    await becomes('.go', 'border-top-left-radius', '24px')
    await id('look-background-color').locator('.lookSwatch').click()
    await shot('shaped-colors')
    await w.locator('.lookPalette .lookSwatch').first().click()
    await becomes('.go', 'background-color', /^rgb\((?!29, 92)/)
    await id('lookUndo').click()
    await becomes('.go', 'background-color', 'rgb(29, 92, 122)')
    await id('lookBefore').click()
    await becomes('.go', 'background-color', 'rgb(122, 59, 29)')
    await id('lookBefore').click()
    await becomes('.go', 'background-color', 'rgb(29, 92, 122)')

    step('texts are written over where they stand')
    await hand({ on: '.lead', times: 2 })
    await writing()
    await inside('getSelection().selectAllChildren(document.querySelector("[contenteditable]"))')
    await hand({ type: 'Every room, every hour.' })
    await hand({ key: 'Return' })
    await until(
      () => inside<string>('document.querySelector(".lead").textContent'),
      (x) => x === 'Every room, every hour.',
      'the new words'
    )
    assert.equal(await inside('document.querySelector(".lead").childNodes.length'), 1)

    step('the hand moves, pulls and picks several')
    await hand({ on: '.title', drag: [60, 24] })
    await picked('h1.title')
    const moved = await until(
      () => css1('.title', 'translate'),
      (x) => x !== 'none',
      'the move'
    )
    assert.match(moved, /^[\d.]+px [\d.]+px$/)
    await hand({ key: 'Right' })
    await until(
      () => css1('.title', 'translate'),
      (x) => parseFloat(x) === parseFloat(moved) + 1,
      'one step'
    )
    await hand({ key: 'z', with: [process.platform === 'darwin' ? 'meta' : 'control'] })
    await until(
      () => css1('.title', 'translate'),
      (x) => x === moved,
      'the step taken back'
    )
    await hand({ on: 'article:nth-of-type(1)' })
    await picked('article')
    await hand({ on: 'article:nth-of-type(2)', shift: true })
    await w.locator('.lookHead code', { hasText: '2' }).waitFor()
    await id('lookTab-space').click()
    await number('padding', '30')
    await becomes('article:nth-of-type(2)', 'padding-left', '30px')
    assert.equal(await css1('article:nth-of-type(3)', 'padding-left'), '18px')
    await hand({ on: 'article:nth-of-type(3)' })
    await id('lookUp').click()
    await picked('div.cards')
    await id('lookTab-row').click()
    await number('gap', '40')
    await becomes('.cards', 'column-gap', '40px')
    await hand({ on: 'img' })
    await picked('img')
    await id('lookPictures').click()
    await w.locator('.lookShots button[title="pictures/b.png"]:enabled').click()
    await until(
      () => inside<string>('document.querySelector("img").src'),
      (x) => x.startsWith('data:image/png'),
      'the other picture'
    )
    await hand({ on: 'img' })
    await hand({ on: 'nav a:nth-of-type(2)' })
    await hand({ key: 'Delete' })
    await becomes('nav a:nth-of-type(2)', 'display', 'none')
    await hand({ on: '.go' })
    await hand({ on: '.lead', alt: true })
    await shot('shaped-many')
    await id('lookTab-changes').click()
    assert.equal(await w.locator('.lookList li').count(), 8)
    await shot('shaped-changes')

    step('it leaves as a request, and the page is what it was')
    await w.locator('.lookFoot input').fill('The mood should stay calm.')
    await id('lookAttach').click()
    const asked = await until(draft, (x) => x.includes('calm'), 'the request')
    for (const part of [
      here + ' (',
      '`body > main > button.go`',
      '- background-color: rgb(122, 59, 29) → #1d5c7a',
      '- border-radius: 8px → 24px',
      '“Rooms, people and hours in one place.” → “Every room, every hour.”',
      '- padding: 18px → 30px',
      '- gap: 12px → 40px',
      'a.png → pictures/b.png',
      'The mood should stay calm.'
    ])
      assert.ok(asked.includes(part), part + '\n' + asked)
    assert.equal(asked.split('- padding: 18px → 30px').length, 2, 'said once for both')
    // Told already, so nobody is asked.
    await id('lookEnd').click()
    await w.locator('.lookDock').waitFor({ state: 'detached' })
    await until(
      () => inside<string>('document.body.outerHTML'),
      (x) => x === was,
      'the page as it was'
    )
    assert.equal(read(), html)
    // Something nobody was told of is only thrown away when the person says so.
    await id('pageLooks').click()
    await hand({ on: '.go' })
    await picked('button.go')
    await number('font-size', '20')
    await becomes('.go', 'font-size', '20px')
    await id('reloadPage').click()
    const ask = w.locator('dialog.verify')
    await ask.waitFor()
    await ask.locator('[data-id=cancelDecision]').click()
    await ask.waitFor({ state: 'detached' })
    await becomes('.go', 'font-size', '20px')
    await id('reloadPage').click()
    await ask.locator('[data-id=acceptDecision]').click()
    await w.locator('.lookDock').waitFor({ state: 'detached' })
    await becomes('.go', 'font-size', '15px')

    step('a file the way it looks')
    await id('treeToggle').click()
    await w
      .locator('.explorer [data-file="index.html"], .explorer button', { hasText: 'index.html' })
      .first()
      .click()
    await id('looks').click()
    await until(
      () => inside<string>('location.protocol'),
      (x) => x === 'shikaki-paper:',
      'the file'
    )
    await becomes('.title', 'font-size', '34px')
    await until(
      () => inside<string>('document.querySelector("#made").textContent'),
      (x) => x === 'Made by a script',
      'its script'
    )
    // Its scripts cannot read what lies beside it.
    await until(
      () => inside<string>('document.documentElement.dataset.env'),
      (x) => x === 'nothing',
      'no secrets'
    )
    await until(
      async () => w.locator('.lookDock').count(),
      (x) => x === 1,
      'the fields'
    )
    // A value that was typed for one element stays with it when the next one is pressed.
    await hand({ on: '.title' })
    await picked('h1.title')
    await id('lookTab-text').click()
    await id('look-font-size').locator('input').fill('44')
    await hand({ on: '.go' })
    await picked('button.go')
    await becomes('.title', 'font-size', '44px')
    assert.notEqual(await css1('.go', 'font-size'), '44px')
    await id('lookUndo').click()
    await becomes('.title', 'font-size', '34px')
    await hand({ on: '.title' })
    await picked('h1.title')
    await id('lookTab-text').click()
    await number('font-size', '48')
    await becomes('.title', 'font-size', '48px')
    await shot('shaped-file')
    await id('saveFile').waitFor()
    assert.equal(read(), html, 'nothing is written before it is saved')
    await hand({ on: '.title', times: 2 })
    await writing()
    // Something that ends its movement elsewhere in the window does not end the writing.
    await w.evaluate(() => document.dispatchEvent(new TransitionEvent('transitionend')))
    await inside('new Promise((ok) => setTimeout(ok, 300))')
    await writing()
    await inside('getSelection().selectAllChildren(document.querySelector("[contenteditable]"))')
    await hand({ type: 'Keep every day & minute' })
    await hand({ key: 'Return' })
    // Made by the script, so it is not in the file.
    await hand({ on: '#made' })
    await until(
      () => inside<string>('document.querySelector("#made").textContent'),
      (x) => x === 'Made by a script',
      'the line'
    )
    // The same key as everywhere, pressed in the page.
    await hand({ key: 's', with: [process.platform === 'darwin' ? 'meta' : 'control'] })
    const wanted = html
      .replace('<h1 class="title">', '<h1 class="title" style="font-size: 48px">')
      .replace('Keep   every\n        hour &amp;', 'Keep   every\n        day &amp;')
    await until(
      async () => read(),
      (x) => x !== html,
      'the saved file'
    )
    const wrote = read()
    assert.equal(wrote.replace(/<h1[^]*<\/h1>/, ''), html.replace(/<h1[^]*<\/h1>/, ''))
    assert.equal(wrote.replace(/ style="[^"]*"/, ''), wanted.replace(/ style="[^"]*"/, ''))
    assert.match(wrote, /style="font-size: 48px"/)
    // Taking back also works after another tab was in front.
    await w.locator('.tabStrip [data-tab=browser]').click()
    await w.locator('.tabStrip [data-tab=file]').click()
    await w.locator('.lookDock').waitFor()
    await id('lookUndo').click()
    await until(
      () => inside<string>('document.querySelector(".title").textContent'),
      (x) => /hour/.test(x),
      'the old words'
    )
    await id('saveFile').click()
    await until(
      async () => read(),
      (x) => x.includes('hour'),
      'the old words in the file'
    )

    step('someone else writes the same file')
    await id('lookTab-text').click()
    await hand({ on: '.lead' })
    await number('font-size', '22')
    await id('saveFile').waitFor()
    fs.writeFileSync(file, read().replace('Start now', 'Begin'))
    await id('stale').click()
    await w.locator('.menu [data-id=takeMine]').waitFor()
    await shot('shaped-both')
    await w.locator('.menu [data-id=takeMine]').click()
    await until(
      async () => read(),
      (x) => /22px/.test(x) && x.includes('Start now'),
      'what was written here'
    )
    fs.writeFileSync(file, read().replace('Start now', 'Begin'))
    // Without changes of its own the view follows.
    await until(
      () => inside<string>('document.querySelector(".go").textContent'),
      (x) => x === 'Begin',
      'what someone else wrote'
    )
    await id('paperWide').click()
    await w.locator('.menu [data-id=wide-1280]').click()
    await until(
      () => inside<number>('innerWidth'),
      (x) => x === 1280,
      'the width of a computer'
    )
    await hand({ on: '.go' })
    await picked('button.go')
    await shot('shaped-wide')
    await id('looks').click()
    await w.locator('.cm-content').waitFor()
    console.log('shaped ok')
  } finally {
    // After a failure the app would ask what to do with the changes, and wait for ever.
    await app.evaluate(({ app }) => setTimeout(() => app.exit(), 4000)).catch(() => undefined)
    await app.close().catch(() => undefined)
    server.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
