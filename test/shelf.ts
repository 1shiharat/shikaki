const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
const { sampleBrowser } = require('./sampleBrowser.ts') as {
  sampleBrowser: (root: string, now: number) => { close: () => void }
}
const { folderOf } = require('../dist/main/browser/bring.js') as typeof import('../main/browser/bring')
const { open } = require('../dist/main/storage/store.js') as typeof import('../main/storage/store')
type Host = import('electron').WebContentsView

const colors = ['#c2553a', '#2f6f8f', '#7a5aa6', '#3f8a5a', '#b88a1f']
const page = (
  title: string,
  color: string,
  body: string
) => `<!doctype html><html lang="en"><meta charset="utf-8">
<title>${title}</title><link rel="icon" href="data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="${color}"/></svg>`
)}"><style>body{margin:0;font:16px/1.6 system-ui}header{padding:18px 28px;font-weight:700;color:#fff;background:${color}}main{padding:28px}</style>
<header>${title}</header><main>${body}</main></html>`

/** What the person keeps of the web: where they were, what they marked, and what they bring from elsewhere. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'shelf-')))
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  const asked: string[] = []
  const names: Record<string, string> = {
    news: 'Morning news',
    notes: 'Notes',
    kitchen: 'Kitchen',
    maps: 'Maps',
    music: 'Music'
  }
  const server = http.createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0]
    asked.push(host + req.url)
    const site = host.split('.')[0]
    res.writeHead(req.url === '/gone' ? 404 : 200, { 'Content-Type': 'text/html' })
    const at = Object.keys(names).indexOf(site)
    res.end(
      page(
        (names[site] ?? site) + (req.url === '/' ? '' : ' ' + req.url!.slice(1)),
        colors[at] ?? '#555',
        req.url!
      )
    )
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const { port } = server.address() as import('node:net').AddressInfo
  const at = (site: string, rest = '') => `http://${site}.example:${port}/${rest}`
  const db = open(path.join(home, 'studio.db'))
  const sid = Number(db.project(project))
  require('./fixtureTrust.ts')(db, project)
  db.db.close()
  // Found through the home folder of this test, so the real browsers of the computer are never touched.
  const sample = sampleBrowser(folderOf('chrome', home), Date.now())
  const start = async () => {
    const app = await _electron.launch({
      args: [
        '.',
        '--user-data-dir=' + home,
        '--disable-background-networking',
        '--disable-backgrounding-occluded-windows',
        '--host-resolver-rules=MAP * 127.0.0.1'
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
    w.setDefaultTimeout(10000)
    w.on('pageerror', (error) => {
      throw error
    })
    return { app, w, call: bridge(w) }
  }
  let { app, w, call } = await start()
  const id = (value: string) => w.locator(`[data-id="${value}"]:visible`).first()
  const field = () => w.locator('.browserPane:not([hidden]) .browser-url')
  const lines = () => w.locator('.addressList:popover-open .suggestion')
  const until = async <T>(read: () => Promise<T>, right: (value: T) => boolean, what: string) => {
    let last: T | undefined
    for (let i = 0; i < 80; i++) {
      last = await read().catch(() => undefined)
      if (last !== undefined && right(last)) return last
      await new Promise((ok) => setTimeout(ok, 100))
    }
    throw Error(what + ': ' + JSON.stringify(last))
  }
  const shown = () => call('browse', { sid }).then((x) => x.state)
  const arrive = (url: string) => until(shown, (x) => x.url === url && !x.loading, 'arrive ' + url)
  const go = async (url: string) => {
    await field().fill(url)
    await field().press('Enter')
    await arrive(url)
  }
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(w, path.join(process.env.SCENE_DIR, name + '.png'))
    assert.ok(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  /** A key of the browser, pressed while the page has the focus. */
  const press = (keyCode: string) =>
    app.evaluate(({ BrowserWindow }, keyCode) => {
      const view = (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).find(
        (v) => v.getVisible() && v.getBounds().width > 0
      )!
      const modifiers: ['meta' | 'control'] = [process.platform === 'darwin' ? 'meta' : 'control']
      view.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
      view.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
    }, keyCode)
  try {
    await w.locator('button[data-mode=development]').click()
    await id('preview').click()
    await id('starPage').waitFor({ state: 'detached' })
    await shot('shelf-empty')
    for (const url of [
      at('news'),
      at('news', 'cup'),
      at('notes'),
      at('kitchen', 'bread'),
      at('maps'),
      at('music')
    ])
      await go(url)
    await go(at('notes'))
    await go(at('news', 'gone')).catch(() => undefined)
    // A page that opens something for whoever has its address is not written down.
    await go(at('notes', '?code=77&state=2'))
    const past = await call('pastPages', {})
    assert.equal(new Set(past.map((x) => x.url)).size, 6, JSON.stringify(past))
    assert.ok(!past.some((x) => /gone|code/.test(x.url)))

    // ── The address finishes itself ──────────────────────────────────────────────────
    await field().click()
    await field().pressSequentially('not', { delay: 40 })
    const site = `notes.example:${port}/`
    await until(
      () => field().inputValue(),
      (x) => x === site,
      'completed'
    )
    assert.equal(
      await field().evaluate((x: HTMLInputElement) => x.value.slice(x.selectionStart!, x.selectionEnd!)),
      site.slice(3)
    )
    assert.match(await lines().first().innerText(), /Notes/)
    await shot('shelf-suggest')
    // Taking a letter away means that the proposal was wrong.
    await field().press('Backspace')
    await until(
      () => field().inputValue(),
      (x) => x === 'not',
      'taken away'
    )
    await field().press('Backspace')
    await until(
      () => field().inputValue(),
      (x) => x === 'no',
      'one more'
    )
    await field().pressSequentially('t')
    await until(
      () => field().inputValue(),
      (x) => x === site,
      'completed again'
    )
    await field().press('Enter')
    await arrive(at('notes'))
    assert.equal(await w.locator('.addressList:popover-open').count(), 0)
    // Words are looked for, a page is found by its name, and the arrows choose.
    await field().click()
    await field().pressSequentially('bread kit', { delay: 20 })
    await until(
      () => lines().count(),
      (n) => n === 2,
      'two lines'
    )
    assert.match(await lines().nth(0).innerText(), /bread kit[\s\S]*Google で検索/)
    await field().press('ArrowDown')
    await field().press('ArrowDown')
    assert.equal(await field().inputValue(), `${at('kitchen', 'bread')}`)
    await field().press('ArrowDown')
    assert.equal(await field().inputValue(), 'bread kit')
    await field().press('ArrowUp')
    await field().press('Enter')
    await arrive(at('kitchen', 'bread'))
    // Escape goes back in two steps.
    await field().click()
    await field().pressSequentially('cup')
    await lines().first().waitFor()
    await field().press('Escape')
    assert.equal(await lines().count(), 0)
    assert.equal(await field().inputValue(), 'cup')
    await field().press('Escape')
    assert.equal(await field().inputValue(), at('kitchen', 'bread'))
    assert.equal(await w.locator('.addressList:popover-open').count(), 0)
    // One place can be taken out of the past from here.
    await field().click()
    await field().pressSequentially('cup')
    await until(
      () => lines().count(),
      (n) => n === 2,
      'cup'
    )
    await lines().nth(1).hover()
    await lines().nth(1).locator('button').click()
    await until(
      () => lines().count(),
      (n) => n === 1,
      'forgotten'
    )
    assert.equal((await call('pastPages', { query: 'cup' })).length, 0)
    await field().press('Escape')
    await field().press('Escape')

    // ── Letters go to the search service only after the person agreed ─────────────────
    await app.evaluate(({ session }) => {
      const asked: string[] = []
      Object.assign(globalThis, { asked })
      session.fromPartition('ideas').protocol.handle('https', (request) => {
        asked.push(request.url + ' ' + (request.headers.get('cookie') ?? ''))
        return Response.json(['weather', ['weather tomorrow', 'weather radar']])
      })
    })
    const sent = () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked)
    await field().click()
    await field().pressSequentially('weather', { delay: 20 })
    await lines().first().waitFor()
    await new Promise((ok) => setTimeout(ok, 400))
    assert.deepEqual(await sent(), [])
    await field().press('Escape')
    await field().press('Escape')
    await w.evaluate(() => localStorage.setItem('ideas', '1'))
    await field().click()
    await field().pressSequentially('weather', { delay: 20 })
    await until(
      () => lines().count(),
      (n) => n === 3,
      'ideas'
    )
    assert.match(
      (await sent()).join('\n'),
      /^https:\/\/www\.google\.com\/complete\/search\?client=firefox&q=weather $/m
    )
    const before = (await sent()).length
    await field().fill('secret.example.com/x')
    await new Promise((ok) => setTimeout(ok, 400))
    assert.equal((await sent()).length, before)
    await field().press('Escape')
    await field().press('Escape')

    // ── Bookmarks ────────────────────────────────────────────────────────────────────
    await id('starPage').click()
    const card = w.locator('.markCard:popover-open')
    await card.waitFor()
    assert.equal(await card.locator('input').first().inputValue(), 'Kitchen bread')
    await shot('shelf-star')
    await card.locator('input').first().fill('Bread')
    await id('markFolder').selectOption('new')
    await card.locator('input').nth(1).fill('Cooking')
    await id('saveMark').click()
    const kept = async () => (await call('marks')).map((x) => [x.title, x.parent > 0])
    await until(kept, (x) => JSON.stringify(x) === '[["Cooking",false],["Bread",true]]', 'sorted in')
    assert.equal(await id('starPage').getAttribute('aria-pressed'), 'true')
    for (const site of ['news', 'maps', 'music']) {
      await go(at(site))
      await press('d')
      await card.waitFor()
      await w.keyboard.press('Enter')
      await card.waitFor({ state: 'detached' })
    }
    await id('browserMore').click()
    await id('markBar').click()
    const bar = w.locator('.markBar')
    await bar.waitFor()
    // The picture of a site takes the place of its letter once the page has brought it.
    await until(
      () => bar.locator('.siteLetter').count(),
      (n) => !n,
      'pictures'
    )
    assert.deepEqual(await bar.locator('> div > button').allInnerTexts(), [
      'Cooking',
      'Morning news',
      'Maps',
      'Music'
    ])
    await bar.locator('button', { hasText: 'Cooking' }).click()
    await w.locator('.menu button', { hasText: 'Bread' }).click()
    await arrive(at('kitchen', 'bread'))

    await id('manageMarks').click()
    const shelf = w.locator('.webShelf')
    const row = (text: string) => shelf.locator('li', { hasText: text })
    await row('Cooking').locator('.shelfRow').click()
    await row('Bread').waitFor()
    await shot('shelf-marks')
    // Into a folder by hand, and into another order with the keys.
    await row('Music').dragTo(row('Cooking'), { targetPosition: { x: 120, y: 17 } })
    const cooking = (await call('marks')).find((x) => x.title === 'Cooking')!.id
    await until(
      () => call('marks'),
      (list) => list.find((x) => x.title === 'Music')?.parent === cooking,
      'dragged'
    )
    await row('Maps').locator('.shelfRow').focus()
    await w.keyboard.press('Alt+ArrowUp')
    const top = async () => (await call('marks')).filter((x) => !x.parent).map((x) => x.title)
    await until(top, (x) => x.join() === 'Cooking,Maps,Morning news', 'moved')
    // A folder goes with everything in it, and comes back the same.
    await row('Cooking').hover()
    await row('Cooking').locator('button[title="削除"]').click()
    await until(kept, (x) => x.length === 2, 'removed')
    await w.locator('.toast button', { hasText: '元に戻す' }).click()
    await until(top, (x) => x.join() === 'Cooking,Maps,Morning news', 'back again')
    assert.equal((await kept()).filter(([, inside]) => inside).length, 2)
    await row('Maps').hover()
    await row('Maps').locator('[data-id=editMark]').click()
    await shelf.locator('.markEdit input').first().fill('City maps')
    await shelf.locator('.markEdit .primary').click()
    await row('City maps').waitFor()

    // ── From another browser ─────────────────────────────────────────────────────────
    await id('marksMore').click()
    await id('bringIn').click()
    await id('findBrowsers').waitFor()
    await shot('shelf-bring')
    await id('findBrowsers').click()
    await w.locator('[data-id=bring] label', { hasText: 'Mika' }).waitFor()
    await shot('shelf-bring-what')
    await id('bringNow').click()
    const done = w.locator('.bringDone')
    await done.waitFor()
    assert.deepEqual(await done.locator('li span').allInnerTexts(), ['3 件を入れました', '3 件を入れました'])
    await shot('shelf-bring-done')
    await done.locator('.primary').click()
    await row('Trips').waitFor()

    // ── The past ─────────────────────────────────────────────────────────────────────
    await id('shelf-past').click()
    await shelf.locator('h3', { hasText: '今日' }).waitFor()
    await shot('shelf-past')
    await shelf.locator('input[type=search]').fill('maps')
    await until(
      () => shelf.locator('.shelfRow').count(),
      (n) => n < 6 && n > 1,
      'searched'
    )
    await w.keyboard.press('Escape')
    await id('clearPast').click()
    await w.locator('.menu button', { hasText: '直近 1 時間' }).click()
    await w.locator('dialog.verify .dangerButton, dialog.verify button').last().click()
    await until(
      () => call('pastPages', {}),
      (x) => x.length === 2,
      'only what is older'
    )
    await id('closeShelf').click()

    // ── A new page ───────────────────────────────────────────────────────────────────
    for (const site of ['news', 'notes', 'music']) await go(at(site))
    await press('t')
    await id('oftenSites').waitFor()
    await shot('shelf-start')
    // The other page of this conversation is offered instead of being loaded twice.
    await field().click()
    await field().pressSequentially('music', { delay: 20 })
    const tab = lines().filter({ hasText: 'このタブへ' })
    await tab.waitFor()
    await tab.click()
    await until(shown, (x) => x.url === at('music'), 'switched')
    assert.equal(await w.locator('.tabStrip [data-tab=browser]').count(), 1)

    // Everything is there after a restart, which is no visit of its own.
    const visits = (await call('pastPages', {})).length
    await app.close()
    ;({ app, w, call } = await start())
    await arrive(at('music'))
    await w.locator('.markBar').waitFor()
    assert.equal((await call('pastPages', {})).length, visits)
    await call('clearBrowser', { what: ['history'] })
    assert.equal((await call('pastPages', {})).length, 0)
    assert.ok((await call('marks')).length > 5)
    assert.ok(!asked.some((x) => /weather|secret/.test(x)))
    console.log('Shelf: history, suggestions, bookmarks and another browser OK')
  } catch (error) {
    await shot('shelf-failed').catch(() => undefined)
    throw error
  } finally {
    sample.close()
    await app.close().catch(() => undefined)
    server.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
void main()
