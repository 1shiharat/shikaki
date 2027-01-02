const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { noteLayer, writeNote, mod } = require('./noteLayer.ts') as import('./noteLayer').NoteLayers
const { program } = require('./fixtures.ts') as { program: (file: string, text: string) => string }
const { pdf } = require('./samplePdf.ts') as { pdf: (hex: string) => Buffer }
type Host = import('electron').WebContentsView
type Spot = { x: number; y: number }
type Kept = { origin: string; notes: import('../core/notes/shape').Note[] }

/*
 * What a person wrote on a page stays until they throw it away, and stays with the page it was written about.
 * Every scene stands alone, so that one that fails does not hide the others: `node test/noteCare.ts crash spa`.
 */
const look = `<style>body{margin:0;font:16px/1.6 system-ui;color:#20302a;background:#fff}main{padding:28px 24px;height:1800px}
h1{margin:0 0 16px;font-size:30px}button{padding:10px 20px}#row{display:flex;gap:24px;margin:24px 0}</style>`
const page = (
  title: string,
  more = ''
) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title>${look}
<main><h1>${title}</h1><p id="lead">Opening hours and plants.</p><button id="start">Start</button>
<div id="row"><button id="one">One</button><button id="two">Two</button></div>${more}</main></html>`
/** Nothing of it can be made smaller without loss. */
const noise = `<!doctype html><title>Noise</title><style>body{margin:0;overflow:hidden}</style><canvas id=c></canvas><script>
const d=devicePixelRatio;c.width=innerWidth*d;c.height=innerHeight*d;c.style.width=innerWidth+'px';const x=c.getContext('2d'),i=x.createImageData(c.width,c.height);
for(let k=0;k<i.data.length;k++)i.data[k]=k%4==3?255:Math.random()*256;x.putImageData(i,0,0)</script>`
/** Fields and pictures whose names hide what the document and its forms are asked for. */
const named = page(
  'Clobbered',
  `<form id="stay">${['children', 'parentElement', 'id', 'className', 'classList', 'attributes', 'tagName', 'getAttribute', 'matches', 'closest', 'getBoundingClientRect', 'style', 'innerText', 'isConnected', 'querySelectorAll'].map((x) => `<input name="${x}" value="2" size="2">`).join('')}
