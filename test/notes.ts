const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { pdf } = require('./samplePdf.ts') as { pdf: (hex: string) => Buffer }
const { noteLayer, writeNote, mod } = require('./noteLayer.ts') as import('./noteLayer').NoteLayers
type Host = import('electron').WebContentsView
type Spot = { x: number; y: number }

/** A page that wants to know everything that goes on above it, and to change it. */
const spy = `<script>window.heard=[];
for(const k of ['click','mousedown','mouseup','pointerdown','keydown','keyup','input','beforeinput','paste','drop','focusin'])
  addEventListener(k,(e)=>heard.push(k+':'+(e.target.tagName||'')+':'+(e.key||e.data||'')),true);
setInterval(()=>{heard.push('sel:'+getSelection());if(window.find('Moon'+'flower',false,false,true))heard.push('FOUND');
  try{document.execCommand('insertText',false,'PAGE')}catch{}},40)</script>`
const page = (title: string, more = '') => `<!doctype html><html lang="en"><meta charset="utf-8">${more}
<title>${title}</title><meta name="viewport" content="width=device-width"><style>
body{margin:0;font:16px/1.6 system-ui;color:#20302a;background:#fff}header{display:flex;gap:20px;padding:14px 24px;border-bottom:1px solid #dfe8e3}
main{padding:28px 24px;height:1800px}h1{margin:0 0 16px;font-size:30px}button{padding:10px 20px;border:0;border-radius:8px;background:#2f6f5b;color:#fff;font:600 15px system-ui}
#row{display:flex;gap:24px;margin:24px 0}#list{height:120px;overflow:auto;border:1px solid #dfe8e3}#list div{height:700px}</style>
<header><b>Garden</b><a id="about" href="/about">About</a></header>
<main><h1>${title}</h1><p id="lead">What grows here, and when it needs water.</p><button id="start">Start</button>
<div id="row"><button id="one">One</button><button id="two">Two</button><button id="three">Three</button></div>
<div id="list"><div><span id="deep">Deep</span></div></div></main></html>`

