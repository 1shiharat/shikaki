const writing = require('./writing.ts') as import('./writing').Writing
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs: typeof import('node:fs') = require('node:fs')
const path: typeof import('node:path') = require('node:path')
const { open } = require('./shapedPage.ts') as typeof import('./shapedPage.ts')

const html = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Orbit</title>
    <link rel="stylesheet" href="css/site.css" />
    <style>#wide { font-size: 34px } @media (max-width: 600px) { #wide { font-size: 20px } }</style>
  </head>
  <body>
    <main>
      <h1 class="title">Title</h1>
      <h2 id="wide">Wide</h2>
      <p class="lead">Words</p>
      <div class="cards"><article>One</article><article>Two</article></div>
      <img src="pictures/a.png" alt="A" width="120" height="60">
    </main>
  </body>
</html>
`
/** What one step back takes back, whose keys are whose, and what is left once a page has gone elsewhere. */
async function main() {
  const {
    app,
    w,
    id,
    until,
    inside,
    hand,
    becomes: turns,
    part,
    at,
    press,
    bar,
    over,
    picked,
    number,
    draft,
    step,
    browse,
    paper,
    file,
    close
  } = await open(html)
  for (let i = 0; i < 130; i++)
    fs.copyFileSync(
      path.join(path.dirname(file), 'pictures/a.png'),
      path.join(path.dirname(file), `css/many-${i}.png`)
    )
  fs.copyFileSync(
    path.join(path.dirname(file), 'pictures/b.png'),
    path.join(path.dirname(file), 'pictures/zebra #1.png')
  )
  const main = process.platform === 'darwin' ? 'Meta' : 'Control'
  /** The panel hears of it a moment after the page has changed, sooner than any hand goes on. */
  const heard = () => new Promise((ok) => setTimeout(ok, 200))
  const becomes = async (...x: Parameters<typeof turns>) => {
    await turns(...x)
    await heard()
  }
  const field = async (name: string) => (await at('look-' + name)).locator('input').first()
  const shows = async (name: string, value: string) =>
    until(
      async () => (await field(name)).inputValue(),
      (x) => x === value,
      'the field ' + name
    )
  const nothingBack = async () =>
    until(
      async () => (await part('bar')).locator('[data-id=lookUndo]').isDisabled(),
      Boolean,
      'nothing to take back'
    )
  const undo = async () => {
    await bar('lookUndo')
    await heard()
  }
  /** How many windows of the panel there are, seen or not. */
  const windows = () =>
    app.evaluate(
      ({ BrowserWindow }) =>
        (
          BrowserWindow.getAllWindows()[0].contentView.children as import('electron').WebContentsView[]
        ).filter((x) => /panel\.html$|^about:/.test(x.webContents.getURL())).length
    )
  /** The page does this by itself, so that nobody can be asked first. */
  const gone = async () => {
    await inside('void setTimeout(() => location.reload(), 50)')
    await until(
      async () => (await part('panel')).locator('[data-id=lookTab-design]').isDisabled(),
      Boolean,
      'the page to go'
    )
  }
  try {
    await browse()
    await id('pageLooks').click()

    step('what is only typed is taken back in its field, and nothing else with it')
    await hand({ on: '.lead' })
    await picked('p.lead')
    await number('opacity', '50')
    await becomes('.lead', 'opacity', '0.5')
    const size = await field('font-size')
    await size.click()
    for (const typed of ['24', '24zz']) {
      await size.fill('')
      await size.pressSequentially(typed)
      await becomes('.lead', 'font-size', '24px')
      await size.press(main + '+z')
      await becomes('.lead', 'font-size', '16px')
      await shows('font-size', '16')
      await becomes('.lead', 'opacity', '0.5')
    }
    const ink = await at('lookHex-color')
    const was = await ink.inputValue()
    await ink.fill('12zz')
    await ink.press(main + '+z')
    assert.equal(await ink.inputValue(), was)
    await becomes('.lead', 'opacity', '0.5')
    // With nothing typed it is the step before.
    await ink.press(main + '+z')
    await becomes('.lead', 'opacity', '1')
    await nothingBack()

    step('two presses are one step')
    await hand({ on: '.cards', spot: [0.5, 0.5, 0, 0] })
    await picked('div.cards')
    const spot = (await at('look-places')).locator('[data-at="2-1"]')
    await spot.dblclick()
    await becomes('.cards', 'justify-content', 'space-between')
    await undo()
    await becomes('.cards', 'justify-content', 'normal')
    await nothingBack()
    await spot.click()
    await becomes('.cards', 'justify-content', 'flex-end')
    // Pressed again it is where it is already, which is no step.
    await spot.click()
    await heard()
    await undo()
    await becomes('.cards', 'justify-content', 'normal')
    await nothingBack()

    step('keys that a keyboard is still putting together are for nobody else')
    const composing = (where: string, key: string) =>
      `document.querySelector(${JSON.stringify(where)}).dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, isComposing: true, bubbles: true, cancelable: true }))`
    const panel = await part('panel')
    await (await at('lookNote')).fill('words')
    await panel.evaluate(composing('[data-id=lookNote]', 'Escape'))
    assert.equal(await panel.evaluate(() => document.activeElement?.getAttribute('data-id')), 'lookNote')
    await (await at('lookNote')).fill('')
    await panel.evaluate(composing('[data-id=look-gap] input', 'Escape'))
    await heard()
    assert.equal(await panel.locator('[data-id=lookPicked]').count(), 1, 'it is still picked')
    await press('lookFillAdd')
    await press('lookSwatch-ground').catch(() => undefined)
    const colors = await part('pop')
    await colors.evaluate(composing('[data-id=lookHex]', 'Escape'))
    await heard()
    assert.equal(colors.isClosed(), false)
    // It goes before the key has come up again.
    await colors
      .locator('[data-id=lookHex]')
      .press('Escape')
      .catch((error) => assert.ok(colors.isClosed(), String(error)))
    await until(async () => colors.isClosed(), Boolean, 'its window to close')
    await undo()

    step('a picture is found however many there are')
    await hand({ on: 'img' })
    await picked('img')
    await press('lookPictures')
    await until(
      () => panel.locator('.shots button').count(),
      (x) => x === 24,
      'some of them'
    )
    await panel.locator('.shots input').fill('zebra')
    await panel.locator('.shots button[title="pictures/zebra #1.png"]:enabled').click()
    await until(
      () => inside<string>('document.querySelector("img").src'),
      (x) => x.startsWith('data:'),
      'the picture'
    )
    await undo()

    step('a page that goes while it is compared leaves what was changed to be handed on')
    await hand({ on: '.lead' })
    await picked('p.lead')
    await number('font-size', '21')
    await becomes('.lead', 'font-size', '21px')
    await bar('lookBefore')
    await becomes('.lead', 'font-size', '16px')
    await gone()
    const lines = panel.locator('[data-line]')
    assert.equal(await lines.count(), 1)
    assert.equal(await lines.locator('button').count(), 0, 'nothing is left there to take it back in')
    assert.equal(await panel.locator('[data-id=lookClear]').isDisabled(), true)
    assert.match((await panel.locator('[data-id=lookSaid]').textContent())!, /移動しました/)
    await press('lookReview')
    await press('lookAttach')
    await until(draft, (x) => x.includes('16px → 21px'), 'the request')
    await until(windows, (x) => x === 0, 'the panel gone')

    step('once it is handed on, a page that goes takes the panel along')
    await writing(w).fill('')
    await id('pageLooks').click()
    await hand({ on: '.lead' })
    await picked('p.lead')
    await number('font-size', '22')
    await becomes('.lead', 'font-size', '22px')
    await press('lookReview')
    await press('lookAttach')
    await until(draft, (x) => x.includes('16px → 22px'), 'the request')
    await inside('void setTimeout(() => location.reload(), 50)')
    await until(windows, (x) => x === 0, 'no panel left behind')
    await until(over, (x) => !x, 'the end')

    step('a page that is closed with its last tab takes its changes along')
    for (const more of [0, 1]) {
      if (more) {
        await id('addTab').click()
        await w.locator('.menu [data-id=add-search]').click()
      }
      await w.locator('.tabStrip [data-tab=browser]').click()
      await id('pageLooks').click()
      await hand({ on: '.lead' })
      await picked('p.lead')
      await number('opacity', '50')
      await becomes('.lead', 'opacity', '0.5')
      await w.locator('.tabStrip [data-tab=browser]').click({ button: 'middle' })
      await w.locator('dialog.verify [data-id=acceptDecision]').click()
      await until(windows, (x) => x === 0, 'the panel gone, next to others: ' + more)
      await id('preview').click()
      await turns('.lead', 'opacity', '1')
      await until(windows, (x) => x === 0, 'nothing is changed there')
    }

    step('another width is another beginning')
    // The same button puts the side away.
    await id('preview').click()
    await paper()
    const width = async (to: string) => {
      await id('paperWide').click()
      await w.locator(`.menu [data-id=wide-${to}]`).click()
    }
    await width('390')
    await becomes('#wide', 'font-size', '20px')
    await hand({ on: '#wide' })
    await picked('#wide')
    await shows('font-size', '20')
    await width('1280')
    await becomes('#wide', 'font-size', '34px')
    await shows('font-size', '34')
    await number('font-size', '20')
    await becomes('#wide', 'font-size', '20px')
    await number('font-size', '40')
    await becomes('#wide', 'font-size', '40px')
    await press('lookTab-changes')
    const line = (await part('panel')).locator('[data-line=font-size] dd')
    assert.match((await line.textContent())!, /34.*→.*40/)
    console.log('steps ok')
  } finally {
    await close()
  }
}
void main().catch((error) => {
  console.error(error)
  process.exit(1)
})
