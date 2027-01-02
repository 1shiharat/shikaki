const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { noteLayer, writeNote } = require('./noteLayer.ts') as import('./noteLayer').NoteLayers
type Host = import('electron').WebContentsView

/** Looks at one page as a computer and as a phone at the same time. */
const body = (at: string, agent: string) => `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>Orbit ${at}</title><style>
body{margin:0;font:16px/1.6 system-ui;color:#1c2b26;background:#f6f8f4}header{display:flex;gap:24px;align-items:center;padding:20px 5vw;background:#fff}
header b{font-size:20px;margin-right:auto}h1{font-size:clamp(34px,6vw,72px);line-height:1.1;margin:8vh 5vw 24px;max-width:12em}
p{margin:0 5vw 32px;max-width:34em}#go{display:inline-block;margin:0 5vw;padding:14px 26px;border-radius:12px;background:#1f6f54;color:#fff;text-decoration:none}
section{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin:10vh 5vw}article{height:320px;border-radius:18px;background:#dfe9df;padding:24px}
#list{height:160px;overflow:auto;margin:0 5vw 60vh;background:#fff}#list div{height:900px}
@media(max-width:600px){header a{display:none}section{grid-template-columns:1fr}}</style>
<header><b>Orbit</b><a>Plans</a><a>Hours</a><a>Help</a></header><h1>Know where the hours went</h1>
<p data-agent="${/iPhone/.test(agent) ? 'phone' : 'computer'}">${at}</p><a id="go" href="/plans">See the plans</a>
<section><article>Week</article><article>Month</article><article>Year</article></section><div id="list"><div>Entries</div></div></html>`

