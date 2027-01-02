const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const { open } = require('./shapedPage.ts') as typeof import('./shapedPage.ts')

const svg = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8'><rect width='4' height='8' fill='teal'/></svg>`
const long = 'data:image/png;base64,' + 'QUJD'.repeat(2000)
const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Orbit</title>
    <style>
      body { margin: 20px; font: 16px/1.5 system-ui }
      .box { width: 260px; height: 60px; margin-bottom: 8px }
      #rule { background-image: url("${svg}") }
      #slow { transition: all 2s; color: #223344 }
      #loud { padding: 4px !important }
      @media (max-width: 600px) { #wide { font-size: 20px } }
      #wide { font-size: 34px }
    </style>
  </head>
  <body>
    <div class="box" id="data" style="color : red ; background-image:url(${JSON.stringify(svg).replaceAll('"', '&quot;')})">data</div>
    <div class="box" id="long" style="background-image:url(${long}), linear-gradient(red , blue)">long</div>
    <div class="box" id="rule">rule</div>
    <div class="box" id="bare">bare</div>
    <div class="box" id="corner" style="border-radius:8px !important">corner</div>
    <div class="box" id="edges" style="border:2px solid teal !important">edges</div>
    <div class="box" id="gap" style="display:flex;gap:8px !important"><i>a</i><i>b</i></div>
    <div class="box" id="name" style='font-family:"A;B", serif'>name</div>
    <div class="box" id="slow">slow</div>
    <div class="box" id="loud">loud</div>
    <div class="box" id="line" style="line-height:1.5">line</div>
    <div class="box" id="odd" style="-epub-text-transform:uppercase !important">odd</div>
    <p id="words">One &amp; two &copy; 2024</p>
  </body>
</html>
`
/** A file the way it looks: what is on screen, what is saved, and what the saved file looks like are the same. */
async function main() {
  const {
    w,
    id,
    over,
    until,
    inside,
    hand,
    becomes,
    part,
    at,
    press,
    bar,
    picked,
    number,
    read,
    step,
    paper,
    reread,
    close,
    file
  } = await open(html)
  const main = process.platform === 'darwin' ? ('meta' as const) : ('control' as const)
  const values = (selector: string, names: string[]) =>
    `(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
      return ${JSON.stringify(names)}.map((x) => s.getPropertyValue(x)) })()`
  /** Addresses are as long as where the file is shown. */
  const plain = (list: string[]) => list.map((x) => x.replace(/(?:shikaki-paper|http):\/\/[^/]+\//g, '/'))
  const save = async () => {
    const before = read()
    await hand({ key: 's', with: [main] })
    return until(
      async () => read(),
      (x) => x !== before,
      'the saved file'
    ).catch(async (error) => {
      throw Error('Not saved: ' + (await w.locator('.toast').allTextContents()).join(), { cause: error })
    })
  }
  const same = async (selector: string, names: string[]) => {
    const seen = plain(await inside<string[]>(values(selector, names)))
    assert.deepEqual(plain(await reread<string[]>(values(selector, names))), seen, selector)
    return seen
  }
  const pick = async (name: string) => {
    await hand({ on: '#' + name })
    await picked('#' + name)
  }
  /** Puts a color behind it, and a gradient over everything that is there. */
  const fade = async (name: string) => {
    await pick(name)
    await press('lookFillAdd')
    await becomes('#' + name, 'background-color', 'rgb(217, 217, 217)')
    await press('lookFillAdd')
    await press('lookAdd-linear')
    await becomes('#' + name, 'background-image', /^linear-gradient/)
    await (await part('pop')).locator('[data-id=lookPopClose]').click()
  }
  try {
    step('a picture that is written out in the file stays whole')
    await paper()
    await fade('data')
    const one = await save()
    assert.ok(one.includes(svg), 'the picture itself')
    assert.ok(one.includes('style="color : red ; background-image: linear-gradient('), one)
    assert.match(
      (await same('#data', ['background-image', 'background-size']))[0],
      /^linear-gradient.*svg\+xml/
    )
    for (const name of ['long', 'rule']) {
      await fade(name)
      const now = await save()
      if (name === 'long') assert.ok(now.includes(`url(${long}), linear-gradient(red , blue)`))
      await same('#' + name, [
        'background-image',
        'background-size',
        'background-position',
        'background-repeat'
      ])
    }

    step('a line without any width stays without')
    await pick('bare')
    await press('lookStrokeAdd')
    await becomes('#bare', 'border-top-width', '1px')
    await number('border-width', '0')
    await becomes('#bare', 'border-top-width', '0px')
    await save()
    assert.deepEqual(await same('#bare', ['border-top-width', 'border-top-style']), ['0px', 'solid'])
    // The same number is another length once the size of the text around it is a different one.
    await pick('line')
    await number('font-size', '30')
    await becomes('#line', 'line-height', '45px')
    const line = (await at('look-line-height')).locator('input')
    await until(
      () => line.inputValue(),
      (x) => x === '45',
      'the height of the line'
    )
    await number('line-height', '24')
    await becomes('#line', 'line-height', '24px')
    await save()
    assert.deepEqual(await same('#line', ['font-size', 'line-height']), ['30px', '24px'])

    step('what insists in a short form gives way')
    await pick('corner')
    await press('lookCorners')
    await number('border-top-left-radius', '30')
    await becomes('#corner', 'border-top-left-radius', '30px')
    await save()
    assert.deepEqual(await same('#corner', ['border-top-left-radius', 'border-top-right-radius']), [
      '30px',
      '8px'
    ])
    await pick('edges')
    await number('border-width', '5')
    await becomes('#edges', 'border-left-width', '5px')
    await press('lookEdge-left')
    await becomes('#edges', 'border-left-width', '0px')
    await save()
    await same('#edges', ['border-left-width', 'border-left-style', 'border-top-width', 'border-top-color'])
    await pick('gap')
    await number('gap', '31')
    await becomes('#gap', 'column-gap', '31px')
    await save()
    await same('#gap', ['column-gap', 'row-gap'])
    await pick('loud')
    await number('padding-x', '19')
    await becomes('#loud', 'padding-left', '19px')
    await save()
    await same('#loud', ['padding-left', 'padding-top'])

    step('names, words, and what moves slowly')
    await pick('name')
    await press('lookItalic')
    await becomes('#name', 'font-style', 'italic')
    assert.ok((await save()).includes(`font-family:"A;B", serif; font-style: italic`))
    await same('#name', ['font-family', 'font-style'])
    await pick('slow')
    await (await at('lookHex-color')).fill('#aa3300')
    // Typed, and never confirmed: the key that saves counts for it as well.
    const slow = read()
    await (await at('lookHex-color')).press(main === 'meta' ? 'Meta+s' : 'Control+s')
    await until(
      async () => read(),
      (x) => x !== slow,
      'the color that was being typed'
    )
    assert.deepEqual(await same('#slow', ['color']), ['rgb(170, 51, 0)'])
    await hand({ on: '#words', times: 2 })
    await until(
      () => inside<boolean>('!!document.querySelector("[contenteditable]")'),
      Boolean,
      'a place to write'
    )
    await inside('getSelection().selectAllChildren(document.querySelector("[contenteditable]"))')
    await hand({ type: 'One & three © 2024' })
    assert.ok((await save()).includes('One &amp; three &copy; 2024'))

    step('nothing is saved that would look different')
    await pick('odd')
    await press('lookUpper')
    await becomes('#odd', 'text-transform', 'none')
    const held = read()
    await hand({ key: 's', with: [main] })
    await w.locator('.toast', { hasText: '#odd: text-transform' }).waitFor()
    assert.equal(read(), held)
    await bar('lookUndo')
    await becomes('#odd', 'text-transform', 'uppercase')

    step('the page comes back whichever way a window over it closes')
    await pick('bare')
    await number('opacity', '40')
    await id('saveFile').waitFor()
    const covered = () => w.locator('.paperSurface > img').count()
    fs.writeFileSync(file, read().replace('</body>', '<!-- theirs --></body>'))
    // A message that is still up, and a hint over whatever is under the hand by chance, would look again as well.
    for (const close of await w.locator('.toast .iconButton').all()) await close.click()
    await until(
      () => w.locator('.toast').count(),
      (x) => !x,
      'no messages'
    )
    await w.evaluate(() =>
      window.addEventListener(
        'toggle',
        (e) => (e.target as Element).matches('.tip') && e.stopPropagation(),
        true
      )
    )
    const ways: [string, () => Promise<unknown>][] = [
      ['its button', () => w.locator('dialog.verify [data-id=cancelDecision]').click()],
      ['Escape', () => w.keyboard.press('Escape')],
      ['a click beside it', () => w.mouse.click(4, 400)],
      [
        'what it stands in goes',
        () => w.evaluate(() => document.querySelector('dialog.verify')!.parentElement!.remove())
      ],
      ['the other button', () => w.locator('dialog.verify [data-id=acceptDecision]').click()]
    ]
    for (const [way, close] of ways) {
      await id('stale').click()
      await w.locator('.menu [data-id=takeTheirs]').click()
      await w.locator('dialog.verify').waitFor()
      await until(covered, (x) => x > 0, 'the picture before ' + way)
      // The window says that it opened a moment later, and closing it before then would hide what it does not say.
      await new Promise((ok) => setTimeout(ok, 600))
      assert.ok((await covered()) > 0, 'covered before ' + way)
      if (way.startsWith('what'))
        await w.evaluate(() => {
          const box = document.createElement('div')
          const dialog = document.querySelector<HTMLDialogElement>('dialog.verify')!
          const copy = dialog.cloneNode(true) as HTMLDialogElement
          copy.removeAttribute('open')
          document.body.append(box)
          box.append(copy)
          copy.showModal()
          dialog.close()
        })
      if (way.startsWith('what')) await until(covered, (x) => x > 0, 'still covered')
      await close()
      await until(covered, (x) => x === 0, 'the page after ' + way)
      await until(over, Boolean, 'the panel after ' + way)
      assert.equal(await w.locator('img.lookStill').count(), 0, way)
    }
    await until(
      () => inside<boolean>(`document.documentElement.innerHTML.includes('<!-- theirs -->')`),
      Boolean,
      'what they wrote, in the page'
    )

    step('what somebody else writes is never lost')
    /** How often each of it came out. Together they are every moment the file can be written at. */
    const seen = { both: 0, late: 0 }
    for (let i = 0; i < 14; i++) {
      await pick('bare')
      const theirs = read().replace('</body>', `<p class="theirs">${i}</p></body>`)
      fs.writeFileSync(file, theirs)
      await new Promise((ok) => setTimeout(ok, 1100 + i * 130))
      await hand({ key: 'Delete' })
      const shown = (name: string) => id(name).isVisible()
      const last = `[...document.querySelectorAll('.theirs')].at(-1)?.textContent === '${i}'`
      await until(
        async () => ({ stale: await shown('stale'), theirs: await inside<boolean>(last) }),
        (x) => x.stale || x.theirs,
        'the choice, or what they wrote'
      )
      await hand({ key: 's', with: [main] })
      await new Promise((ok) => setTimeout(ok, 300))
      assert.ok(read().includes(`<p class="theirs">${i}</p>`), 'theirs, after ' + i)
      if (read() !== theirs || !(await shown('stale'))) {
        // It was gone from the hand already, or was made on what they wrote.
        seen.late++
        fs.writeFileSync(file, theirs)
      } else {
        seen.both++
        await id('stale').click()
        await w.locator('.menu [data-id=takeTheirs]').click()
        await w.locator('dialog.verify [data-id=acceptDecision]').click()
      }
      await until(
        () => inside<boolean>(`${last} && !!document.querySelector('#bare')`),
        Boolean,
        'the file as it is'
      )
      await until(over, Boolean, 'the panel')
    }
    console.log(JSON.stringify(seen))
    assert.ok(seen.both > 2, JSON.stringify(seen))
    console.log('paper ok')
  } finally {
    await close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
