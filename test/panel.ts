const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { open } = require('./shapedPage.ts') as typeof import('./shapedPage.ts')

/** The panel over a page: every part of it, by hand and by keyboard, and out of reach of the page. */
async function main() {
  const {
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
    draft,
    step,
    browse,
    close
  } = await open()
  const field = async (name: string) => (await at('look-' + name)).locator('input').first()
  const shows = async (name: string, value: string) =>
    until(
      async () => (await field(name)).inputValue(),
      (x) => x === value,
      'the field ' + name
    )
  /** Pulls at something with the button held, as far as it is told. */
  const pull = async (
    page: import('playwright').Page,
    what: import('playwright').Locator,
    dx: number,
    dy = 0
  ) => {
    await what.scrollIntoViewIfNeeded()
    const box = (await what.boundingBox())!
    const x = Math.round(box.x + box.width / 2)
    const y = Math.round(box.y + box.height / 2)
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (const part of [0.25, 0.5, 0.75, 1])
      await page.mouse.move(Math.round(x + dx * part), Math.round(y + dy * part))
    await page.mouse.up()
  }
  const select = async (name: string, value: string) => (await at('look-' + name)).selectOption(value)
  const undo = () => bar('lookUndo')
  try {
    step('nothing in the page hears what is typed over it')
    await browse()
    await inside(`(() => {
      window.heard = []
      for (const x of ['keydown', 'keyup', 'beforeinput', 'input', 'focusin', 'message', 'paste'])
        window.addEventListener(x, (e) => window.heard.push(x), true)
    })()`)
    await id('pageLooks').click()
    const panel = await part('panel')
    await hand({ on: '.go' })
    await picked('button.go')
    await (await at('lookNote')).pressSequentially('a secret of mine')
    await (await field('font-size')).fill('17')
    await becomes('.go', 'font-size', '17px')
    assert.deepEqual(await inside('window.heard'), [])
    assert.equal(
      await inside(
        `/secret|lookNote/.test(document.documentElement.outerHTML) || 'looking' in window || 'shikaki' in window || frames.length > 0`
      ),
      false
    )
    assert.equal(
      await app.evaluate(({ BrowserWindow }) => {
        type Host = import('electron').WebContentsView
        const views = BrowserWindow.getAllWindows()[0].contentView.children as Host[]
        const [page, ...others] = views.map((x) => x.webContents)
        return others.every((x) => x.getProcessId() !== page.getProcessId())
      }),
      true,
      'not even the same process'
    )
    await (await field('font-size')).press('Escape')
    await becomes('.go', 'font-size', '15px')
    await (await at('lookNote')).fill('')

    step('numbers are pulled, stepped and worked out')
    const grip = (await at('look-font-size')).locator('.grip')
    await pull(panel, grip, 12)
    await becomes('.go', 'font-size', '27px')
    // All of it was one change.
    await undo()
    await becomes('.go', 'font-size', '15px')
    await panel.keyboard.down('Shift')
    await pull(panel, grip, 4)
    await panel.keyboard.up('Shift')
    await becomes('.go', 'font-size', '55px')
    await undo()
    await panel.keyboard.down('Alt')
    await pull(panel, grip, 8)
    await panel.keyboard.up('Alt')
    await becomes('.go', 'font-size', '15.8px')
    await undo()
    await becomes('.go', 'font-size', '15px')
    const size = await field('font-size')
    await size.fill('(8 + 2) * 2')
    await size.press('Enter')
    await becomes('.go', 'font-size', '20px')
    await size.fill('+5')
    await size.press('Enter')
    await becomes('.go', 'font-size', '25px')
    // A step right after it goes on from there, whatever the page has answered so far.
    await size.press('ArrowUp')
    await size.press('Shift+ArrowUp')
    await becomes('.go', 'font-size', '36px')
    await size.press('Alt+ArrowDown')
    await becomes('.go', 'font-size', '35.9px')
    await size.press('Escape')
    await becomes('.go', 'font-size', '25px')
    await size.fill('2rem')
    await size.press('Enter')
    await becomes('.go', 'font-size', '32px')
    await size.fill('nonsense')
    await size.press('Enter')
    await shows('font-size', '32')
    await press('lookTypeBack')
    await becomes('.go', 'font-size', '15px')

    // Going on at once after Enter does not bring the hand back to the field it came from.
    const back = await panel.evaluate(async () => {
      const [one, two] = ['font-size', 'line-height'].map((x) =>
        document.querySelector<HTMLInputElement>(`[data-id="look-${x}"] input`)!
      )
      one.focus()
      one.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      two.focus()
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
      return document.activeElement === two
    })
    assert.equal(back, true)

    // A number that comes from the page while its field is entered is selected like the one before it.
    const broad = await field('width')
    const old = await broad.inputValue()
    await broad.focus()
    await inside(`document.querySelector('.go').append(' and go on')`)
    await until(
      async () =>
        broad.evaluate((x: HTMLInputElement) => ({
          value: x.value,
          all: x.selectionStart === 0 && x.selectionEnd === x.value.length
        })),
      (x) => x.value !== old && x.all,
      'a selected number'
    )
    await inside(`document.querySelector('.go').lastChild.remove()`)
    await shows('width', old)

    step('every part changes the page')
    await number('x', '12')
    await becomes('.go', 'translate', '12px')
    await press('lookAlign-right')
    await until(
      () =>
        inside<number>(`(() => { const e = document.querySelector('.go'), m = e.parentElement
          return Math.round(m.getBoundingClientRect().right - parseFloat(getComputedStyle(m).paddingRight) - e.getBoundingClientRect().right) })()`),
      (x) => Math.abs(x) <= 1,
      'the right edge'
    )
    await number('width', '220')
    await becomes('.go', 'width', '220px')
    await press('lookSizing-width')
    await press('lookSizing-width-fill')
    await until(
      () => css1('.go', 'width'),
      (x) => parseFloat(x) > 300,
      'the whole width'
    )
    await press('lookSizing-width')
    await press('lookSizing-width-hug')
    await until(
      () => css1('.go', 'width'),
      (x) => parseFloat(x) < 200,
      'as wide as its words'
    )
    await press('lookSizing-width')
    await press('lookLimit-max-width')
    await number('max-width', '90')
    await becomes('.go', 'max-width', '90px')
    await select('overflow', 'hidden')
    await becomes('.go', 'overflow-x', 'hidden')
    await number('rotate', '5')
    await becomes('.go', 'rotate', '5deg')
    await number('opacity', '50')
    await becomes('.go', 'opacity', '0.5')
    await press('lookCorners')
    await number('border-top-right-radius', '3')
    await becomes('.go', 'border-top-right-radius', '3px')
    assert.equal(await css1('.go', 'border-top-left-radius'), '8px')
    await select('blend', 'multiply')
    await becomes('.go', 'mix-blend-mode', 'multiply')
    await number('scale', '150%')
    await becomes('.go', 'scale', '1.5')
    await shows('scale', '1.5x')
    await (await at('look-origin')).locator('[data-at="0-0"]').click()
    await becomes('.go', 'transform-origin', '0px 0px')
    await press('lookFlow')
    await becomes('.go', 'display', /flex/)
    await press('lookDown')
    await becomes('.go', 'flex-direction', 'column')
    await (await at('look-places')).locator('[data-at="1-2"]').click()
    await becomes('.go', 'justify-content', /end/)
    await number('padding-x', '33')
    await becomes('.go', 'padding-right', '33px')
    await press('lookMargins')
    await number('margin-top', '9')
    await becomes('.go', 'margin-top', '9px')
    await select('font-weight', '300')
    await becomes('.go', 'font-weight', '300')
    await press('lookItalic')
    await becomes('.go', 'font-style', 'italic')
    await press('lookText-right')
    await becomes('.go', 'text-align', 'right')
    await press('look-font-family')
    await panel.locator('.fonts input').fill('Georgia')
    await panel.locator('.fonts input').press('Enter')
    await becomes('.go', 'font-family', /^"?Georgia/)
    await press('lookHide-ground')
    await becomes('.go', 'background-color', 'rgba(0, 0, 0, 0)')
    await press('lookHide-ground')
    await becomes('.go', 'background-color', 'rgb(122, 59, 29)')
    await press('lookStrokeAdd')
    await number('border-width', '3')
    await select('border-style', 'dashed')
    await becomes('.go', 'border-left-width', '3px')
    await press('lookEdge-left')
    await becomes('.go', 'border-left-width', '0px')
    assert.equal(await css1('.go', 'border-top-style'), 'dashed')
    await press('lookEffectAdd')
    await number('shadow-y-0', '11')
    await becomes('.go', 'box-shadow', / 11px /)
    await shot('panel-parts')
    const total = await until(
      async () => Number(await (await at('lookTab-changes')).locator('i').textContent()),
      (x) => x === 1,
      'one element'
    )
    assert.equal(total, 1)
    await press('lookReset')
    await becomes('.go', 'box-shadow', 'none')
    await becomes('.go', 'scale', 'none')
    assert.equal(await inside('document.querySelector(".go").getAttribute("style")'), null)

    step('the page is pulled by its handles')
    type Box = { left: number; top: number; right: number; bottom: number }
    const box = (selector: string) =>
      inside<Box>(
        `(() => { const { left, top, right, bottom } = document.querySelector('${selector}').getBoundingClientRect()
          return { left, top, right, bottom } })()`
      )
    const near = (a: number, b: number) => Math.abs(a - b) <= 1
    await hand({ on: 'img' })
    await picked('img')
    const whole = await box('img')
    await hand({ on: 'img', spot: [1, 0.5, 0, 0], drag: [30, 12] })
    await becomes('img', 'width', '150px')
    assert.equal(await css1('img', 'height'), '60px', 'the side changes the width alone')
    await undo()
    await becomes('img', 'width', '120px')
    await hand({ on: 'img', spot: [0.5, 1, 0, 0], drag: [9, 20] })
    await becomes('img', 'height', '80px')
    assert.equal(await css1('img', 'width'), '120px')
    await undo()
    await becomes('img', 'height', '60px')
    await hand({ on: 'img', spot: [0, 0, 0, 0], drag: [-20, -10] })
    await becomes('img', 'width', '140px')
    await becomes('img', 'height', '70px')
    const grown = await box('img')
    for (const x of ['right', 'bottom'] as const) assert.ok(near(grown[x], whole[x]), x + ' stays')
    assert.ok(near(grown.left, whole.left - 20) && near(grown.top, whole.top - 10), 'it follows the hand')
    await undo()
    await becomes('img', 'width', '120px')
    assert.deepEqual(await box('img'), whole, 'one step back takes all of it back')
    await hand({ on: 'img', spot: [1, 1, 0, 0], shift: true, drag: [40, 0] })
    await becomes('img', 'width', '160px')
    await becomes('img', 'height', '80px')
    await undo()
    await becomes('img', 'width', '120px')
    // The round handles stand there while the hand is over it.
    await hand({ on: 'img', spot: [0, 0, 14, 14], drag: [10, 10] })
    await becomes('img', 'border-top-left-radius', '10px')
    await becomes('img', 'border-bottom-right-radius', '10px')
    await undo()
    await becomes('img', 'border-top-left-radius', '0px')
    await hand({ on: 'img', spot: [1, 1, -14, -14], alt: true, drag: [-12, -12] })
    await becomes('img', 'border-bottom-right-radius', '12px')
    assert.equal(await css1('img', 'border-top-left-radius'), '0px')
    await undo()
    await becomes('img', 'border-bottom-right-radius', '0px')
    // Almost in line with what stands beside it is in line, unless Alt says otherwise.
    await hand({ on: '.go' })
    await picked('button.go')
    await hand({ on: '.go', drag: [3, 60] })
    await becomes('.go', 'translate', /^0px [\d.]+px$/)
    await undo()
    await becomes('.go', 'translate', 'none')
    await hand({ on: '.go', alt: true, drag: [3, 60] })
    await becomes('.go', 'translate', '3px 60px')
    await undo()
    await becomes('.go', 'translate', 'none')

    step('a color by hand')
    await press('lookSwatch-ground')
    const colors = await part('pop')
    const id2 = (value: string) => colors.locator(`[data-id="${value}"]`)
    await pull(colors, id2('lookArea'), 60, -40)
    await until(
      () => css1('.go', 'background-color'),
      (x) => x !== 'rgb(122, 59, 29)',
      'another shade'
    )
    await id2('lookHue').focus()
    await id2('lookHue').press('Shift+ArrowRight')
    await id2('lookForm').selectOption('RGB')
    await shot('panel-color')
    // Leaving with Escape leaves the color as it was before.
    await colors.keyboard.press('Escape').catch(() => undefined)
    await until(async () => colors.isClosed(), Boolean, 'its window to close')
    await becomes('.go', 'background-color', 'rgb(122, 59, 29)')
    await press('lookSwatch-ground')
    // The one for gradients takes the place of the one for a single color.
    const plain = await part('pop')
    await plain
      .locator('[data-id=lookKind]')
      .selectOption('linear')
      .catch((error) => assert.ok(plain.isClosed(), String(error)))
    await until(async () => plain.isClosed(), Boolean, 'the other window')
    await becomes('.go', 'background-image', /^linear-gradient/)
    const stops = (await part('pop')).locator('[data-id=lookStops]')
    await stops.click({ position: { x: 90, y: 10 } })
    await until(
      () => stops.locator('button').count(),
      (x) => x === 3,
      'another color in between'
    )
    await shot('panel-gradient')
    await (await part('pop')).locator('[data-id=lookPopClose]').click()

    step('several at once')
    await hand({ on: 'article:nth-of-type(1)' })
    await picked('article')
    await number('padding-x', '40')
    await becomes('article:nth-of-type(1)', 'padding-left', '40px')
    await hand({ on: 'article:nth-of-type(2)', shift: true })
    await picked('2')
    assert.equal(await (await field('padding-x')).inputValue(), '')
    assert.equal(await (await field('padding-x')).getAttribute('placeholder'), '混在')
    // Each goes on from where it is.
    await pull(panel, (await at('look-padding-x')).locator('.grip'), 5)
    await becomes('article:nth-of-type(1)', 'padding-left', '45px')
    await becomes('article:nth-of-type(2)', 'padding-left', '23px')
    await number('padding-x', '28')
    await becomes('article:nth-of-type(1)', 'padding-left', '28px')
    await becomes('article:nth-of-type(2)', 'padding-left', '28px')
    await undo()
    await becomes('article:nth-of-type(2)', 'padding-left', '23px')
    await bar('lookRedo')
    await becomes('article:nth-of-type(2)', 'padding-left', '28px')

    step('by keyboard')
    const fold = await at('lookFold-size')
    await fold.focus()
    await fold.press('Enter')
    assert.equal(await fold.getAttribute('aria-expanded'), 'false')
    await fold.press('Enter')
    await (await at('look-places')).count()
    await (await field('width')).focus()
    await panel.keyboard.press('Tab')
    assert.equal(
      await panel.evaluate(() => document.activeElement?.getAttribute('data-id')),
      'lookSizing-width'
    )
    await panel.keyboard.press('Enter')
    await panel.keyboard.press('Escape')
    assert.equal(
      await panel.evaluate(() => document.activeElement?.getAttribute('data-id')),
      'lookSizing-width'
    )
    const nameless = await panel.evaluate(() =>
      [...document.querySelectorAll('button,input,select,textarea,[role=slider]')]
        .filter((x) => !x.getAttribute('aria-label') && !x.textContent?.trim())
        .map((x) => x.outerHTML.slice(0, 120))
    )
    assert.deepEqual(nameless, [])

    step('the panel goes where it is put')
    const where = () =>
      app.evaluate(({ BrowserWindow }) => {
        type Host = import('electron').WebContentsView
        const views = BrowserWindow.getAllWindows()[0].contentView.children as Host[]
        const one = views.find((x) => x.webContents.getURL().endsWith('/panel.html'))!
        const { x, width } = views[0].getBounds()
        return { from: one.getBounds().x - x, wide: one.getBounds().width, room: width }
      })
    const before = await where()
    assert.ok(before.from > 20)
    await press('lookSide')
    await until(where, (x) => x.from <= 0, 'the left side')
    await press('lookSide')
    await until(where, (x) => x.from === before.from, 'the right side')
    // The places said here count from the panel, which goes along. So this is one movement only.
    const head = (await (await at('lookHead')).boundingBox())!
    await panel.mouse.move(head.x + 120, head.y + 10)
    await panel.mouse.down()
    await panel.mouse.move(head.x + 60, head.y + 10)
    await panel.mouse.up()
    await until(where, (x) => x.from === before.from - 60, 'where it was carried')
    const { wide } = await where()
    const edge = (await (await at('lookEdge')).boundingBox())!
    await panel.mouse.move(edge.x + edge.width / 2, 200)
    await panel.mouse.down()
    await panel.mouse.move(edge.x + edge.width / 2 - 40, 200)
    await panel.mouse.up()
    await until(where, (x) => x.wide === wide + 40, 'a wider panel')
    await (await at('lookEdge')).dblclick()
    await until(where, (x) => x.wide === wide, 'its usual width')
    await press('lookSmall')
    await until(over, (x) => !x, 'only the bar')
    await bar('lookPanel')
    await until(over, Boolean, 'the panel')

    step('what was changed, one by one, and into the conversation')
    await press('lookTab-changes')
    const lines = panel.locator('[data-line]')
    const many = await lines.count()
    assert.ok(many >= 3, String(many))
    await panel.locator('li').first().locator('[data-line]').first().hover()
    await panel.locator('li').first().locator('[data-line] button').first().click()
    await until(
      () => lines.count(),
      (x) => x === many - 1,
      'one less'
    )
    await shot('panel-changes')
    await press('lookReview')
    await panel.locator('.review pre', { hasText: 'padding' }).waitFor()
    assert.equal(await draft(), '', 'nothing is handed on before it is asked for')
    await press('lookAttach')
    await until(draft, (x) => x.includes('article'), 'the request')
    assert.equal(await w.locator('.entry.user').count(), 0, 'nothing was sent')

    step('leaving')
    await press('lookTab-design')
    await hand({ on: '.lead' })
    await picked('p.lead')
    await number('font-size', '21')
    await becomes('.lead', 'font-size', '21px')
    await hand({ key: 'Escape' })
    await until(
      () => panel.locator('[data-id=lookPicked]').count(),
      (x) => x === 0,
      'nothing picked'
    )
    await hand({ key: 'Escape' })
    await panel.locator('[role=alertdialog]').waitFor()
    await press('lookStay')
    await becomes('.lead', 'font-size', '21px')
    await press('lookLeave')
    await press('lookDiscard')
    await until(over, (x) => !x, 'the end')
    await becomes('.lead', 'font-size', '16px')
    assert.equal(await inside('document.querySelectorAll("[style]").length'), 0)
    console.log('panel ok')
  } finally {
    await close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