async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'sizes-')))
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  const asked: string[] = []
  const server = http.createServer((req, res) => {
    asked.push(req.url!)
    res.setHeader('Content-Type', 'text/html')
    res.end(body(req.url!, req.headers['user-agent'] ?? ''))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const base = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  require('./fixtureTrust.ts')(store, project)
  store.set('active', sid)
  store.db.close()
  const start = () =>
    _electron.launch({
      args: [
        '.',
        '--user-data-dir=' + home,
        '--disable-background-networking',
        // The pages have to be drawn while the window is covered, or while the screen is locked.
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
  let app = await start()
  try {
    let page = await app.firstWindow()
    const ready = () => {
      page.setDefaultTimeout(15000)
      page.on('pageerror', (error) => {
        throw error
      })
    }
    ready()
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    /** Runs something inside every page that is shown, in the order of the frames. */
    const inside = <T>(code: string) =>
      app.evaluate(
        ({ BrowserWindow }, code) =>
          Promise.all(
            BrowserWindow.getAllWindows()[0].contentView.children.map((v) =>
              (v as Host).webContents.executeJavaScript(code)
            )
          ),
        code
      ) as Promise<T[]>
    const until = async <T>(read: () => Promise<T>, right: (value: T) => boolean, what: string) => {
      let last: T | undefined
      for (let i = 0; i < 100; i++) {
        last = await read().catch(() => undefined)
        if (last !== undefined && right(last)) return last
        await new Promise((ok) => setTimeout(ok, 100))
      }
      throw Error(what + ': ' + JSON.stringify(last))
    }
    const widths = (...wanted: number[]) =>
      until(
        () => inside<number>('innerWidth'),
        (got) => JSON.stringify(got) === JSON.stringify(wanted),
        'widths ' + wanted
      )
    const click = (frame: number, selector: string) =>
      app.evaluate(
        async ({ BrowserWindow }, { frame, selector }) => {
          const view = BrowserWindow.getAllWindows()[0].contentView.children[frame] as Host
          const wc = view.webContents
          const at = await wc.executeJavaScript(
            `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: innerWidth } })()`
          )
          // Clicks arrive where the page is drawn, so they shrink with it.
          const scale = view.getBounds().width / at.w
          const spot = { x: Math.round(at.x * scale), y: Math.round(at.y * scale) }
          wc.sendInputEvent({ type: 'mouseMove', ...spot })
          wc.sendInputEvent({ type: 'mouseDown', ...spot, button: 'left', clickCount: 1 })
          wc.sendInputEvent({ type: 'mouseUp', ...spot, button: 'left', clickCount: 1 })
        },
        { frame, selector }
      )
    const choose = async (frame: number, item: string) => {
      await page.locator(`[data-frame="${frame}"]`).click()
      await page.locator(`.menu [data-id="${item}"]`).click()
    }

    await page.locator('button[data-mode=development]').click()
    await id('preview').click()
    await page.locator('.browser-url').fill(base + '/')
    await page.locator('.browser-url').press('Enter')
    await page.locator('.browserSurface[data-live=true]').waitFor()

    // One button shows it as a computer and as a phone, each with the layout and the page it gets there.
    await id('screensApart').click()
    await widths(1440, 390)
    assert.deepEqual(await inside('document.querySelector("p").dataset.agent'), ['computer', 'phone'])
    assert.deepEqual(await inside('getComputedStyle(document.querySelector("header a")).display'), [
      'block',
      'none'
    ])
    await shot('sizes')

    // The heads sit right above pages that keep the proportions of the screen.
    const drawn = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children.map((v) => v.getBounds())
    )
    const boxes = await page.locator('.framePage').evaluateAll((all) =>
      all.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return { x, y, width, height }
      })
    )
    for (const [i, [w, h]] of [
      [1440, 900],
      [390, 844]
    ].entries()) {
      assert.ok(Math.abs(drawn[i].width / drawn[i].height - w / h) < 0.02)
      for (const side of ['x', 'y', 'width', 'height'] as const)
        assert.ok(Math.abs(drawn[i][side] - boxes[i][side]) <= 1, side)
    }

    // A link pressed on the phone takes the computer along, once.
    asked.length = 0
    await click(1, '#go')
    const paths = () => inside<string>('location.pathname')
    await until(paths, (x) => x.join() === '/plans,/plans', 'follow')
    assert.equal(await page.locator('.browser-url').inputValue(), base + '/plans')
    await new Promise((ok) => setTimeout(ok, 700))
    assert.equal(asked.filter((x) => x === '/plans').length, 2)
    await widths(1440, 390)
    await page.locator('.browserBar button').first().click()
    await until(paths, (x) => x.join() === '/,/', 'back')

    // Scrolling one moves the other to the same part, also in a list inside the page.
    const part = `(() => { const e = document.scrollingElement; return e.scrollTop / (e.scrollHeight - e.clientHeight) })()`
    const scroll = (frame: number, code: string) =>
      app.evaluate(
        ({ BrowserWindow }, [frame, code]) =>
          (
            BrowserWindow.getAllWindows()[0].contentView.children[frame as number] as Host
          ).webContents.executeJavaScript(code as string),
        [frame, code] as const
      )
    const toHalf = `(() => { const e = document.scrollingElement; e.scrollTop = (e.scrollHeight - e.clientHeight) / 2 })()`
    const near = (n: number) => (x: number[]) => x.every((v) => Math.abs(v - n) < 0.02)
    await new Promise((ok) => setTimeout(ok, 400))
    await scroll(0, toHalf)
    await until(() => inside<number>(part), near(0.5), 'scroll')
    await scroll(1, `document.querySelector('#list').scrollTop = 370`)
    await until(() => inside<number>(`document.querySelector('#list').scrollTop`), near(370), 'inner scroll')
    await choose(1, 'linkScroll')
    await new Promise((ok) => setTimeout(ok, 400))
    await scroll(0, 'document.scrollingElement.scrollTop = 0')
    await new Promise((ok) => setTimeout(ok, 400))
    const loose = await inside<number>(part)
    assert.ok(loose[0] < 0.01 && loose[1] > 0.45, JSON.stringify(loose))
    await choose(1, 'linkScroll')

    // Sizes change from the head: another screen, turned, typed in, one more and one less.
    await choose(1, 'screen-tablet')
    await widths(1440, 768)
    assert.equal((await inside<string>('document.querySelector("p").dataset.agent'))[1], 'computer')
    await page.locator('[data-id=turnScreen]').nth(1).click()
    await widths(1440, 1024)
    await choose(1, 'customSize')
    await page.locator('.frameSize input').first().fill('412')
    await page.locator('.frameSize input').last().fill('915')
    await page.locator('.frameSize input').last().press('Enter')
    await widths(1440, 412)
    await choose(0, 'addFrame')
    await widths(1440, 412, 390)
    await until(paths, (x) => x.join() === '/,/,/', 'third')
    await shot('sizes-three')
    await choose(0, 'removeFrame')
    await widths(412, 390)
    assert.deepEqual(await inside('document.querySelector("p").dataset.agent'), ['phone', 'phone'])
    await choose(0, 'screen-desktop')
    await widths(1440, 390)

    // A menu over the pages finds a still picture of each, and the pages come back.
    await page.locator('[data-frame="0"]').click()
    await page.waitForFunction(() => document.querySelectorAll('.framePage img').length === 2)
    await shot('sizes-menu')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('.framePage img'))

    // Choosing something on the phone says on which size it was seen.
    await scroll(0, 'document.scrollingElement.scrollTop = 0')
    await until(() => inside<number>('scrollY'), near(0), 'top')
    await id('pickElement').click()
    await page.locator('[data-id=pickElement][aria-pressed=true]').waitFor()
    const phone = await noteLayer(app, 1)
    const spot = await app.evaluate(async ({ BrowserWindow }) => {
      const view = BrowserWindow.getAllWindows()[0].contentView.children[1] as Host
      const at = await view.webContents.executeJavaScript(
        '(() => { const r = document.querySelector("#go").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: innerWidth } })()'
      )
      const scale = view.getBounds().width / at.w
      return { x: at.x * scale, y: at.y * scale }
    })
    await writeNote(phone, spot, 'Rounder')
    await phone.locator('[data-id=note-hand]').click()
    await writing(page).until((x) => x.includes('#go'))
    const quoted = await writing(page).inputValue()
    assert.ok(quoted.includes('390×844px'), quoted)
    await id('pickElement').click()
    await page.locator('[data-id=pickElement][aria-pressed=false]').waitFor()
    assert.deepEqual(await inside('typeof window.shikaki'), ['undefined', 'undefined'])

    // The camera puts all sizes on one picture.
    await id('capturePage').click()
    const card = page.locator('.shotCard img')
    await card.waitFor()
    const size = await card.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight])
    const spots = await page.locator('.framePage').evaluateAll((all) => all.map((el) => el.clientWidth))
    assert.ok(size[0] >= (spots[0] + spots[1]) * 2, size + ' ' + spots)
    if (process.env.SCENE_DIR)
      fs.writeFileSync(
        path.join(process.env.SCENE_DIR, 'sizes-picture.jpg'),
        Buffer.from((await card.getAttribute('src'))!.split(',')[1], 'base64')
      )
    await id('attachShot').click()
    await writing(page).until((x) => x.includes('1440 × 900 / '))

    // The choice stays with the conversation.
    await app.close()
    app = await start()
    page = await app.firstWindow()
    ready()
    await page.locator('.browser-url').fill(base + '/plans')
    await page.locator('.browser-url').press('Enter')
    await widths(1440, 390)
    await until(paths, (x) => x.join() === '/plans,/plans', 'after restart')
    await id('screensApart').click()
    await until(
      () => inside<number>('innerWidth'),
      (x) => x.length === 1 && x[0] > 200 && x[0] < 1440,
      'one page again'
    )
    console.log('sizes ok')
  } finally {
    await app.close()
    server.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
