const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { destination } = require('../dist/core/browser/address.js') as typeof import('../core/browser/address')
type Host = import('electron').WebContentsView

/** Uses the browser the way people use any other one. Every site is played by one server on this computer. */
const icon =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#c2553a"/></svg>'
  )
const page = (title: string, body: string) => `<!doctype html><html lang="en"><meta charset="utf-8">
<title>${title}</title><link rel="icon" href="${icon}"><style>body{margin:0;font:16px/1.6 system-ui;color:#33241f;background:#fbf6f1}
header{padding:18px 28px;font-weight:700;background:#fff}main{padding:28px;display:grid;gap:14px;justify-items:start}
a,button{display:inline-block;padding:10px 18px;border:0;border-radius:10px;font:inherit;background:#c2553a;color:#fff;text-decoration:none}</style>
<header>${title}</header><main>${body}</main></html>`

async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'web-')))
  const project = path.join(home, 'Orbit')
  const folder = path.join(home, 'Saved')
  fs.mkdirSync(project)
  fs.mkdirSync(folder)
  const asked: string[] = []
  const server = http.createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0]
    const url = req.url!
    asked.push(host + url)
    const html = (text: string, more: Record<string, string> = {}) => {
      res.writeHead(200, { 'Content-Type': 'text/html', ...more })
      res.end(text)
    }
    if (host === '127.0.0.1' || host === 'localhost') {
      res.setHeader('Access-Control-Allow-Origin', '*')
      if (url === '/worker.js') {
        res.setHeader('Content-Type', 'text/javascript')
        return res.end(
          `onmessage=(e)=>e.waitUntil(fetch('/hidden').then((x)=>x.ok,()=>false).then((x)=>e.source.postMessage('worker '+x)))`
        )
      }
      return html(page('Local', '<p id="here">Only for this computer</p><p id="worker"></p>'))
    }
    if (url === '/file') {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="hours.csv"'
      })
      return res.end('day,hours\n1,8\n')
    }
    if (url === '/door') {
      const good = 'Basic ' + Buffer.from('mika:' + 'rain').toString('base64')
      if (req.headers.authorization === good) return html(page('Inside', '<p id="inside">Welcome in</p>'))
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Staff"' })
      return res.end('No')
    }
    if (url === '/enter')
      return html(
        page('Sign in', '<button id="done">Done</button>') +
          `<script>done.onclick=()=>{opener.postMessage('signed','*');close()}</script>`
      )
    if (url === '/picture') {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Please sign in again"' })
      return res.end()
    }
    if (url === '/signed') return html(page('Shop', 'ok'), { 'Set-Cookie': 'who=mika; Max-Age=9999; Path=/' })
    if (url === '/second') return html(page('Second page', '<p id="second">Second</p>'))
    html(
      page(
        'Shop',
        `<p id="who">${/who=mika/.test(req.headers.cookie ?? '') ? 'Signed in as Mika' : 'Not signed in'}</p>
        <p id="words">Fresh bread at seven</p>
        <a id="blank" href="/second" target="_blank">Second page</a>
        <a id="file" href="/file">Hours</a>
        <a id="home" href="http://localhost:${port()}/app">Local app</a>
        <button id="login">Sign in</button><button id="tell">Notify me</button><p id="state"></p>
        <script>
        addEventListener('message',(e)=>state.textContent=e.data)
        login.onclick=()=>open('http://login.example:${port()}/enter','login','width=420,height=520')
        tell.onclick=()=>Notification.requestPermission().then((x)=>state.textContent='notify '+x)
        </script>`
      )
    )
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const port = () => (server.address() as import('node:net').AddressInfo).port
  const shop = `http://shop.example:${port()}/`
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
        '--unsafely-treat-insecure-origin-as-secure=' + shop.slice(0, -1)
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
    w.setDefaultTimeout(15000)
    w.on('pageerror', (error) => {
      throw error
    })
    await app.evaluate(({ app }, folder) => app.setPath('downloads', folder), folder)
    return { app, w }
  }
  let { app, w } = await start()
  const id = (value: string) => w.locator(`[data-id="${value}"]:visible`).first()
  const tabs = w.locator('.tabStrip [data-tab=browser]')
  const field = () => w.locator('.browserPane:not([hidden]) .browser-url')
  const until = async <T>(read: () => Promise<T>, right: (value: T) => boolean, what: string) => {
    let last: T | undefined
    for (let i = 0; i < 100; i++) {
      last = await read().catch(() => undefined)
      if (last !== undefined && right(last)) return last
      await new Promise((ok) => setTimeout(ok, 100))
    }
    throw Error(what + ': ' + JSON.stringify(last))
  }
  /** Runs something in the page that is seen right now. */
  const inside = <T>(code: string) =>
    app.evaluate(async ({ BrowserWindow }, code) => {
      const seen = () =>
        (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).find(
          (v) => v.getVisible() && v.getBounds().width > 0
        )
      // A menu that has just closed gives the page back a moment later.
      for (let i = 0; i < 40 && !seen(); i++) await new Promise((ok) => setTimeout(ok, 50))
      const view = seen()
      if (!view) throw Error('No page is shown')
      // A page that is just leaving never answers.
      return Promise.race([
        view.webContents.executeJavaScript(code),
        new Promise((_, no) => setTimeout(() => no(Error('No answer')), 7000))
      ])
    }, code) as Promise<T>
  const shows = (selector: string, text: string) =>
    until(
      () => inside<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`),
      (got) => got.includes(text),
      selector + ' ' + text
    )
  const click = (selector: string, button: 'left' | 'right' = 'left') =>
    app.evaluate(
      async ({ BrowserWindow }, { selector, button }) => {
        const seen = () =>
          (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).find(
            (v) => v.getVisible() && v.getBounds().width > 0
          )
        for (let i = 0; i < 40 && !seen(); i++) await new Promise((ok) => setTimeout(ok, 50))
        const wc = seen()!.webContents
        const at = await wc.executeJavaScript(
          `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`
        )
        wc.sendInputEvent({ type: 'mouseMove', ...at })
        wc.sendInputEvent({ type: 'mouseDown', ...at, button, clickCount: 1 })
        wc.sendInputEvent({ type: 'mouseUp', ...at, button, clickCount: 1 })
      },
      { selector, button }
    )
  const go = async (url: string) => {
    await field().fill(url)
    await field().press('Enter')
  }
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(w, path.join(process.env.SCENE_DIR, name + '.png'))
    assert.ok(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  try {
    await w.locator('button[data-mode=development]').click()
    await id('preview').click()
    await shot('web-start')
    await go(shop)
    await shows('#who', 'Not signed in')
    await tabs.filter({ hasText: 'Shop' }).waitFor()
    await w.locator('.tabChip .siteIcon').waitFor()
    assert.equal(await field().inputValue(), shop)
    assert.equal(await w.locator('.shownUrl b:visible').innerText(), `shop.example:${port()}`)
    assert.equal(
      await inside('typeof window.shikaki + typeof window.require + typeof process'),
      'undefined'.repeat(3)
    )
    assert.doesNotMatch(await inside<string>('navigator.userAgent'), /Shikaki|Electron/)
    await shot('web-shop')

    // What belongs to this computer stays out of the reach of a site, but a link may lead there.
    const before = asked.filter((x) => x.startsWith('localhost') || x.startsWith('127.')).length
    assert.equal(
      await inside(`fetch('http://localhost:${port()}/secret').then(()=>'read',()=>'refused')`),
      'refused'
    )
    assert.equal(
      await inside(
        `new Promise((ok)=>{const i=new Image();i.onload=()=>ok('seen');i.onerror=()=>ok('refused');i.src='http://127.0.0.1:${port()}/x.png'})`
      ),
      'refused'
    )
    assert.equal(asked.filter((x) => x.startsWith('localhost') || x.startsWith('127.')).length, before)
    await click('#home')
    await shows('#here', 'Only for this computer')
    // Apps under development often have a worker, which asks without any page of its own.
    await inside(
      `navigator.serviceWorker.onmessage=(e)=>worker.textContent=e.data;navigator.serviceWorker.register('/worker.js').then(()=>navigator.serviceWorker.ready).then((r)=>r.active.postMessage(1))`
    )
    await shows('#worker', 'worker true')
    await w.locator('.browserPane:not([hidden]) .browserBar button').first().click()
    await shows('#who', 'Not signed in')

    // A link opens beside its page. A second window can talk to the first one, and leaves with its tab.
    await click('#blank')
    await shows('#second', 'Second')
    assert.equal(await tabs.count(), 2)
    await tabs.filter({ hasText: 'Shop' }).click()
    await shows('#who', 'Not signed in')
    await click('#login')
    await shows('#done', 'Done')
    assert.equal(await tabs.count(), 3)
    await click('#done')
    await until(
      () => tabs.count(),
      (n) => n === 2,
      'tabs after signing in'
    )
    await shows('#state', 'signed')

    // Opening windows without a click is refused.
    assert.equal(await inside(`new Promise((ok)=>setTimeout(()=>ok(String(open('/second'))),5200))`), 'null')
    assert.equal(await tabs.count(), 2)

    // The menu of the page
    await click('#blank', 'right')
    await w.locator('.menu [data-id=openInTab]').waitFor()
    await shot('web-menu')
    await w.locator('.menu [data-id=openInTab]').click()
    await until(
      () => tabs.count(),
      (n) => n === 3,
      'tabs after the menu'
    )
    await shows('#who', 'Not signed in')
    await inside(`getSelection().selectAllChildren(words)`)
    await click('#words', 'right')
    await w.locator('.menu [data-id=quoteInChat]').click()
    assert.match(await writing(w).inputValue(), /> Fresh bread at seven/)

    // Saving a file
    await click('#file')
    await until(
      async () => fs.readdirSync(folder),
      (x) => x.includes('hours.csv'),
      'the saved file'
    )
    await w.locator('.toast', { hasText: 'hours.csv' }).waitFor()
    await id('downloadList').click()
    await w.locator('.downloadPanel:popover-open li[data-state=done]').waitFor()
    await shot('web-downloads')
    await w.keyboard.press('Escape')

    // A picture from elsewhere cannot ask for a password in the name of the page.
    await inside(
      `new Promise((ok)=>{const i=new Image();i.onload=i.onerror=()=>ok(1);i.src='http://ads.example:${port()}/picture'})`
    )
    assert.equal(await w.locator('.pageAsk').count(), 0)

    // Asking for something
    await click('#tell')
    await w.locator('.pageAsk[data-kind=power]').waitFor()
    await shot('web-ask')
    await w.locator('.pageAsk [data-id=askAlways]').click()
    await shows('#state', 'notify granted')
    await w.locator('.pageAsk').waitFor({ state: 'detached' })
    await id('siteInfo').click()
    await w.locator('.menu [data-id=power-notifications]').waitFor()
    await shot('web-site')
    await w.locator('.menu [data-id=power-notifications]').click()
    await until(
      () => inside('Notification.permission'),
      (x) => x !== 'granted',
      'the withdrawn permission'
    )
    await click('#tell')
    await w.locator('.pageAsk [data-id=askNever]').click()
    await shows('#state', 'notify denied')

    // A door that asks for a name
    await go(shop + 'door')
    await w.locator('.pageAsk[data-kind=login] input').first().fill('mika')
    await w.locator('.pageAsk input[type=password]').fill('sun')
    await id('askLogin').click()
    await w.locator('.pageAsk [data-again=true]').waitFor()
    await w.locator('.pageAsk[data-kind=login] input').first().fill('mika')
    await w.locator('.pageAsk input[type=password]').fill('rain')
    await shot('web-login')
    await id('askLogin').click()
    await shows('#inside', 'Welcome in')

    // Words are searched for, and a size stays with its site.
    await go(shop)
    await shows('#who', 'Not signed in')
    await field().focus()
    await w.keyboard.press('ControlOrMeta+=')
    await id('zoomReset').filter({ hasText: '110%' }).waitFor()
    await id('zoomReset').click()
    await id('zoomReset').waitFor({ state: 'detached' })
    await go('fresh bread')
    await until(
      () => field().inputValue(),
      (x) => x === destination('fresh bread', 'google'),
      'search'
    )
    await go(shop + 'signed')
    await until(
      () => inside('document.title'),
      (x) => x === 'Shop',
      'signing in'
    )
    await go(shop)
    await shows('#who', 'Signed in as Mika')

    // Closing a tab stops its page, and it can be brought back.
    const views = () =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length)
    const open = await views()
    await tabs.filter({ hasText: 'Second page' }).first().click()
    await shows('#second', 'Second')
    await field().focus()
    await w.keyboard.press('ControlOrMeta+w')
    await until(views, (n) => n === open - 1, 'closed page')
    await w.keyboard.press('ControlOrMeta+Shift+t')
    await shows('#second', 'Second')

    // After a restart the tabs are there, and so are the sign-ins.
    await tabs.filter({ hasText: 'Shop' }).click()
    await shows('#who', 'Signed in as Mika')
    const count = await tabs.count()
    await app.close()
    ;({ app, w } = await start())
    const again = w.locator('.tabStrip [data-tab=browser]')
    await again.filter({ hasText: 'Shop' }).waitFor()
    assert.equal(await again.count(), count)
    await shows('#who', 'Signed in as Mika')
    await w.locator('[data-id=settings]').first().click()
    await w.locator('[data-category=browser]').first().click()
    await w.locator('[data-id=sitePowers]').getByText('shop.example').waitFor()
    await shot('web-settings')
    await w.locator('[data-id=clearSignIns]').click()
    await w.locator('dialog[open] button.danger, dialog[open] button').last().click()
    await w.locator('.toast', { hasText: '消しました' }).waitFor()
    await w.locator('[data-id=backToWork]').click()
    await shows('#who', 'Not signed in')
    console.log('Web: sites, tabs, windows, files, questions, sign-ins and a restart OK')
  } catch (error) {
    if (process.env.SCENE_DIR)
      await w.screenshot({ path: path.join(process.env.SCENE_DIR, 'web-failed.png') }).catch(() => undefined)
    throw error
  } finally {
    await app.close().catch(() => undefined)
    server.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
