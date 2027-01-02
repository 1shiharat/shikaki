const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
type Item = {
  id: string
  type?: string
  text?: string
  label?: string
  file?: string
  shape?: string
  color?: string
  x: number
  y: number
  width: number
  height: number
  fromNode?: string
  toNode?: string
  fromEnd?: string
  points?: number[]
}
type Drawing = { nodes: Item[]; edges: Item[]; ink?: Item[]; mine?: number }

/** A canvas: drawn by hand, kept in a file, and shared with whoever else writes that file. */
async function main() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'drawn-')))
  const home = path.join(root, 'home')
  const project = path.join(root, 'Orbit')
  for (const x of [home, project, path.join(project, 'docs')]) fs.mkdirSync(x)
  fs.writeFileSync(path.join(project, 'docs/plan.md'), '# Plan\n\nRooms first, hours later.\n')
  fs.writeFileSync(path.join(project, 'broken.canvas'), '{"nodes":[{"id":"a"')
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
  const until = async <T>(read: () => T | Promise<T>, right: (value: T) => boolean, what: string) => {
    let last: T | undefined
    for (let i = 0; i < 80; i++) {
      try {
        last = await read()
        if (right(last)) return last
      } catch {
        last = undefined
      }
      await new Promise((ok) => setTimeout(ok, 100))
    }
    throw Error(what + ': ' + JSON.stringify(last))
  }
  const file = path.join(project, 'canvas.canvas')
  const saved = (): Drawing => JSON.parse(fs.readFileSync(file, 'utf8'))
  const becomes = (right: (value: Drawing) => boolean, what: string) => until(saved, right, what)
  const card = (text: string) => w.locator('.canvasWorld .canvasNode', { hasText: text }).last()
  const middle = async (text: string) => {
    const box = (await card(text).boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
  }
  const drag = async (from: { x: number; y: number }, by: [number, number], more?: string) => {
    await w.mouse.move(from.x, from.y)
    if (more) await w.keyboard.down(more)
    await w.mouse.down()
    for (const part of [0.3, 0.7, 1]) await w.mouse.move(from.x + by[0] * part, from.y + by[1] * part)
    await w.mouse.up()
    if (more) await w.keyboard.up(more)
  }
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(w, path.join(process.env.SCENE_DIR, name + '.png'))
  }
  const step = (name: string) => console.log('·', name)
  const named = (drawing: Drawing, text: string) => drawing.nodes.find((x) => x.text === text)!
  const outside = (change: (drawing: Drawing) => void) => {
    const drawing = saved()
    change(drawing)
    fs.writeFileSync(file, JSON.stringify(drawing, null, 2))
  }
  try {
    step('an empty canvas')
    await w.locator('button[data-mode=development]').click()
    await id('preview').click()
    await id('addTab').click()
    await id('add-canvas').click()
    await w.locator('.canvasEmpty').waitFor()
    assert.equal(fs.readFileSync(file, 'utf8'), '')
    const surface = (await w.locator('.canvasSurface').boundingBox())!
    const at = (x: number, y: number) => ({ x: surface.x + x, y: surface.y + y })
    await shot('canvas-empty')

    step('notes with the keys')
    // A note, and one that follows it, only with the keys.
    const spot = at(150, 200)
    await w.mouse.dblclick(spot.x, spot.y)
    await w.keyboard.type('Kickoff')
    await w.keyboard.press('Escape')
    await becomes((x) => x.nodes[0]?.text === 'Kickoff', 'first note')
    await w.keyboard.press('Meta+Enter')
    await w.keyboard.type('Wireframes')
    await w.keyboard.press('Meta+Enter')
    await w.keyboard.type('Build')
    await w.keyboard.press('Escape')
    const chain = await becomes((x) => x.edges.length === 2 && !!named(x, 'Build'), 'chain')
    assert.equal(chain.edges[1].fromNode, named(chain, 'Wireframes').id)
    assert.equal(chain.edges[1].toNode, named(chain, 'Build').id)
    assert.equal(chain.nodes[0].color, '3')

    step('one step, also after another tab')
    // Dragging is one step, which can be taken back, also after another tab was open.
    await w.keyboard.press('Shift+Digit1')
    await w.waitForTimeout(400)
    const was = named(saved(), 'Kickoff')
    await drag(await middle('Kickoff'), [30, 110], 'Alt')
    const lower = await becomes((x) => named(x, 'Kickoff').y > was.y + 80, 'moved')
    await id('addTab').click()
    await id('add-changes').click()
    await w.locator('.canvasPane').waitFor({ state: 'detached' })
    await w.locator('[role=tab]', { hasText: 'canvas.canvas' }).first().click()
    await w.locator('.canvasSurface').click({ position: { x: 20, y: 60 } })
    await w.keyboard.press('Meta+z')
    await becomes((x) => named(x, 'Kickoff').y === was.y, 'taken back')
    await w.keyboard.press('Meta+Shift+z')
    await becomes((x) => named(x, 'Kickoff').y === named(lower, 'Kickoff').y, 'done again')
    await w.keyboard.press('Meta+z')
    await becomes((x) => named(x, 'Kickoff').y === was.y, 'taken back again')

    step('two sides at once')
    // An agent writes while the person draws. Both stay, and what is new is shown.
    outside((x) => {
      named(x, 'Wireframes').text = 'Wireframes, reviewed'
      x.nodes.push({ id: 'agent', type: 'text', text: 'Risks' } as Item)
      x.mine = 7
    })
    await drag(await middle('Build'), [0, 60], 'Alt')
    const both = await becomes(
      (x) => x.nodes.length === 4 && named(x, 'Build').y > named(chain, 'Build').y,
      'both'
    )
    assert(named(both, 'Wireframes, reviewed'))
    assert.equal(both.mine, 7)
    await card('Risks').waitFor()
    outside((x) => (named(x, 'Risks').text = 'Risks: time'))
    await w.locator('.canvasNode[data-fresh]', { hasText: 'Risks: time' }).waitFor()

    // Taking a step back leaves alone what the agent did.
    await w.locator('.canvasSurface').click({ position: { x: 20, y: 60 } })
    await w.keyboard.press('Meta+z')
    const mine = await becomes((x) => named(x, 'Build').y === named(chain, 'Build').y, 'own step')
    assert(named(mine, 'Risks: time'))

    step('shapes and lines')
    // A shape, a line from its side to a card, a name on the line, and its arrows.
    await w.keyboard.press('Shift+Digit1')
    await w.waitForTimeout(400)
    const low = Math.max(
      ...(await Promise.all(['Kickoff', 'Build', 'Risks'].map(middle))).map((x) => x.box.y + x.box.height)
    )
    await w.keyboard.press('d')
    await drag(
      { x: surface.x + surface.width / 2 - 60, y: Math.min(low + 26, surface.y + surface.height - 190) },
      [120, 84]
    )
    await w.keyboard.type('Ship?')
    await w.keyboard.press('Escape')
    await becomes((x) => named(x, 'Ship?')?.shape === 'diamond', 'shape')
    await card('Ship?').hover()
    const port = (await w.locator('.canvasPort[data-port="left"]').boundingBox())!
    const goal = await middle('Kickoff')
    const start = { x: port.x + port.width / 2, y: port.y + port.height / 2 }
    await drag(start, [goal.x - start.x, goal.y - start.y])
    const joined = await becomes((x) => x.edges.length === 3, 'line')
    assert.equal(joined.edges[2].toNode, named(joined, 'Kickoff').id)
    const edge = joined.edges[2].id
    const onLine = await w
      .locator(`g[data-edge="${edge}"] path`)
      .nth(1)
      .evaluate((el) => {
        const line = el as SVGPathElement
        const p = line.getPointAtLength(line.getTotalLength() * 0.5).matrixTransform(line.getScreenCTM()!)
        return { x: p.x, y: p.y }
      })
    await w.mouse.click(onLine.x, onLine.y)
    await id('canvasArrow').click()
    await becomes((x) => x.edges[2].fromEnd === 'arrow', 'both arrows')
    await id('canvasLabel').click()
    await w.keyboard.type('not yet')
    await w.keyboard.press('Enter')
    await becomes((x) => x.edges[2].label === 'not yet', 'name of a line')

    step('pen and eraser')
    // The pen, and the eraser.
    await w.keyboard.press('p')
    await id('canvasColor-1').click()
    await drag(at(40, 90), [90, 14])
    await drag(at(40, 130), [90, 14])
    const inked = await becomes((x) => x.ink?.length === 2, 'ink')
    assert.equal(inked.ink![0].color, '1')
    assert(inked.ink![0].points!.length < 12)
    await w.keyboard.press('e')
    await drag(at(80, 115), [0, 40])
    await becomes((x) => x.ink?.length === 1, 'wiped')
    await w.keyboard.press('v')
    await shot('canvas-drawn')

    step('several at once')
    // Several at once: lined up, put into a group that takes them along, and copied.
    await w.keyboard.press('Escape')
    await card('Kickoff').click({ position: { x: 12, y: 12 } })
    await card('Wireframes').click({ position: { x: 12, y: 12 }, modifiers: ['Shift'] })
    await card('Build').click({ position: { x: 12, y: 12 }, modifiers: ['Shift'] })
    await id('canvasAlign').click()
    await id('canvasAlign-top').click()
    await becomes((x) => named(x, 'Kickoff').y === named(x, 'Build').y, 'lined up')
    await w.keyboard.press('Meta+g')
    await w.keyboard.type('Phase one')
    await w.keyboard.press('Enter')
    const grouped = await becomes(
      (x) => x.nodes[0].type === 'group' && x.nodes[0].label === 'Phase one',
      'group'
    )
    await w.keyboard.press('Shift+ArrowDown')
    await becomes(
      (x) =>
        x.nodes[0].y === grouped.nodes[0].y + 10 &&
        named(x, 'Kickoff').y === named(grouped, 'Kickoff').y + 10,
      'group moves'
    )
    await w.keyboard.press('Escape')
    await card('Risks').click({ position: { x: 12, y: 12 } })
    await shot('canvas-chosen')
    await w.keyboard.press('Meta+d')
    await becomes((x) => x.nodes.filter((n) => n.text === 'Risks: time').length === 2, 'copy')
    await w.keyboard.press('Backspace')
    await becomes((x) => x.nodes.filter((n) => n.text === 'Risks: time').length === 1, 'removed')
    await card('Risks').click({ position: { x: 12, y: 12 } })
    // Without the clipboard of this computer, which belongs to somebody.
    const clip = (kind: string, data: Record<string, string>) =>
      w.evaluate(
        ({ kind, data }) => {
          const clipboardData = new DataTransfer()
          for (const [type, text] of Object.entries(data)) clipboardData.setData(type, text)
          document.activeElement!.dispatchEvent(
            new ClipboardEvent(kind, { clipboardData, bubbles: true, cancelable: true })
          )
          return Object.fromEntries([...clipboardData.types].map((x) => [x, clipboardData.getData(x)]))
        },
        { kind, data }
      )
    const taken = await clip('copy', {})
    assert.equal(taken['text/plain'], 'Risks: time')
    await clip('paste', taken)
    await becomes((x) => x.nodes.filter((n) => n.text === 'Risks: time').length === 2, 'pasted')
    await w.keyboard.press('Meta+z')
    await becomes((x) => x.nodes.filter((n) => n.text === 'Risks: time').length === 1, 'paste taken back')
    await clip('paste', { 'text/plain': 'https://example.com/pricing' })
    await becomes((x) => x.nodes.some((n) => n.type === 'link'), 'link')
    await w.keyboard.press('Backspace')

    step('files and pictures')
    // A file of the project, and a picture from outside, which becomes a file next to the canvas.
    await w.evaluate(() => {
      const dataTransfer = new DataTransfer()
      dataTransfer.setData('application/x-shikaki-file', 'docs/plan.md')
      const el = document.querySelector('.canvasSurface')!
      const box = el.getBoundingClientRect()
      const init = {
        dataTransfer,
        bubbles: true,
        cancelable: true,
        clientX: box.x + box.width - 170,
        clientY: box.y + 160
      }
      el.dispatchEvent(new DragEvent('dragover', init))
      el.dispatchEvent(new DragEvent('drop', init))
    })
    await w.locator('.canvasFile', { hasText: 'Rooms first' }).waitFor()
    const dot = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    )
    await w
      .locator('.canvasPane input[type=file]')
      .setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: dot })
    const shown = await becomes(
      (x) => x.nodes.some((n) => /^images\/[\d-]+\.png$/.test(n.file ?? '')),
      'picture'
    )
    const kept = shown.nodes.find((n) => n.file?.startsWith('images/'))!.file!
    assert.deepEqual(fs.readFileSync(path.join(project, kept)), dot)
    await w.locator('.canvasNode > img').waitFor()
    // What calls itself a picture and is none does not get in.
    const refused = await w.evaluate(
      (sid) =>
        window.shikaki
          .call('keepPicture', { sid, file: 'canvas.canvas', data: 'data:image/png;base64,PHNjcmlwdD4=' })
          .then(
            () => '',
            (e: Error) => e.message
          ),
      sid
    )
    assert.match(refused, /Image/)

    step('to the agent')
    // A part of it goes to the agent, with names it can use.
    await w.keyboard.press('Shift+Digit1')
    await w.waitForTimeout(400)
    await card('Risks').click({ position: { x: 12, y: 12 } })
    await id('canvasAsk').click()
    const draft = await until(
      () => writing(w).inputValue(),
      (x) => x.includes('canvas.canvas'),
      'draft'
    )
    assert.match(draft, /- `agent` text: Risks: time/)
    assert.match(draft, /JSON Canvas/)
    await shot('canvas-all')

    step('far away and in order')
    // Everything far away can be found again, and tidying up puts it in order.
    await w.locator('.canvasSurface').click({ position: { x: 20, y: 60 } })
    outside((x) =>
      x.nodes.push({ id: 'far', type: 'text', text: 'Far', x: 9000, y: 9000, width: 100, height: 60 })
    )
    await id('canvasSee').click()
    await until(
      async () => (await middle('Far')).box,
      (b) => b.x > surface.x && b.x < surface.x + surface.width,
      'seen'
    )
    await w.locator('.canvasSurface').click({ position: { x: 20, y: 60 }, button: 'right' })
    await id('canvasTidyAll').click()
    await becomes((x) => named(x, 'Far').x < 6000, 'in order')

    step('leaving at once')
    // Leaving right after a change asks nothing and loses nothing.
    await w.keyboard.press('Shift+Digit1')
    await w.waitForTimeout(400)
    await card('Far').click({ position: { x: 5, y: 5 } })
    await w.keyboard.press('Backspace')
    await w.locator('[role=tab]', { hasText: 'canvas.canvas' }).first().hover()
    await w.locator('[role=tab]', { hasText: 'canvas.canvas' }).first().click({ button: 'middle' })
    await w.locator('.canvasPane').waitFor({ state: 'detached' })
    assert(!saved().nodes.some((x) => x.text === 'Far'))
    assert.equal(await w.locator('dialog[open]').count(), 0)

    step('not a canvas')
    // A file that is no canvas is shown as what it is and never written over.
    if (!(await w.locator('.explorer:visible').count())) await id('treeToggle').click()
    await w.locator('.explorer .fileRow', { hasText: 'broken.canvas' }).click()
    await id('canvasSource').waitFor()
    await shot('canvas-broken')
    await id('canvasSource').click()
    await w.locator('.editorPane .cm-content').waitFor()
    assert.equal(fs.readFileSync(path.join(project, 'broken.canvas'), 'utf8'), '{"nodes":[{"id":"a"')

    step('written by an agent, without places')
    fs.writeFileSync(
      path.join(project, 'flow.canvas'),
      JSON.stringify({
        nodes: [
          {
            id: 'idea',
            type: 'text',
            text: '# Sign-up\n\nWhat a new member sees, from the first page to the first booking.'
          },
          { id: 'mail', type: 'text', text: '**Address**\n\n- one field\n- no password yet', color: '5' },
          {
            id: 'sent',
            type: 'text',
            text: 'Is the link used within a day?',
            shape: 'diamond',
            width: 230,
            height: 150,
            color: '3'
          },
          { id: 'room', type: 'text', text: '**First room**\n\nSuggested from the city.', color: '4' },
          {
            id: 'again',
            type: 'text',
            text: 'Send it again',
            shape: 'ellipse',
            width: 170,
            height: 90,
            color: '1'
          },
          { id: 'plan', type: 'file', file: 'docs/plan.md' }
        ],
        edges: [
          { fromNode: 'idea', toNode: 'mail' },
          { fromNode: 'mail', toNode: 'sent' },
          { fromNode: 'sent', toNode: 'room', label: 'yes', color: '4' },
          { fromNode: 'sent', toNode: 'again', label: 'no', color: '1' },
          { fromNode: 'again', toNode: 'mail' }
        ]
      })
    )
    await id('fileMenu').click()
    await w.locator('.menu button', { hasText: '更新' }).first().click()
    await w.locator('.explorer .fileRow', { hasText: 'flow.canvas' }).click()
    await card('Sign-up').waitFor()
    await w.waitForTimeout(300)
    const places = await w
      .locator('.canvasWorld > .canvasNode')
      .evaluateAll((all) => all.map((x) => x.getBoundingClientRect().toJSON() as DOMRect))
    for (const a of places)
      for (const b of places)
        assert(a === b || a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y)
    // It begins large enough to read.
    assert(
      (await w.locator('.canvasWorld').evaluate((x) => new DOMMatrix(getComputedStyle(x).transform).a)) >=
        0.45
    )
    // Looking at it writes nothing.
    assert(!fs.readFileSync(path.join(project, 'flow.canvas'), 'utf8').includes('"x"'))
    await shot('canvas-flow')
    await id('canvasFit').click()
    await w.waitForTimeout(400)
    await card('First room').click()
    await id('canvasColor').click()
    await id('canvasColor-4').hover()
    await shot('canvas-colors')
    await w.keyboard.press('Escape')
    // The button goes away with what it removed, and the keys still belong to the canvas.
    await id('canvasDrop').click()
    await card('First room').waitFor({ state: 'detached' })
    await w.keyboard.press('Meta+z')
    await card('First room').waitFor()
    await w.keyboard.press('Escape')

    step('the window closes right after a change')
    await card('First room').click()
    await w.keyboard.press('Shift+ArrowDown')
    const gone = app.waitForEvent('close')
    await w.evaluate(() => window.close())
    await gone
    const last = JSON.parse(fs.readFileSync(path.join(project, 'flow.canvas'), 'utf8')) as Drawing
    assert(last.nodes.every((x) => Number.isInteger(x.x)))
    console.log('Canvas: passed')
  } catch (error) {
    await shot('canvas-failed').catch(() => undefined)
    throw error
  } finally {
    await app.close().catch(() => undefined)
    fs.rmSync(root, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
