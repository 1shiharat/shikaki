const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { open } = require('./shapedPage.ts') as typeof import('./shapedPage.ts')

/** Colors, gradients, lines and shadows: each stays the one it was while the others next to it are changed. */
async function main() {
  const {
    app,
    until,
    inside,
    hand,
    css1,
    becomes: turns,
    part,
    at,
    press,
    bar,
    picked,
    number,
    step,
    browse,
    id,
    close
  } = await open()
  const field = async (name: string) => (await at('look-' + name)).locator('input').first()
  const there = async (name: string) => (await part('panel')).locator(`[data-id="${name}"]`).count()
  const pop = async (name: string) => (await part('pop')).locator(`[data-id="${name}"]`)
  const shut = async () => {
    const one = await part('pop')
    await one.locator('[data-id=lookPopClose]').click()
    await until(async () => one.isClosed(), Boolean, 'its window to close')
  }
  const undo = () => bar('lookUndo')
  /** The panel hears of it a moment after the page has changed, sooner than any hand goes on. */
  const heard = () => new Promise((ok) => setTimeout(ok, 200))
  const shadow = async (right: (value: string) => boolean, what: string) => {
    await until(() => css1('.lead', 'box-shadow'), right, what)
    await heard()
  }
  const becomes = async (...x: Parameters<typeof turns>) => {
    await turns(...x)
    await heard()
  }
  /** The points of the gradient: where each of them stands, by the color it has. */
  const points = async () => {
    const image = await css1('.go', 'background-image')
    return Object.fromEntries(
      [...image.matchAll(/(rgba?\([^)]*\)) ([\d.]+)%/g)].map(([, color, where]) => [color, Number(where)])
    )
  }
  const stand = async (right: (value: { [color: string]: number }) => boolean, what: string) => {
    await until(points, right, what)
    await heard()
  }
  try {
    await browse()
    await id('pageLooks').click()

    step('a hidden shadow stays while the one next to it gets another color')
    await hand({ on: '.lead' })
    await picked('p.lead')
    await press('lookEffectAdd')
    await shadow((x) => x !== 'none', 'a shadow')
    await number('shadow-x-0', '9')
    await press('lookEffectAdd')
    await shadow((x) => x.split('px').length > 8, 'two shadows')
    await press('lookEffectHide-drop-0')
    await shadow((x) => !x.includes('9px'), 'one of them hidden')
    await number('shadow-1-alpha', '80')
    await shadow((x) => x.includes('0.8'), 'more of it')
    assert.equal(await there('look-effect-drop-1'), 1, 'both are still listed')
    await (await at('lookHex-shadow-1')).fill('#ff0000')
    await (await at('lookHex-shadow-1')).press('Enter')
    await shadow((x) => x.includes('rgba(255, 0, 0, 0.8)'), 'red')
    assert.equal(await there('look-effect-drop-1'), 1)
    // Another kind for the one that is seen, and then away with it.
    await (await at('look-effect-drop-1')).selectOption('inner')
    await shadow((x) => x.includes('inset'), 'inside')
    assert.equal(await there('look-effect-drop-0'), 1)
    await press('lookEffectHide-drop-0')
    await shadow((x) => x.includes('9px') && x.includes('inset'), 'both again')

    step('the window for a color goes on from what is there now')
    await press('lookSwatch-shadow-0')
    await (await pop('lookHue')).focus()
    await (await pop('lookHue')).press('ArrowRight')
    await number('shadow-y-0', '22')
    await shadow((x) => x.includes('9px 22px'), 'further down')
    await (await pop('lookAlpha')).focus()
    await (await pop('lookAlpha')).press('ArrowRight')
    await shadow((x) => x.includes('0.26'), 'a little more of it')
    assert.match(await css1('.lead', 'box-shadow'), /9px 22px/)
    // It belongs to this one, also once the one before it is gone.
    await shut()
    await press('lookSwatch-shadow-1')
    await press('lookEffectDrop-drop-0')
    await shadow((x) => !x.includes('9px'), 'one left')
    await (await pop('lookAlpha')).focus()
    await (await pop('lookAlpha')).press('ArrowLeft')
    await shadow((x) => x.includes('rgba(255, 0, 0, 0.79)'), 'the red one')
    await press('lookEffectDrop-inner-0')
    await shadow((x) => x === 'none', 'none left')
    await until(
      async () => app.windows().filter((x) => x.url() === 'about:blank').length,
      (x) => x === 1,
      'its window gone as well'
    )

    step('a gradient begins with the color that is there now')
    await hand({ on: '.lead' })
    await press('lookFillAdd')
    await becomes('.lead', 'background-color', 'rgb(217, 217, 217)')
    await press('lookSwatch-ground')
    const hex = await pop('lookHex')
    await hex.fill('#ff0000')
    await hex.press('Enter')
    await becomes('.lead', 'background-color', 'rgb(255, 0, 0)')
    await (await pop('lookKind')).selectOption('linear').catch(() => undefined)
    await becomes('.lead', 'background-image', /^linear-gradient\(.*rgb\(255, 0, 0\)/)
    await until(
      async () => (await part('pop')).locator('[data-id=lookStops] button').count(),
      (x) => x === 2,
      'its points'
    )

    step('the color that is made as thin as nothing keeps its row')
    await shut()
    await undo()
    await becomes('.lead', 'background-image', 'none')
    await becomes('.lead', 'background-color', 'rgb(255, 0, 0)')
    const alpha = await field('ground-alpha')
    await alpha.click()
    await alpha.pressSequentially('0')
    await becomes('.lead', 'background-color', 'rgba(255, 0, 0, 0)')
    await alpha.press('Enter')
    await alpha.pressSequentially('45')
    await becomes('.lead', 'background-color', 'rgba(255, 0, 0, 0.45)')
    await alpha.press('Enter')
    await press('lookDrop-ground')
    await becomes('.lead', 'background-color', 'rgba(0, 0, 0, 0)')
    assert.equal(await there('look-ground'), 0, 'taken away it is gone')
    await press('lookStrokeAdd')
    await becomes('.lead', 'border-top-width', '1px')
    await number('border-width', '0')
    await becomes('.lead', 'border-top-width', '0px')
    await number('border-width', '6')
    await becomes('.lead', 'border-top-width', '6px')
    await becomes('.lead', 'border-left-style', 'solid')
    await press('lookDrop-stroke')
    await becomes('.lead', 'border-top-style', 'none')
    assert.equal(await there('look-stroke'), 0)

    step('a point of a gradient stays in the hand')
    await hand({ on: '.go' })
    await picked('button.go')
    await press('lookFillAdd')
    await press('lookAdd-linear')
    await becomes('.go', 'background-image', /^linear-gradient/)
    const window_ = await part('pop')
    const line = window_.locator('[data-id=lookStops]')
    const box = (await line.boundingBox())!
    const spot = (at: number) => [box.x + (box.width * at) / 100, box.y + box.height / 2] as const
    // One in between is the one that is chosen, and not the last.
    await window_.mouse.click(...spot(40))
    await stand((x) => Object.values(x).includes(40), 'a point in between')
    const inked = async (color: string) => {
      await (await pop('lookHex')).fill(color)
      await (await pop('lookHex')).press('Enter')
    }
    await inked('#0000ff')
    await stand((x) => x['rgba(0, 0, 255, 0.6)'] === 40, 'the new one is blue')
    assert.equal(Object.values(await points()).filter((x) => x === 100).length, 1, 'the last is where it was')
    await window_.mouse.click(...spot(0))
    await inked('#00ff00')
    await stand((x) => x['rgb(0, 255, 0)'] === 0, 'the first is green')
    // Past the blue one and on, without taking it along.
    await window_.mouse.move(...spot(0))
    await window_.mouse.down()
    for (const at of [8, 20, 30, 39, 41, 50, 58, 65]) {
      await window_.mouse.move(...spot(at))
      await new Promise((ok) => setTimeout(ok, 60))
    }
    await window_.mouse.up()
    await stand((x) => x['rgb(0, 255, 0)'] === 65, 'the green one is where the hand let go')
    assert.equal((await points())['rgba(0, 0, 255, 0.6)'], 40, 'the blue one stayed')
    await inked('#ff00ff')
    await stand((x) => x['rgb(255, 0, 255)'] === 65, 'and it is still the one that is chosen')
    await press('lookLayerHide-0')
    await becomes('.go', 'background-image', 'none')
    await shut()
    // What is added next to a hidden one does not take its place.
    await press('lookFillAdd')
    await press('lookAdd-radial')
    await becomes('.go', 'background-image', /^radial-gradient/)
    await inside('1')
    assert.equal(await there('look-layer-1'), 1, 'the hidden one is still listed')

    step('the color of the screen is asked for where the hand is')
    const fake = (how: 'takes' | 'fails' | 'ends') => `(() => {
      window.EyeDropper = class { open() {
        window.asked = navigator.userActivation.isActive
        return ${
          how === 'takes'
            ? "Promise.resolve({ sRGBHex: '#123456' })"
            : `Promise.reject(new DOMException('no', '${how === 'ends' ? 'AbortError' : 'NotAllowedError'}'))`
        } } } })()`
    await shut()
    await press('lookSwatch-color')
    const inks = await part('pop')
    const panel = await part('panel')
    await panel.evaluate(fake('fails'))
    await inks.evaluate(fake('takes'))
    await inks.locator('[data-id=lookDropper]').click()
    await becomes('.go', 'color', 'rgb(18, 52, 86)')
    assert.equal(await inks.evaluate('window.asked'), true, 'the window that was pressed in')
    assert.equal(await panel.evaluate('window.asked'), undefined)
    await inks.evaluate(fake('ends'))
    await inks.locator('[data-id=lookDropper]').click()
    assert.equal(await there('lookSaid'), 0, 'who leaves it knows')
    await inks.evaluate(fake('fails'))
    await inks.locator('[data-id=lookDropper]').click()
    await until(
      async () => (await at('lookSaid')).textContent(),
      (x) => !!x?.includes('色を取れません'),
      'why not'
    )
    console.log('paints ok')
  } finally {
    await close()
  }
}
void main().catch((error) => {
  console.error(error)
  process.exit(1)
})
