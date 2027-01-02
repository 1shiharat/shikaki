const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { open } = require('./shapedPage.ts') as typeof import('./shapedPage.ts')

const html = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Orbit</title>
    <style>
      body { margin: 0; font: 16px/24px system-ui }
      .room { width: 400px }
      .room div { box-sizing: border-box; height: 30px; margin: 6px 0; background: #eee }
      .grid { display: grid; grid-template-columns: 100px 300px; gap: 20px }
      .grid p { margin: 0 }
    </style>
  </head>
  <body>
    <div class="room">
      <div id="a" style="width:200px">a</div>
      <div id="b" style="width:50%">b</div>
      <div id="c" style="width:200px;box-sizing:content-box;padding:0 20px">c</div>
      <div id="d" style="width:200px;padding-left:10px;padding-right:10px">d</div>
      <div id="e" style="width:200px;padding-left:20px;padding-right:20px">e</div>
      <div id="round" style="width:200px;height:200px;border-radius:50%">round</div>
      <div id="tall" style="width:200px;height:60px">tall</div>
    </div>
    <div class="grid"><p>1</p><p id="cell" style="width:150px">2</p></div>
  </body>
</html>
`
/** What is typed, stepped and pulled in the fields, next to how large it is on the page. */
async function main() {
  const { until, inside, hand, becomes, part, at, press, bar, picked, number, step, paper, close } =
    await open(html)
  const field = async (name: string) => (await at('look-' + name)).locator('input').first()
  const shows = async (name: string, value: string) =>
    until(
      async () => (await field(name)).inputValue(),
      (x) => x === value,
      'the field ' + name
    )
  const pick = async (...names: string[]) => {
    await hand({ on: '#' + names[0] })
    await picked('#' + names[0])
    for (const name of names.slice(1)) await hand({ on: '#' + name, shift: true })
    if (names.length > 1) await picked(String(names.length))
  }
  const wide = (name: string, value: number) =>
    until(
      () => inside<number>(`document.querySelector('#${name}').getBoundingClientRect().width`),
      (x) => Math.abs(x - value) < 0.1,
      `the width of ${name}`
    )
  const undo = async () => {
    await bar('lookUndo')
    // The panel hears of it a moment after the page has changed, sooner than any hand would type again.
    await new Promise((ok) => setTimeout(ok, 200))
  }
  const said = async () => (await at('lookSaid')).textContent()
  const unit = async (to: string) => {
    await press('lookSizing-width')
    await press('lookUnit-width-' + to)
  }
  try {
    await paper()

    step('a step goes on from what was just typed')
    await pick('a')
    const size = await field('font-size')
    await shows('font-size', '16')
    await size.click()
    await size.pressSequentially('24')
    await size.press('ArrowUp')
    await becomes('#a', 'font-size', '25px')
    await size.press('Shift+ArrowUp')
    await becomes('#a', 'font-size', '35px')
    await size.press('Enter')
    await undo()
    await becomes('#a', 'font-size', '16px')

    step('a field that is emptied goes back, whether it is left or confirmed')
    for (const end of ['Enter', 'Tab']) {
      await shows('font-size', '16')
      await size.click()
      await size.press('End')
      await size.press('Backspace')
      await becomes('#a', 'font-size', '1px')
      await size.press('Backspace')
      await becomes('#a', 'font-size', '16px')
      await size.press(end)
      await shows('font-size', '16')
      await becomes('#a', 'font-size', '16px')
    }
    assert.equal(
      await (await part('bar')).locator('[data-id=lookUndo]').isDisabled(),
      true,
      'nothing to take back'
    )
    const line = await field('line-height')
    await line.fill('')
    await line.press('Enter')
    await becomes('#a', 'line-height', '24px')
    // Typing goes on after that as if nothing had been.
    await size.fill('')
    await size.pressSequentially('+4')
    await becomes('#a', 'font-size', '20px')
    await size.press('Enter')
    await undo()
    await becomes('#a', 'font-size', '16px')

    step('units are worked out with the size of what is picked')
    await number('width', '100%-40px')
    await wide('a', 360)
    await shows('width', '360')
    await undo()
    await shows('width', '200')
    await number('width', '+10%')
    await wide('a', 220)
    await undo()
    await number('font-size', '+1rem')
    await becomes('#a', 'font-size', '32px')
    await undo()
    await pick('b')
    await shows('width', '50')
    await number('width', '+10')
    await shows('width', '60')
    await wide('b', 240)
    await number('width', '100% - 40px')
    await shows('width', '90')
    await wide('b', 360)
    await undo()
    await undo()
    await wide('b', 200)

    step('what cannot be worked out changes nothing, and says so')
    await pick('tall')
    await number('height', '100%-10px')
    await until(said, (x) => !!x?.includes('計算できない'), 'why nothing happened')
    await shows('height', '60')
    await becomes('#tall', 'height', '60px')
    assert.equal(await (await part('bar')).locator('[data-id=lookUndo]').isDisabled(), true)
    await press('lookSizing-height')
    await press('lookUnit-height-%')
    await shows('height', '60')
    await becomes('#tall', 'height', '60px')

    step('a number for things in different units means pixels for all')
    await pick('a', 'b')
    await shows('width', '')
    await number('width', '300')
    await wide('a', 300)
    await wide('b', 300)
    await undo()
    await wide('b', 200)
    await number('width', '+5')
    await wide('a', 205)
    await wide('b', 205)
    await undo()
    await (await field('width')).press('ArrowUp')
    await wide('a', 201)
    await wide('b', 201)
    await (await field('width')).press('Enter')
    await undo()

    step('another unit does not change how large it is')
    await pick('c')
    await shows('width', '240')
    for (const [to, written, value] of [
      ['%', '50%', '50'],
      // The page answers in pixels for everything but a share.
      ['rem', '12.5rem', '240'],
      ['px', '200px', '240']
    ]) {
      await unit(to)
      await until(
        () => inside<string>("document.querySelector('#c').style.width"),
        (x) => x === written,
        'what is written'
      )
      await shows('width', value)
      await wide('c', 240)
    }
    await pick('cell')
    await unit('%')
    await shows('width', '50')
    await wide('cell', 150)
    await undo()

    step('each goes on from its own number')
    await pick('d', 'e')
    await number('padding-x', '+5')
    await becomes('#d', 'padding-left', '15px')
    await becomes('#e', 'padding-left', '25px')
    await becomes('#e', 'padding-right', '25px')
    await undo()
    await becomes('#e', 'padding-left', '20px')

    step('fine numbers stay fine')
    // One of several that are picked would leave it at that.
    await pick('a')
    await pick('d')
    await number('padding-x', '0.125rem')
    await becomes('#d', 'padding-left', '2px')
    await number('letter-spacing', '0.025em')
    await becomes('#d', 'letter-spacing', '0.4px')
    await undo()
    await undo()

    step('a circle that is pulled at goes on from a circle')
    await pick('round')
    await hand({ on: '#round' })
    await hand({ on: '#round', spot: [0, 0, 40, 40], drag: [-2, -2] })
    await becomes('#round', 'border-top-left-radius', '98px')
    await undo()
    await becomes('#round', 'border-top-left-radius', '50%')
    await number('border-radius', '100%-10px')
    await shows('border-radius', '95')
    console.log('amounts ok')
  } finally {
    await close()
  }
}
void main().catch((error) => {
  console.error(error)
  process.exit(1)
})