async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'notes-')))
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  const asked: string[] = []
  const server = http.createServer((req, res) => {
    asked.push(req.url!)
    if (req.url === '/plan.pdf') {
      res.setHeader('Content-Type', 'application/pdf')
      return res.end(pdf('82a0'))
    }
    res.setHeader('Content-Type', 'text/html')
    if (req.url === '/spy') return res.end(page('Spy', spy))
    if (req.url === '/keys')
      return res.end(
        page(
          'Keys',
          `<script>addEventListener('keydown',(e)=>{if(e.shiftKey&&e.key.toLowerCase()==='e'&&(e.metaKey||e.ctrlKey)){e.preventDefault();window.own=(window.own||0)+1}})</script>`
        )
      )
    res.end(page(req.url === '/about' ? 'About' : 'Garden'))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const { port } = server.address() as import('node:net').AddressInfo
  const base = `http://127.0.0.1:${port}`
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  require('./fixtureTrust.ts')(store, project)
  store.set('active', sid)
  // One that sees pictures, whatever else this computer has.
  store.run("update threads set provider='claude' where id=?", sid)
  store.db.close()
  const start = async () => {
    const app = await _electron.launch({
      args: [
        '.',
        '--user-data-dir=' + home,
        '--disable-background-networking',
        // The pages have to be drawn while the window is covered, or while the screen is locked.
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
    // The clipboard of this computer belongs to somebody.
    await app.evaluate(({ clipboard }) => {
      const copies: unknown[] = []
      Object.assign(globalThis, { copies })
      for (const name of ['write', 'writeText'])
        Object.defineProperty(clipboard, name, { value: async (x: unknown) => void copies.push(x) })
    })
    return app
  }
  let app = await start()
  try {
    let w = await app.firstWindow()
    // The frame of Windows takes its height from the page. The pens are free in that smaller room as well.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1320, 821))
    const ready = () => {
      w.setDefaultTimeout(12000)
      w.on('pageerror', (error) => {
        throw error
      })
    }
    ready()
    const id = (value: string) => w.locator(`[data-id="${value}"]:visible`).first()
    const input = () => writing(w)
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(w, path.join(process.env.SCENE_DIR, name + '.png'))
    }
    const until = async <T>(read: () => T | Promise<T>, right: (value: T) => boolean, what: string) => {
      let last: T | undefined
      for (let i = 0; i < 120; i++) {
        last = await Promise.resolve(read()).catch(() => undefined)
        if (last !== undefined && right(last)) return last
        await new Promise((ok) => setTimeout(ok, 60))
      }
      throw Error(what + ': ' + JSON.stringify(last))
    }
    /** Runs something in the page itself, not in the layer above it. */
    const inside = <T>(code: string, frame = 0) =>
      app.evaluate(
        ({ BrowserWindow }, [code, frame]) => {
          const views = BrowserWindow.getAllWindows()[0].contentView.children as Host[]
          const pages = views.filter((v) => !v.webContents.getURL().endsWith('/notes.html'))
          return pages[frame as number].webContents.executeJavaScript(code as string)
        },
        [code, frame] as const
      ) as Promise<T>
    const wide = (frame = 0) =>
      app.evaluate(({ BrowserWindow }, frame) => {
        const views = BrowserWindow.getAllWindows()[0].contentView.children as Host[]
        return views.filter((v) => !v.webContents.getURL().endsWith('/notes.html'))[frame].getBounds().width
      }, frame)
    /** The middle of something in the page, where it is seen above it. */
    const mid = async (selector: string, frame = 0): Promise<Spot> => {
      const [x, y, width] = await inside<number[]>(
        `(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,innerWidth]})()`,
        frame
      )
      const k = (await wide(frame)) / width
      return { x: x * k, y: y * k }
    }
    const go = async (to: string) => {
      await w.locator('.browserPane .browser-url').fill(base + to)
      await w.locator('.browserPane .browser-url').press('Enter')
      await until(
        () => inside<string>('location.pathname+document.readyState'),
        (x) => x === to + 'complete',
        to
      )
      await w.locator('.browserSurface[data-live=true]').waitFor()
    }
    const open = async (to = '/') => {
      await id('preview').click()
      await go(to)
    }
    let layer!: import('playwright').Page
    const begin = async () => {
      await id('pickElement').click()
      await w.locator('[data-id=pickElement][aria-pressed=true]').waitFor()
      layer = await noteLayer(app)
    }
    /** The last key may take the layer itself away. */
    const press = (key: string) =>
      layer.keyboard.press(key).catch((error) => {
        if (!layer.isClosed()) throw error
      })
    const own = (value: string) => layer.locator(`[data-id="${value}"]`)
    const card = () => layer.locator('.noteCard')
    const words = () => layer.locator('.noteCard textarea')
    const count = async () => Number(await layer.locator('.noteBar .noteCount').innerText())
    const said = (text: string) => layer.locator('.noteToast[data-on=true]', { hasText: text }).waitFor()
    const drag = async (from: Spot, to: Spot) => {
      await layer.mouse.move(from.x, from.y)
      await layer.mouse.down()
      await layer.mouse.move(to.x, to.y, { steps: 8 })
      await layer.mouse.up()
    }
    const click = async (spot: Spot) => {
      await layer.mouse.move(spot.x, spot.y)
      await layer.mouse.click(spot.x, spot.y)
    }
    const keep = async (comment: string) => {
      await words().fill(comment)
      await press(mod + '+Enter')
      await card().waitFor({ state: 'detached' })
    }
    const counted = (n: number) => until(count, (x) => x === n, 'count ' + n)
    const closed = () => w.locator('[data-id=pickElement][aria-pressed=false]').waitFor()
    await w.locator('button[data-mode=development]').click()
    await open()

    // A drag marks a part of the page without choosing another tool. Nothing of it reaches the page.
    await begin()
    await drag({ x: 20, y: 90 }, { x: 260, y: 210 })
    await card().waitFor()
    assert.match(await layer.locator('.noteAim').innerText(), /^240×120$/)
    assert.ok(await words().evaluate((el) => el === document.activeElement))
    await press('Shift+Enter')
    await layer.keyboard.type('Second row')
    assert.equal(await words().inputValue(), '\nSecond row')
    await keep('ここを 2 列に')
    await said('注釈を追加しました')
    await counted(1)
    // A click on a link is about the link. The page stays where it is.
    const before = asked.length
    await writeNote(layer, await mid('#about'), 'リンクの色を濃く')
    await counted(2)
    assert.equal(asked.length, before)
    assert.equal(await inside('location.pathname'), '/')
    console.log('a part by dragging, and links that stay still OK')

    // More is added while the card is open, by a click with Shift and by a drag with Shift.
    await click(await mid('#one'))
    await words().fill('同じ幅に')
    await layer.keyboard.down('Shift')
    await click(await mid('#two'))
    await layer.keyboard.up('Shift')
    await layer.locator('.noteKind', { hasText: '対象 2 件' }).waitFor()
    await layer.keyboard.down('Shift')
    await click(await mid('#two'))
    await layer.keyboard.up('Shift')
    await layer.locator('.noteAim', { hasText: '#one' }).waitFor()
    const row = await mid('#row')
    const [left, right] = [await mid('#one'), await mid('#three')]
    await layer.keyboard.down('Shift')
    await drag({ x: left.x + 30, y: row.y - 40 }, { x: right.x + 60, y: row.y + 40 })
    await layer.keyboard.up('Shift')
    await layer.locator('.noteKind', { hasText: '対象 3 件' }).waitFor()
    assert.equal(await words().inputValue(), '同じ幅に')
    await shot('notes-several')
    // Escape asks before it throws away words, and the page is not left by it.
    await press('Escape')
    await own('note-discard').waitFor()
    await own('note-keep').click()
    await press(mod + '+Enter')
    await counted(3)
    await click(await mid('#start'))
    await words().fill('やめる')
    await press('Escape')
    await press('Escape')
    await card().waitFor({ state: 'detached' })
    assert.equal(await count(), 3)
    console.log('several targets, and a question before words are lost OK')

    // The arrow keys go to the element around it and back, as long as nothing is written.
    await click(await mid('#start'))
    await layer.locator('.noteAim', { hasText: '#start' }).waitFor()
    await press('ArrowUp')
    await until(
      () => layer.locator('.noteAim').innerText(),
      (x) => !x.includes('#start'),
      'outer'
    )
    await press('ArrowDown')
    await layer.locator('.noteAim', { hasText: '#start' }).waitFor()
    // Another look is tried out on the page, and goes back when it is not wanted.
    await own('note-style').click()
    const size = layer.locator('[data-style="font-size"]')
    await until(
      () => size.inputValue(),
      (x) => x === '15px',
      'font size'
    )
    await size.fill('24')
    const fontSize = () => inside<string>('getComputedStyle(document.querySelector("#start")).fontSize')
    await until(fontSize, (x) => x === '24px', 'larger')
    await size.press('ArrowUp')
    await until(fontSize, (x) => x === '25px', 'one step')
    await layer.locator('.noteStyleHead .noteIcon').first().click()
    await until(fontSize, (x) => x !== '25px', 'undone')
    await size.fill('30px')
    await own('note-even').click()
    await layer.locator('[data-style="padding-top"]').fill('24')
    await until(
      () => inside('document.querySelector("#start").style.paddingLeft'),
      (x) => x === '24px',
      'all sides'
    )
    // A picture of one's own, as if it came from the clipboard.
    await words().evaluate(async (el) => {
      const sheet = document.createElement('canvas')
      sheet.width = sheet.height = 40
      sheet.getContext('2d')!.fillRect(0, 0, 40, 40)
      const blob = await new Promise<Blob>((ok) => sheet.toBlob((x) => ok(x!)))
      const clipboardData = new DataTransfer()
      clipboardData.items.add(new File([blob], 'mine.png', { type: 'image/png' }))
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    })
    await layer.locator('.noteShot img').waitFor()
    await words().fill('文字を大きく')
    await shot('notes-look')
    await press(mod + '+Enter')
    await counted(4)
    await until(fontSize, (x) => x === '15px', 'as before')
    assert.equal(await inside('document.querySelector("#start").getAttribute("style")||""'), '')
    console.log('outer elements, another look and a picture OK')

    // Lines are drawn by hand, taken back, and rubbed out.
    await press('d')
    await own('pen-free').waitFor()
    await drag({ x: 40, y: 140 }, { x: 200, y: 160 })
    await layer.locator('.noteAim', { hasText: '1 本' }).waitFor()
    await words().fill('線の所')
    await own('pen-arrow').click()
    await drag({ x: 40, y: 400 }, { x: 200, y: 460 })
    await layer.locator('.noteAim', { hasText: '2 本' }).waitFor()
    if (process.env.SCENE_DIR)
      await layer.screenshot({ path: path.join(process.env.SCENE_DIR, 'notes-draw.png') })
    await own('pen-undo').click()
    await layer.locator('.noteAim', { hasText: '1 本' }).waitFor()
    await own('pen-rect').click()
    await drag({ x: 240, y: 400 }, { x: 330, y: 470 })
    await layer.locator('.noteAim', { hasText: '2 本' }).waitFor()
    await own('note-erase').click()
    await layer.keyboard.type('を')
    await click({ x: 285, y: 400 })
    await layer.locator('.noteAim', { hasText: '1 本' }).waitFor()
    await layer.keyboard.type('短く')
    assert.equal(
      await words().inputValue(),
      '線の所を短く',
      'writing goes on after another tool and the eraser'
    )
    await press(mod + '+Enter')
    await counted(5)
    await own('note-select').click()
    console.log('drawing and the eraser OK')

    // The notes stay when the page is another one, and the list shows those of the whole site.
    await go('/about')
    await until(
      () => layer.locator('.noteFaint').innerText(),
      (x) => x.includes('0'),
      'none here'
    )
    assert.equal(await count(), 5)
    await writeNote(layer, await mid('#lead'), '文を短く')
    await counted(6)
    await layer.locator('.noteBar').click({ position: { x: 3, y: 3 } })
    await press('l')
    const list = layer.locator('.noteList')
    await list.waitFor()
    assert.equal(await list.locator('.noteRow').count(), 6)
    assert.deepEqual(await list.locator('.notePageHead strong').allInnerTexts(), ['Garden', 'About'])
    await shot('notes-list')
    await own('note-read').click()
    assert.match(await list.locator('pre').innerText(), /#### 6\. 文を短く/)
    await press('Escape')
    await list.locator('[data-id=note-open]').click()
    await until(
      () => inside('location.pathname'),
      (x) => x === '/',
      'back'
    )
    await until(
      () => list.locator('[data-note="5"] [data-id=note-show]').count(),
      (x) => x === 1,
      'here'
    )
    // One is changed and one is deleted, by hand and by its number in the page.
    await list.locator('[data-note="1"]').hover()
    await list.locator('[data-note="1"] [data-id=note-edit]').click()
    await until(
      () => words().inputValue(),
      (x) => x === 'ここを 2 列に',
      'old words'
    )
    await keep('ここを 3 列に')
    await press('l')
    await list.locator('[data-note="1"]', { hasText: '3 列に' }).waitFor()
    await list.locator('[data-note="2"]').hover()
    await list.locator('[data-note="2"] [data-id=note-drop]').click()
    await counted(5)
    await press('Escape')
    await list.waitFor({ state: 'detached' })
    await click({ x: 24, y: 78 })
    await until(
      () => words().inputValue(),
      (x) => x === 'ここを 3 列に',
      'by its number'
    )
    await press('Escape')
    await card().waitFor({ state: 'detached' })
    console.log('another page, the list, changing and deleting OK')

    // The wheel still moves the page, also a part of it that scrolls on its own. The frames go along.
    await layer.mouse.move(200, 600)
    await layer.mouse.wheel(0, 300)
    await until(
      () => inside<number>('scrollY'),
      (y) => y > 100,
      'scrolled'
    )
    await inside('scrollTo(0,0)')
    await until(
      () => inside<number>('scrollY'),
      (y) => y === 0,
      'top'
    )
    const inner = await mid('#list')
    await layer.mouse.move(inner.x, inner.y)
    await layer.mouse.wheel(0, 200)
    await until(
      () => inside<number>('document.querySelector("#list").scrollTop'),
      (y) => y > 50,
      'inner'
    )
    await inside('document.querySelector("#list").scrollTop=0')

    // Ending and beginning again with the keys, and after the app was started again.
    await press('Escape')
    await closed()
    assert.equal(app.windows().filter((x) => x.url().endsWith('/notes.html')).length, 0)
    await app.close()
    app = await start()
    w = await app.firstWindow()
    ready()
    // The page is still open from before.
    await w.locator('.browserPane .browser-url').waitFor()
    await go('/')
    await begin()
    await counted(5)
    // Everything goes into the draft at once, and nothing is sent.
    await input().fill('お願いします')
    await own('note-hand').click()
    await said('まだ送っていません')
    await counted(0)
    const draft = await input().inputValue()
    for (const text of [
      'お願いします',
      '#### 1. ここを 3 列に',
      '同じ幅に',
      'font-size: 15px → ',
      '/about',
      '#### 5. 文を短く'
    ])
      assert.ok(draft.includes(text), text)
    // Pictures are gone with the app that took them, so those of today are looked at below.
    assert.equal(
      await w.evaluate(
        (sid) => window.shikaki.call('history', { sid, before: 1e9 }).then((x) => x.length),
        sid
      ),
      0
    )
    await writeNote(layer, await mid('#start'), 'ひとつめ')
    await writeNote(layer, await mid('#two'), 'ふたつめ')
    await layer.locator('.noteBar').click({ position: { x: 3, y: 3 } })
    await press(mod + '+c')
    await counted(0)
    await until(
      () => w.locator('.attachments img').count(),
      (n) => n === 2,
      'pictures'
    )
    const names = [...(await input().inputValue()).matchAll(/note-\d(?:-\d+)?\.png/g)].map(([x]) => x)
    assert.deepEqual(names, ['note-1.png', 'note-2.png'])
    for (const name of names) assert.ok(await w.locator('.attachments', { hasText: name }).count(), name)
    assert.deepEqual(await app.evaluate(() => (globalThis as unknown as { copies: unknown[] }).copies), [])
    await shot('notes-handed')
    console.log('kept over a restart, and handed over without sending OK')

    // Everything is deleted only after a question.
    await writeNote(layer, await mid('#start'), 'あとで')
    await own('note-clear').click()
    await press('Escape')
    assert.equal(await count(), 1)
    await own('note-clear').click()
    await own('note-sure').click()
    await counted(0)
    await said('すべて消去')

    // A page that listens to everything and changes what it can neither hears nor reads nor writes a word.
    await go('/spy')
    await click(await mid('#start'))
    await card().waitFor()
    await words().click()
    await layer.keyboard.type('Moonflower', { delay: 40 })
    await words().selectText()
    await layer.waitForTimeout(300)
    assert.equal(await words().inputValue(), 'Moonflower')
    const heard = await inside<string[]>('heard')
    assert.deepEqual(
      [...new Set(heard)].filter((x) => x !== 'sel:'),
      [],
      'heard by the page'
    )
    const seen = await inside<string>(
      '[document.documentElement.outerHTML,...[...document.documentElement.children].map(x=>String(x.shadowRoot)),typeof window.__shikakiNotes,typeof window.notes].join()'
    )
    assert.ok(!seen.includes('Moonflower') && !seen.includes('ShadowRoot'))
    assert.match(seen, /undefined,undefined$/)
    await press('Escape')
    await press('Escape')
    await press('Escape')
    await closed()
    console.log('nothing for the page to hear, read or write OK')

    // The keys belong to the page first. Where it does not use them they begin and end the notes.
    const strike = (key: string) =>
      app.evaluate(
        ({ BrowserWindow }, [key, mod]) => {
          const view = BrowserWindow.getAllWindows()[0].contentView.children[0] as Host
          view.webContents.focus()
          const modifiers = [mod === 'Meta' ? 'meta' : 'control', 'shift'] as ('meta' | 'control' | 'shift')[]
          for (const type of ['keyDown', 'keyUp'] as const)
            view.webContents.sendInputEvent({ type, keyCode: key, modifiers })
        },
        [key, mod] as const
      )
    await go('/keys')
    await strike('E')
    await until(
      () => inside('window.own'),
      (x) => x === 1,
      'own key'
    )
    await w.waitForTimeout(300)
    assert.equal(await id('pickElement').getAttribute('aria-pressed'), 'false')
    await go('/')
    await strike('E')
    await w.locator('[data-id=pickElement][aria-pressed=true]').waitFor()
    layer = await noteLayer(app)
    await press(mod + '+Shift+e')
    await closed()

    // The frame under the pointer never gets into a picture of the page.
    const still = async () => {
      await layer.locator('.stillBar').waitFor()
      const src = await layer.locator('.noteStill img').getAttribute('src')
      await press('Escape')
      await closed()
      return src
    }
    const heading = await mid('h1')
    await strike('D')
    layer = await noteLayer(app)
    const plain = await still()
    for (let i = 0; i < 4; i++) {
      await begin()
      await layer.mouse.move(heading.x + i, heading.y)
      await w.waitForTimeout(150)
      await press(mod + '+Shift+d')
      await until(
        () => layer.isClosed(),
        (x) => x,
        'the other way of writing'
      )
      layer = await noteLayer(app)
      assert.ok((await still()) === plain, 'a picture of the page alone')
    }

    // Drawing on a picture of the page.
    await strike('D')
    await w.locator('[data-id=drawPage][aria-pressed=true]').waitFor()
    layer = await noteLayer(app)
    await drag({ x: 60, y: 120 }, { x: 220, y: 180 })
    await press('r')
    await press('5')
    await drag({ x: 60, y: 240 }, { x: 260, y: 340 })
    await press('t')
    await layer.mouse.click(80, 380)
    await layer.keyboard.type('ここ')
    await press('Enter')
    await layer.locator('.noteStill textarea').waitFor({ state: 'detached' })
    await press(mod + '+z')
    assert.ok(await layer.locator('[data-id=still-clear]').isEnabled())
    await shot('notes-still')
    const files = await w.locator('.attachments img').count()
    await press(mod + '+c')
    await until(
      () => w.locator('.attachments img').count(),
      (n) => n === files + 1,
      'the drawing'
    )
    await w.locator('[data-id=drawPage][aria-pressed=false]').waitFor()
    console.log('keys that the page has first, and drawing on a picture OK')

    // Documents have no elements, but parts of them can be marked.
    await go('/plan.pdf').catch(() => undefined)
    await begin()
    await until(
      () => own('note-select').isDisabled(),
      (x) => x,
      'no elements'
    )
    await drag({ x: 60, y: 120 }, { x: 260, y: 240 })
    await words().fill('この図')
    await press(mod + '+Enter')
    await counted(1)
    await press('Escape')
    await closed()

    // A page that is shown larger, and a menu above it while something is written.
    await go('/')
    await w.locator('.browserPane .browser-url').focus()
    for (let i = 0; i < 3; i++) await w.keyboard.press('ControlOrMeta+=')
    await until(
      () => inside<number>('innerWidth'),
      (x) => x < 560,
      'larger'
    )
    await begin()
    await click(await mid('#two'))
    await layer.locator('.noteAim', { hasText: '#two' }).waitFor()
    await words().fill('大きい時')
    await id('browserMore').click()
    await until(
      () =>
        app.evaluate(({ BrowserWindow }) =>
          (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).every((x) => !x.getVisible())
        ),
      (hidden) => hidden,
      'the menu has the room'
    )
    await shot('notes-menu')
    await w.keyboard.press('Escape')
    await until(
      () =>
        app.evaluate(({ BrowserWindow }) =>
          (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).every((x) => x.getVisible())
        ),
      (shown) => shown,
      'back again'
    )
    assert.equal(await words().inputValue(), '大きい時')
    await press(mod + '+Enter')
    await counted(2)
    // With the keyboard alone, beginning in the middle.
    await press('Enter')
    await card().waitFor()
    await press('Escape')
    await card().waitFor({ state: 'detached' })
    await press('Escape')
    await closed()
    await w.locator('.browserPane .browser-url').focus()
    await w.keyboard.press('ControlOrMeta+0')

    // On a phone beside the computer, where the page is drawn smaller than it is.
    await go('/')
    await id('screensApart').click()
    await until(
      () => w.locator('.framePage').count(),
      (n) => n === 2,
      'two sizes'
    )
    await w.waitForTimeout(600)
    await begin()
    const phone = await noteLayer(app, 1)
    layer = phone
    await writeNote(layer, await mid('#two', 1), '電話では縦に')
    await press('l')
    await layer.locator('.noteRow', { hasText: '390×844' }).waitFor()
    assert.match(await layer.locator('.noteRow', { hasText: '電話' }).innerText(), /#two/)
    await shot('notes-phone')
    await press('Escape')
    await press('Escape')
    await closed()
    console.log('documents and sizes side by side OK')

    // A bot that rests has no input, so there the notes go into the clipboard.
    await app.close()
    const later = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
    later.run(
      "insert into bots(name,hue,seed,picture,changed,provider,model,effort,access,project,place,created,paused) values('Mika',1,1,'',1,'claude','','','read',(select project from threads where id=?),1,1,1)",
      sid
    )
    later.run('update threads set bot=(select max(id) from bots) where id=?', sid)
    later.db.close()
    app = await start()
    w = await app.firstWindow()
    ready()
    await w.locator('.browserPane .browser-url').waitFor()
    assert.equal(await input().count(), 0)
    await begin()
    await until(count, (n) => n > 0, 'notes of before')
    await own('note-hand').click()
    await said('コピーしました')
    await counted(0)
    const copied = await app.evaluate(async () => {
      const [[item]] = (globalThis as unknown as { copies: import('electron').ClipboardItem[][] }).copies
      const text = await item.getType('text/plain')
      return { types: item.types, text: typeof text === 'string' ? text : await (text as Blob).text() }
    })
    assert.deepEqual([...copied.types].sort(), ['image/png', 'text/plain'])
    assert.match(copied.text, /電話では縦に/)
    console.log('the clipboard where no draft is OK')
  } catch (error) {
    const layer = app.windows().findLast((x) => x.url().endsWith('/notes.html'))
    if (layer && process.env.SCENE_DIR)
      await picture(layer, path.join(process.env.SCENE_DIR, 'notes-failed.png')).catch(() => undefined)
    throw error
  } finally {
    await app.close()
    server.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
