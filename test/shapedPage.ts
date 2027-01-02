import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright'

const require = createRequire(path.resolve('test/shapedPage.ts'))
const picture = require('./picture.ts')
const request = require('./writing.ts') as import('./writing').Writing
type Page = import('playwright').Page
type Host = import('electron').WebContentsView

/** A page in the browser and the file it comes from, with the hands and eyes to change how it looks. */
const usual = `<!DOCTYPE html>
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

export async function open(html = usual) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shaped-')))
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
  /** What the page asked for and when it was answered, for the day something of it does not arrive. */
  const asked: string[] = []
  const server = http.createServer((req, res) => {
    const from = Date.now()
    const line = asked.push(`${req.url} asked ${from % 1e6}`) - 1
    res.on('close', () => (asked[line] += ` ${res.statusCode} after ${Date.now() - from}`))
    const name = req.url === '/' || !req.url ? 'index.html' : req.url.slice(1).split('?')[0]
    const at = path.join(project, decodeURI(name))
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
  const id = (value: string) => w.locator(`[data-id="${value}"]:visible`).first()
  const until = async <T>(read: () => Promise<T>, right: (value: T) => boolean, what: string) => {
    let last: T | undefined
    let failed: unknown
    for (let i = 0; i < 80; i++) {
      last = await read().catch((error) => void (failed = error))
      if (last !== undefined && right(last)) return last
      await new Promise((ok) => setTimeout(ok, 100))
    }
    throw Error(what + ': ' + JSON.stringify(last), { cause: failed })
  }
  type Press =
    | {
        on: string
        times?: number
        shift?: boolean
        drag?: [number, number]
        alt?: boolean
        /** Where in it: how much of its width and height, and that many pixels further. */
        spot?: [number, number, number, number]
      }
    | { key: string; with?: ('meta' | 'control' | 'shift')[] }
    | { type: string }
  /** Does something in the page that is seen right now, the way a hand would, and reads from it. */
  const inside = <T>(code: string, press?: Press) => {
    const answer = app.evaluate(
      async ({ BrowserWindow }, { code, press }) => {
        const seen = () =>
          (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).find(
            (v) =>
              v.getVisible() &&
              v.getBounds().width > 0 &&
              !/panel\.html$|^about:/.test(v.webContents.getURL())
          )
        for (let i = 0; i < 40 && !seen(); i++) await new Promise((ok) => setTimeout(ok, 50))
        const view = seen()
        if (!view) throw Error('No page is shown')
        const wc = view.webContents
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
            `(() => { const e = document.querySelector(${JSON.stringify(press.on)}); e.scrollIntoView({block:'nearest'}); const r = e.getBoundingClientRect(); const s = ${JSON.stringify(press.spot ?? null)}; return s ? { x: r.x + r.width * s[0] + s[2], y: r.y + r.height * s[1] + s[3] } : { x: Math.round(r.x + Math.min(r.width / 2, 40)), y: Math.round(r.y + r.height / 2) } })()`
          )
          // A page laid out wider than its place is shown smaller.
          const by = view.getBounds().width / (await wc.executeJavaScript('innerWidth'))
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
        if (press) await wait(120)
        return wc.executeJavaScript(code)
      },
      { code, press }
    ) as Promise<T>
    // Counted here and not in the app: what a debugger runs there can break into its timers while they are
    // being sorted, and then the app goes round in them for ever.
    let clock: NodeJS.Timeout
    const late = new Promise<never>((_, no) => {
      clock = setTimeout(() => no(Error('No answer')), press ? 9000 : 5000)
    })
    return Promise.race([answer, late]).finally(() => clearTimeout(clock))
  }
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
  /** One of the windows over the page: the panel, the bar below, or the one for a color. */
  const part = (name: 'panel' | 'bar' | 'pop') =>
    until(
      async () => {
        for (const one of app.windows().toReversed()) {
          if (name === 'panel' ? one.url().endsWith('/panel.html') : one.url() === 'about:blank') {
            if (await one.locator(name === 'panel' ? '.looks' : '.' + name).count()) return one
          }
        }
        return undefined
      },
      (x) => !!x,
      'the window ' + name
    ) as Promise<Page>
  /** Something in the panel, whichever of its windows it stands in. */
  const at = async (value: string) => (await part('panel')).locator(`[data-id="${value}"]`).first()
  const press = async (value: string) => (await at(value)).click()
  const bar = async (value: string) => (await part('bar')).locator(`[data-id="${value}"]`).click()
  /** Whether it is over the page right now. */
  const over = () =>
    app.evaluate(({ BrowserWindow }) =>
      (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).some(
        (v) => v.getVisible() && v.webContents.getURL().endsWith('/panel.html')
      )
    )
  const picked = async (text: string) =>
    (await part('panel')).locator('[data-id=lookPicked] b', { hasText: text }).waitFor()
  const number = async (name: string, value: string) => {
    const input = (await at('look-' + name)).locator('input').first()
    await input.fill(value)
    await input.press('Enter')
  }
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) {
      await picture(w, path.join(process.env.SCENE_DIR, name + '.png'))
      const data = await app.evaluate(async ({ BrowserWindow }) => {
        const all = (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).filter((v) =>
          v.getVisible()
        )
        return Promise.all(
          all.map(async (v) => (await v.webContents.capturePage()).toPNG().toString('base64'))
        )
      })
      for (const [i, one] of data.entries())
        fs.writeFileSync(
          path.join(process.env.SCENE_DIR, `${name}-${i ? 'over' + i : 'page'}.png`),
          Buffer.from(one, 'base64')
        )
    }
    assert.ok(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const writing = () =>
    until(() => inside<boolean>('!!document.querySelector("[contenteditable]")'), Boolean, 'a place to write')
  const draft = () => request(w).inputValue()
  const read = () => fs.readFileSync(file, 'utf8')
  const step = (name: string) => console.log('·', name)
  const close = async () => {
    // After a failure the app would ask what to do with the changes, and wait for ever.
    await app.evaluate(({ app }) => setTimeout(() => app.exit(), 4000)).catch(() => undefined)
    await app.close().catch(() => undefined)
    server.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
  /** Shows the page in the browser. */
  async function browse() {
    await w.locator('button[data-mode=development]').click()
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
    ).catch(async (error: Error) => {
      const seen = await inside<string>(`JSON.stringify({
        ready: document.readyState,
        sheets: [...document.querySelectorAll('link')].map((x) => [x.href, !!x.sheet]),
        loads: performance.getEntriesByType('resource').map((x) => [x.name, x.responseStatus, x.startTime, x.duration])
      })`).catch(String)
      throw Error([error.message, seen, ...asked].join('\n'), { cause: error })
    })
  }
  /** Shows the file the way it looks. */
  async function paper() {
    await w.locator('button[data-mode=development]').click()
    await id('preview').click()
    await id('treeToggle').click()
    await w.locator('.explorer button', { hasText: 'index.html' }).first().click()
    await id('looks').click()
    await until(
      () => inside<string>('location.protocol'),
      (x) => x === 'shikaki-paper:',
      'the file'
    )
    await until(over, Boolean, 'the panel')
  }
  /** Opens the file as it is saved in a window of its own, as large as it is shown, and reads from it. */
  const reread = async <T>(code: string) => {
    const size = await inside<{ width: number; height: number }>(
      '({ width: innerWidth, height: innerHeight })'
    )
    return app.evaluate(
      async ({ BrowserWindow }, { code, size, url }) => {
        const one = new BrowserWindow({ show: false, useContentSize: true, frame: false, ...size })
        try {
          await one.loadURL(url)
          return await one.webContents.executeJavaScript(code)
        } finally {
          one.destroy()
        }
      },
      { code, size, url: here }
    ) as Promise<T>
  }
  return {
    paper,
    reread,
    app,
    w,
    id,
    until,
    inside,
    hand,
    css1,
    becomes,
    part,
    at,
    press,
    bar,
    over,
    picked,
    number,
    shot,
    writing,
    draft,
    read,
    step,
    browse,
    close,
    here,
    html,
    file
  }
}