<button type="button" id="book">Book</button><p id="inform">Words in a form</p></form>
${['title', 'body', 'documentElement', 'querySelector', 'querySelectorAll', 'elementsFromPoint', 'createElement', 'contentType'].map((x) => `<img name="${x}" alt="" width="4" height="4">`).join('')}<a id="__shikakiNotes" href="#">x</a>`
)

async function main() {
  const only = process.argv.slice(2)
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'note-care-')))
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html')
    const pages: Record<string, () => string> = {
      '/slow': () => page('Slow', '<img src="/late.png" alt="">'),
      '/docs/readme.pdf': () => page('Readme'),
      '/frame': () =>
        page('Frame', '<iframe id="inner" src="/about" style="width:400px;height:200px"></iframe>'),
      '/named': () => named,
      '/noise': () => noise
    }
    if (req.url === '/late.png') return void setTimeout(() => res.writeHead(404).end(), 4000)
    if (req.url === '/paper') return void res.setHeader('Content-Type', 'application/pdf').end(pdf('82a0'))
    res.end(pages[req.url!]?.() ?? page(req.url === '/' ? 'Garden' : req.url!.slice(1)))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const { port } = server.address() as import('node:net').AddressInfo
  const base = `http://127.0.0.1:${port}`
  const other = `http://localhost:${port}`
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  require('./fixtureTrust.ts')(store, project)
  const bin = path.join(home, 'bin')
  ;(require('./claudeDouble.ts') as { claudeDouble: (dir: string) => void }).claudeDouble(bin)
  if (process.platform === 'win32') program(path.join(bin, 'pi'), "console.log('Understood')")
  else fs.writeFileSync(path.join(bin, 'pi'), '#!/bin/sh\necho Understood\n', { mode: 0o755 })
  store.run("update threads set provider='claude',title='First' where id=?", sid)
  const second = Number(store.create(store.thread(sid).project, 'claude', 'Second'))
  store.set('edits:' + sid + ':claude', 'edit')
  for (const key of ['pi', 'ACP']) store.set('edits:' + sid + ':' + key, 'full')
  // This one only says that it cannot look at pictures once it runs.
  store.set('ACP', { cmd: process.execPath, args: [path.resolve('test/acpDouble.ts'), 'heard'] })
  store.set('active', sid)
  store.db.close()
  const start = async () => {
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
        SHIKAKI_TEST_AI: '1',
        SHIKAKI_CLI_PATH: bin,
        CLAUDE_CONFIG_DIR: path.join(home, 'claude'),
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
  let w = await app.firstWindow()
  let layer!: import('playwright').Page
  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
  const id = (value: string) => w.locator(`[data-id="${value}"]:visible`).first()
  const input = () => writing(w)
  const shots = () => w.locator('.attachments img')
  async function until<T>(read: () => T | Promise<T>, right: (value: T) => boolean, what: string, ms = 8000) {
    let last: T | undefined
    for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
      last = await Promise.resolve()
        .then(read)
        .catch(() => undefined)
      if (last !== undefined && right(last)) return last
    }
    throw Error(what + ': ' + JSON.stringify(last))
  }
  /** Something that is done to the page from outside, with its contents as `wc`. */
  const main = <T>(code: string) =>
    app.evaluate(({ BrowserWindow }, code) => {
      const [win] = BrowserWindow.getAllWindows()
      const views = win.contentView.children as Host[]
      const pages = views.filter((v) => !/\/(?:notes|panel)\.html$/.test(v.webContents.getURL()))
      const { webContents } = pages.find((x) => x.getVisible()) ?? pages[0]
      return new Function('wc', 'win', 'return ' + code)(webContents, win)
    }, code) as Promise<T>
  const inside = <T>(code: string) => main<T>(`wc.executeJavaScript(${JSON.stringify(code)})`)
  const rect = (selector: string) =>
    inside<Spot & { width: number; height: number }>(
      `(()=>{const {x,y,width,height}=Element.prototype.getBoundingClientRect.call(Document.prototype.querySelector.call(document,${JSON.stringify(selector)}));return {x,y,width,height}})()`
    )
  const mid = async (selector: string): Promise<Spot> => {
    const { x, y, width, height } = await rect(selector)
    return { x: x + width / 2, y: y + height / 2 }
  }
  /** Where the number of a note stands. */
  const corner = async (selector: string): Promise<Spot> => {
    const { x, y } = await rect(selector)
    return { x: x + 6, y: Math.max(26, y) - 10 }
  }
  const arrived = (to: string) =>
    until(
      () => inside<string>('location.href+document.readyState'),
      (x) => x === (to.startsWith('http') ? to : base + to) + 'complete',
      to
    )
  async function go(to: string) {
    await w.locator('.browserPane .browser-url').fill(to.startsWith('http') ? to : base + to)
    await w.locator('.browserPane .browser-url').press('Enter')
    await arrived(to)
    await wait(200)
  }
  const pressed = (name = 'pickElement') => id(name).getAttribute('aria-pressed')
  async function begin(name = 'pickElement') {
    if ((await pressed(name)) !== 'true') await id(name).click()
    await w.locator(`[data-id=${name}][aria-pressed=true]`).waitFor()
    layer = await noteLayer(app)
    await wait(250)
  }
  async function end() {
    for (const name of ['pickElement', 'drawPage']) {
      if ((await pressed(name)) === 'true') await id(name).click()
      await w.locator(`[data-id=${name}][aria-pressed=false]`).waitFor()
    }
  }
  const press = (key: string) =>
    layer.keyboard.press(key).catch((error) => {
      if (!layer.isClosed()) throw error
    })
  const own = (value: string) => layer.locator(`[data-id="${value}"]`)
  const card = () => layer.locator('.noteCard')
  const words = () => layer.locator('.noteCard textarea')
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(w, path.join(process.env.SCENE_DIR, name + '.png'))
  }
  const aim = () => layer.locator('.noteAim').innerText()
  const count = async () => Number(await layer.locator('.noteBar .noteCount').innerText())
  const counted = (n: number) => until(count, (x) => x === n, 'count ' + n)
  const said = (text: string | RegExp) =>
    layer.locator('.noteToast[data-on=true]', { hasText: text }).waitFor()
  const gone = () => card().waitFor({ state: 'detached' })
  const text = (value: string) =>
    until(
      () => words().inputValue({ timeout: 300 }),
      (x) => x === value,
      'the words ' + value
    )
  const click = async (spot: Spot) => {
    await layer.mouse.move(spot.x, spot.y)
    await layer.mouse.click(spot.x, spot.y)
  }
  const drag = async (from: Spot, to: Spot) => {
    await layer.mouse.move(from.x, from.y)
    await layer.mouse.down()
    await layer.mouse.move(to.x, to.y, { steps: 6 })
    await layer.mouse.up()
  }
  /** What is on the disk, where the addresses can be compared. */
  const sites = async () => {
    await wait(350)
    const file = path.join(home, 'notes.json')
    return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')).sites as Kept[]) : []
  }
  const noteAt = async (origin: string, comment: string) =>
    (await sites()).find((x) => x.origin === origin)?.notes.find((x) => x.comment === comment)
  /** Begins on an empty page, whatever the scene before has left. */
  async function fresh(to = '/') {
    await go(to)
    await begin()
    for (let i = 0; i < 3 && (await card().count()); i++) await press('Escape')
    if (await count()) {
      await own('note-clear').click()
      await own('note-sure').click()
      await counted(0)
    }
    await input().fill('')
    for (let n = await w.locator('.attachment').count(); n > 0; n--)
      await w.locator('.attachment .iconButton').first().click()
  }
  /** A key as the page gets it from the keyboard, with the focus where the person has put it. */
  const strike = (key: string, modifiers: string[] = [mod === 'Meta' ? 'meta' : 'control', 'shift']) =>
    main(
      `(wc.focus(),['keyDown','keyUp'].forEach((type)=>wc.sendInputEvent({type,keyCode:${JSON.stringify(key)},modifiers:${JSON.stringify(modifiers)}})))`
    )

  const show = (title: string) => w.locator('.sidebar').getByText(title, { exact: true }).first().click()
  const scenes: Record<string, () => Promise<void>> = {
    /** Words that belong to one note never get into another one. */
    async edit() {
      await fresh()
      await writeNote(layer, await mid('#one'), '古い注釈の文')
      await click(await corner('#one'))
      await text('古い注釈の文')
      await click(await mid('#start'))
      await wait(400)
      assert.equal(await card().getAttribute('aria-label'), '注釈を直す')
      assert.ok(await words().evaluate((el) => el === document.activeElement))
      await drag({ x: 300, y: 300 }, { x: 420, y: 380 })
      await wait(400)
      assert.equal(await card().getAttribute('aria-label'), '注釈を直す')
      await press('Escape')
      await gone()
      await click(await mid('#start'))
      await text('')
      await press('Escape')
    },
    /** A question about throwing something away is over as soon as the person goes on. */
    async asking() {
      await fresh()
      await click(await mid('#start'))
      await words().fill('はじめ')
      await press('Escape')
      await own('note-discard').waitFor()
      await words().click()
      await layer.keyboard.type('の続き')
      await own('note-discard').waitFor({ state: 'detached' })
      await press('Escape')
      await own('note-discard').waitFor()
      assert.equal(await words().inputValue(), 'はじめの続き')
      await own('note-keep').click()
      // The button that closes it asks as well.
      await own('note-cancel').click()
      await own('note-discard').click()
      await gone()
      await click(await mid('#start'))
      await text('')
      await press('Escape')
    },
    /** The page is on its way elsewhere, also to another site, while the note is saved. */
    async leaving() {
      for (const to of [base + '/slow', other + '/slow']) {
        await fresh()
        await click(await mid('#start'))
        await words().fill('Garden の Start ' + to)
        await inside(`void setTimeout(()=>location.href=${JSON.stringify(to)},30)`)
        await until(
          () => main<string>('wc.getURL()'),
          (x) => x === to,
          'on its way'
        )
        if (await card().count()) await press(mod + '+Enter')
        await arrived(to)
        await wait(500)
        const comment = 'Garden の Start ' + to
        let note = await noteAt(base, comment)
        if (!note) {
          // It was closed in time, so it waits on its own page.
          assert.equal(await card().count(), 0)
          await go('/')
          await text(comment)
          await press(mod + '+Enter')
          await gone()
          note = await noteAt(base, comment)
        }
        assert.equal(note?.url, base + '/')
        assert.equal(note?.facts.title, 'Garden')
        assert.equal(note?.targets[0].kind === 'element' && note.targets[0].selector, '#start')
        assert.equal(await noteAt(other, comment), undefined)
      }
    },
    /** An app that draws itself goes to another page without loading one. */
    async spa() {
      await fresh()
      await click(await mid('#start'))
      await words().fill('Garden の話')
      await inside(
        `history.pushState({},'','/second');document.title='Second';document.querySelector('h1').textContent='Second';0`
      )
      await gone()
      await own('note-waiting').waitFor()
      await click(await mid('#one'))
      await text('')
      await words().fill('Second の話')
      await press(mod + '+Enter')
      await counted(1)
      assert.equal((await noteAt(base, 'Second の話'))?.url, base + '/second')
      await own('note-waiting').click()
      await arrived('/')
      await text('Garden の話')
      assert.match(await aim(), /#start/)
      await press(mod + '+Enter')
      await counted(2)
      assert.equal((await noteAt(base, 'Garden の話'))?.url, base + '/')
      await own('note-waiting').waitFor({ state: 'detached' })
    },
    /** Loaded anew while something is written, with a note beside it that is looked at in between. */
    async reload() {
      await fresh()
      await writeNote(layer, await mid('h1'), '前の注釈')
      await click(await mid('#start'))
      await words().fill('書きかけの長い文')
      await inside('void setTimeout(()=>location.reload(),20)')
      await wait(1200)
      await text('書きかけの長い文')
      assert.match(await aim(), /#start/)
      await click(await corner('h1'))
      await said('入力中の注釈を保存')
      await text('書きかけの長い文')
      await press(mod + '+Enter')
      await counted(2)
    },
    /** Saved in the very moment in which the page goes, again and again. */
    async racing() {
      await fresh()
      for (let i = 0; i < 5; i++) {
        await click(await mid('#start'))
        await words().fill('移動と同時 ' + i)
        await press(mod + '+Enter')
        await wait(i * 12)
        await main('void wc.reload()')
        await wait(900)
        await counted(i + 1)
        await click(await mid('#one'))
        await card().waitFor({ timeout: 4000 })
        await press('Escape')
        await gone()
      }
    },
    /** The page is gone, but not what was written about it. */
    async crash() {
      await fresh()
      await click(await mid('#start'))
      await words().fill('消えてほしくない文')
      await main('void wc.forcefullyCrashRenderer()')
      await wait(500)
      await press(mod + '+Enter')
      await said('注釈を追加しました')
      await counted(1)
      await go('/')
      await begin()
      await counted(1)
      await click(await mid('#one'))
      await card().waitFor({ timeout: 4000 })
      await press('Escape')
    },
    /** Ending by the button of the app, by the cross and by the keys keeps it for the next time. */
    async ending() {
      await fresh()
      await click(await mid('#start'))
      await words().fill('また後で')
      const ways = [
        () => id('pickElement').click(),
        () => own('note-end').click(),
        () => press(mod + '+Shift+e')
      ]
      for (const leave of ways) {
        await leave()
        await w.locator('[data-id=pickElement][aria-pressed=false]').waitFor()
        await begin()
        await text('また後で')
      }
      await press('Escape')
      await press('Escape')
      await gone()
      await end()
      await begin()
      assert.equal(await card().count(), 0)
    },
    /** A note that somebody deleted meanwhile becomes a new one instead of nothing. */
    async editGone() {
      await fresh()
      await writeNote(layer, await mid('#one'), '元の文')
      await click(await corner('#one'))
      await text('元の文')
      await words().fill('直した文')
      await own('note-list').click()
      await layer.locator('[data-note="1"]').hover()
      await own('note-drop').click()
      await counted(0)
      await own('note-save').click()
      await said('新しい注釈')
      await counted(1)
      assert.equal((await noteAt(base, '直した文'))?.url, base + '/')
    },
    /** What is drawn on a picture stays with its page until it is wiped away or handed over. */
    async still() {
      await fresh()
      await end()
      const clean = () => own('still-clear').isDisabled()
      await begin('drawPage')
      await drag({ x: 60, y: 120 }, { x: 220, y: 180 })
      await until(clean, (x) => !x, 'drawn')
      const closed = () => w.locator('[data-id=drawPage][aria-pressed=false]').waitFor()
      for (const leave of [
        () => press('Escape'),
        () => own('still-cancel').click(),
        () => press(mod + '+Shift+d'),
        () => press(mod + '+Shift+e')
      ]) {
        await leave()
        await closed()
        await end()
        await begin('drawPage')
        await until(clean, (x) => !x, 'still there')
      }
      // Letters that are being typed count as written.
      await press('t')
      await layer.mouse.click(300, 300)
      await layer.keyboard.type('ここ')
      await end()
      await begin('drawPage')
      await press(mod + '+Shift+d')
      await begin('drawPage')
      await own('still-clear').click()
      await until(clean, (x) => x, 'wiped')
      await end()
      await begin('drawPage')
      await until(clean, (x) => x, 'stays wiped')
      await end()
    },
    /** The list makes room for the card, numbers run page by page, and the rest as in the model. */
    async manners() {
      await fresh()
      await writeNote(layer, await mid('#one'), 'A1')
      await go('/about')
      await writeNote(layer, await mid('#one'), 'B')
      await go('/')
      await writeNote(layer, await mid('#two'), 'A2')
      await own('note-list').click()
      const rows = () => layer.locator('.noteRow').allInnerTexts()
      assert.deepEqual(
        (await rows()).map((x) => x.replace(/\s+/g, ' ').slice(0, 4).trim()),
        ['1 A1', '2 A2', '3 B']
      )
      await click(await mid('#start'))
      await card().waitFor()
      assert.equal(await layer.locator('.noteList').count(), 0)
      // The one that was added last goes up and down.
      await layer.keyboard.down('Shift')
      await click(await mid('#lead'))
      await layer.keyboard.up('Shift')
      await layer.locator('.noteKind', { hasText: '対象 2 件' }).waitFor()
      await press('ArrowUp')
      await wait(300)
      await press(mod + '+Enter')
      await wait(100)
      await words().fill('ふたつ')
      await press(mod + '+Enter')
      await gone()
      const note = await noteAt(base, 'ふたつ')
      assert.deepEqual(
        note?.targets.map((x) => x.kind === 'element' && x.tag),
        ['button', 'main']
      )
      // The eraser takes one thing with every press, and the card stays when the last one is gone.
      await press('d')
      await drag({ x: 40, y: 400 }, { x: 200, y: 400 })
      await card().waitFor()
      await words().fill('線の話')
      await press('Escape')
      await own('note-keep').click()
      await drag({ x: 40, y: 360 }, { x: 200, y: 360 })
      await until(aim, (x) => x.includes('2 本'), 'two strokes')
      await own('note-erase').click()
      await drag({ x: 100, y: 360 }, { x: 100, y: 402 })
      await until(aim, (x) => x.includes('1 本'), 'one left')
      await wait(200)
      assert.match(await aim(), /1 本/)
      await click({ x: 100, y: 400 })
      await wait(300)
      await text('線の話')
      await press(mod + '+Enter')
      await said('対象がありません')
      await own('note-select').click()
      await click(await mid('#start'))
      await until(aim, (x) => x.includes('#start'), 'a new target')
      await text('線の話')
      await press(mod + '+Enter')
      await counted(5)
    },
    /** Names in the page hide what it is asked for. */
    async named() {
      await fresh('/named')
      for (const selector of ['#book', '#inform', '#stay', 'h1']) {
        const { x, y } = selector === '#stay' ? await rect(selector) : await mid(selector)
        await click(selector === '#stay' ? { x: x + 400, y: y + 2 } : { x, y })
        await card().waitFor()
        if (selector !== 'h1') assert.match(await aim(), new RegExp(selector))
        await words().fill('欄 ' + selector)
        await press(mod + '+Enter')
        await gone()
      }
      await counted(4)
      assert.equal((await noteAt(base, '欄 #book'))?.facts.title, 'Clobbered')
    },
    /** The kind of a page is what it is, not what its address ends with. */
    async keys() {
      for (const to of ['/docs/readme.pdf', '/frame']) {
        await go(to)
        await end()
        if (to === '/frame') {
          const { x, y } = await mid('#inner')
          await main(
            `(wc.focus(),['mouseDown','mouseUp'].forEach((type)=>wc.sendInputEvent({type,x:${Math.round(x)},y:${Math.round(y)},button:'left',clickCount:1})))`
          )
          await until(
            () => inside('document.activeElement.tagName'),
            (x) => x === 'IFRAME',
            'inside of the frame'
          )
        }
        await strike('E')
        await w.locator('[data-id=pickElement][aria-pressed=true]').waitFor()
        await wait(600)
        assert.equal(await pressed(), 'true', to)
        await end()
      }
      // A document takes every key itself, and its address may say nothing about that.
      await go('/paper').catch(() => undefined)
      await wait(800)
      for (const [key, name] of [
        ['E', 'pickElement'],
        ['D', 'drawPage']
      ] as const) {
        await strike(key)
        await w.locator(`[data-id=${name}][aria-pressed=true]`).waitFor()
        await wait(900)
        assert.equal(await pressed(name), 'true', 'once in a document: ' + key)
        await strike(key)
        await w.locator(`[data-id=${name}][aria-pressed=false]`).waitFor()
        await wait(900)
        assert.equal(await pressed(name), 'false', 'and once back: ' + key)
      }
      // Beside the page they do nothing, and not something else either.
      const tree = () => w.locator('.workArea').evaluate((el) => el.textContent + ' ' + el.clientWidth)
      const before = await tree()
      await input().focus()
      for (const key of ['e', 'd']) await w.keyboard.press(mod + '+Shift+' + key)
      await wait(400)
      assert.equal(await tree(), before)
      assert.deepEqual([await pressed(), await pressed('drawPage')], ['false', 'false'])
      if (process.platform !== 'darwin') return
      // Keys that notes have no use for go on to the app.
      await fresh()
      await main(`(globalThis.heard=[],win.webContents.on('before-input-event',()=>0),0)`)
      await w.evaluate(() => {
        Object.assign(window, { heard: [] })
        window.addEventListener(
          'keydown',
          (e) => (window as unknown as { heard: string[] }).heard.push(e.key),
          true
        )
      })
      await app.evaluate(({ webContents }) => {
        const wc = webContents.getAllWebContents().find((x) => x.getURL().endsWith('/notes.html'))!
        wc.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers: ['control'] })
      })
      await until(
        () => w.evaluate(() => (window as unknown as { heard: string[] }).heard),
        (x) => x.includes('Tab'),
        'Ctrl+Tab'
      )
    },
    /** The focus stays with the person when the page loads itself anew. */
    async focus() {
      await fresh()
      await click(await mid('#start'))
      await words().fill('打っている途中')
      await main(`(globalThis.taken=0,wc.on('focus',()=>taken++),0)`)
      await inside('void setTimeout(()=>location.reload(),20)')
      await wait(1200)
      // Whether the page takes the keys by itself only shows in a window that has the focus of this computer.
      assert.equal(await main('globalThis.taken'), 0)
      await text('打っている途中')
      assert.ok(await words().evaluate((el) => el === document.activeElement))
    },
    /** More than a message holds stays behind whole, and is told. */
    async much() {
      await fresh()
      await writeNote(layer, await mid('#start'), 'ひな形')
      const [site] = (await sites()).filter((x) => x.origin === base)
      const [one] = site.notes
      const file = path.join(home, 'notes.json')
      await app.close()
      const all = JSON.parse(fs.readFileSync(file, 'utf8')) as { sites: Kept[] }
      const target = { ...one.targets[0], words: 'う'.repeat(300), selector: 'え'.repeat(700) }
      all.sites.find((x) => x.origin === base)!.notes = Array.from({ length: 60 }, (_, i) => ({
        ...one,
        id: crypto.randomUUID(),
        comment: `多い ${i + 1} ` + 'あ'.repeat(1900),
        targets: [target]
      })) as Kept['notes']
      fs.writeFileSync(file, JSON.stringify(all))
      app = await start()
      w = await app.firstWindow()
      w.setDefaultTimeout(10000)
      await w.locator('.browserPane .browser-url').waitFor()
      await go('/')
      await begin()
      await counted(60)
      await own('note-hand').click()
      await said(/残り \d+ 件は次に渡せます/)
      const left = await until(count, (n) => n < 60, 'some are gone')
      assert.ok(left > 0)
      const draft = await input().inputValue()
      const heads = [...draft.matchAll(/^#### \d+\. 多い (\d+) あ{1900}$/gm)].map(([, n]) => Number(n))
      assert.deepEqual(
        heads,
        Array.from({ length: 60 - left }, (_, i) => i + 1)
      )
      assert.ok(draft.length <= 200000)
      const message = await layer.locator('.noteToast').innerText()
      assert.match(message, new RegExp(`${60 - left} 件.*残り ${left} 件`))
      await input().fill('')
      await own('note-hand').click()
      await until(count, (n) => n < left, 'the next ones')
      await input().fill('')
    },
    /** A picture that cannot be made small by itself still gets into the conversation. */
    async noise() {
      const size = await main<number[]>('win.getContentSize()')
      await main('win.setContentSize(1700, 1000)')
      await wait(500)
      await go('/')
      await begin()
      await fresh('/noise')
      await end()
      await begin('drawPage')
      await drag({ x: 60, y: 60 }, { x: 220, y: 180 })
      await own('still-done').click()
      await until(
        () => shots().count(),
        (n) => n === 1,
        'the picture',
        15000
      )
      await w.locator('.attachment .iconButton').first().click()
      await end()
      await main(`win.setContentSize(${size[0]}, ${size[1]})`)
      await wait(300)
    },
    /** Pictures stay with the conversation they were put into. */
    async conversations() {
      await fresh()
      await writeNote(layer, await mid('#start'), '別の会話へ行って戻る')
      await own('note-hand').click()
      await counted(0)
      await until(
        () => shots().count(),
        (n) => n === 1,
        'handed over'
      )
      await show('Second')
      await until(
        () => shots().count(),
        (n) => n === 0,
        'the other one'
      )
      await show('First')
      await until(
        () => shots().count(),
        (n) => n === 1,
        'back again'
      )
      assert.match(await input().inputValue(), /note-1\.(?:png|jpeg)/)
      assert.ok(second > sid)
    },
    /** An AI that cannot look at pictures gets the words, and nobody finds that out by an error. */
    async blind() {
      const use = async (provider: string) => {
        await w.evaluate(
          ([sid, provider]) => window.shikaki.call('provider', { sid, provider, model: '', effort: '' }),
          [sid, provider] as const
        )
        await show('Second')
        await show('First')
        await wait(300)
      }
      await fresh()
      await writeNote(layer, await mid('#start'), '画像つきで渡す')
      await own('note-hand').click()
      await until(
        () => shots().count(),
        (n) => n === 1,
        'handed over'
      )
      await use('pi')
      await id('send').click()
      const dialog = w.locator('dialog[open]', { hasText: '画像を読めません' })
      await dialog.waitFor()
      await shot('care-blind')
      await dialog.locator('[data-id=cancelDecision]').click()
      assert.equal(await shots().count(), 1)
      assert.match(await input().inputValue(), /画像つきで渡す/)
      const log = () =>
        w.evaluate((sid) => window.shikaki.call('history', { sid, before: 1e9 }), sid) as Promise<
          { role: string; body: string }[]
        >
      const last = (role: string, body: RegExp) =>
        until(log, (all) => all.at(-1)?.role === role && body.test(all.at(-1)!.body), role)
      await id('send').click()
      await dialog.locator('[data-id=acceptDecision]').click()
      await last('assistant', /Understood/)
      assert.ok(!(await log()).some((x) => x.role === 'failed'))
      // The words are gone from the input. The picture waits for an AI that can look at it.
      assert.equal(await input().inputValue(), '')
      assert.equal(await shots().count(), 1)
      await use('ACP')
      const question = w.locator('.question', { hasText: 'この AI は画像を読めません' })
      await input().fill('実行してから分かる')
      await id('send').click()
      await question.waitFor()
      await shot('care-question')
      await question.locator('button', { hasText: '拒否' }).first().click()
      await w.locator('.failed', { hasText: '画像を読めないので、送りませんでした' }).waitFor()
      assert.equal(await shots().count(), 1)
      await shot('care-declined')
      await input().fill('文だけでよい')
      await id('send').click()
      await question.locator('[data-id=sendWords]').click()
      await last('assistant', /文だけでよい/)
      assert.doesNotMatch((await log()).at(-1)!.body, /"image"|image 1/)
      await use('pi')
      await fresh()
      await writeNote(layer, await mid('#start'), '文だけで渡す')
      await own('note-hand').click()
      await said('この AI は画像を読めないので、文だけ入れました')
      await shot('care-words')
      assert.equal(await shots().count(), 0)
      assert.doesNotMatch(await input().inputValue(), /note-1\./)
      await use('claude')
    },
    /** Notes and the panel that changes a page never lie over it together, and neither loses anything by it. */
    async apart() {
      const over = (name: string) =>
        main<number>(
          `win.contentView.children.filter((x)=>x.webContents?.getURL().endsWith('/${name}.html')&&x.getVisible()).length`
        )
      const looks = () => id('pageLooks')
      await fresh()
      await click(await mid('#start'))
      await words().fill('見た目の前に書いた')
      assert.equal(await over('notes'), 1)
      await looks().click()
      await w.locator('[data-id=pageLooks][aria-pressed=true]').waitFor()
      await until(
        () => over('panel'),
        (n) => n === 1,
        'the panel'
      )
      assert.equal(await over('notes'), 0)
      assert.equal(await pressed(), 'false')
      for (const key of ['E', 'D']) await strike(key)
      await wait(600)
      assert.deepEqual([await over('notes'), await over('panel')], [0, 1])
      await shot('care-apart')
      await looks().click()
      await w.locator('[data-id=pageLooks][aria-pressed=false]').waitFor()
      assert.equal(await over('panel'), 0)
      await begin()
      await text('見た目の前に書いた')
      await press('Escape')
      await own('note-discard').click()
      await gone()
    },
    /** A terminal beside the page keeps its own keys. */
    async terminal() {
      await fresh()
      await end()
      await main('win.setContentSize(1500, 900)')
      // Another AI has answered in the first conversation, which the screen of this one would know nothing of.
      await show('Second')
      await id('preview').click()
      await w.locator('.browserPane .browser-url').waitFor()
      await id('ownScreen').click()
      await w.locator('.ownScreen .xterm-rows').first().waitFor()
      await wait(600)
      const panes = () => w.locator('.ownScreen .splitPane').count()
      const before = await panes()
      await w.locator('.ownScreen .xterm-helper-textarea').first().focus()
      await w.keyboard.press(mod + '+Shift+d')
      await until(panes, (n) => n === before + 1, 'split')
      assert.equal(await pressed('drawPage'), 'false')
    },
    /** Where nobody answers there is no input, and what was copied is not called a failure. */
    async resting() {
      await go('/')
      await app.close()
      const later = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
      later.run(
        "insert into bots(name,hue,seed,picture,changed,provider,model,effort,access,project,place,created,paused) values('Mika',1,1,'',1,'claude','','','read',(select project from threads where id=?),1,1,1)",
        sid
      )
      later.run('update threads set bot=(select max(id) from bots) where id=?', sid)
      later.set('active', sid)
      later.db.close()
      app = await start()
      w = await app.firstWindow()
      w.setDefaultTimeout(10000)
      await w.locator('.browserPane .browser-url').waitFor()
      await wait(600)
      await begin('drawPage')
      await drag({ x: 60, y: 60 }, { x: 220, y: 180 })
      await own('still-done').click()
      await said('コピーしました')
      await w.locator('[data-id=drawPage][aria-pressed=false]').waitFor()
      assert.equal(
        await app.evaluate(() => (globalThis as unknown as { copies: unknown[] }).copies.length),
        1
      )
    }
  }
  const failed: string[] = []
  try {
    w.setDefaultTimeout(8000)
    await w.locator('button[data-mode=development]').click()
    await id('preview').click()
    await go('/')
    for (const [name, run] of Object.entries(scenes)) {
      if (only.length && !only.includes(name)) continue
      try {
        await Promise.race([
          run(),
          wait(90000).then(() => {
            throw Error('too long')
          })
        ])
        console.log(name + ' OK')
      } catch (error) {
        failed.push(name)
        console.error(name + ' FAILED', error instanceof Error ? error.message.slice(0, 900) : error)
        if (process.env.SCENE_DIR && layer && !layer.isClosed())
          await layer
            .screenshot({ path: path.join(process.env.SCENE_DIR, 'care-' + name + '.png') })
            .catch(() => undefined)
        await end().catch(() => undefined)
      }
    }
  } finally {
    await app.close().catch(() => undefined)
    server.closeAllConnections()
    server.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
  if (failed.length) throw Error('Failed: ' + failed.join(', '))
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
