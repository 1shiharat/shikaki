const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const { open } = require('./shapedPage.ts') as typeof import('./shapedPage.ts')

/** Changing how something looks: on a page of the browser, and in a file that is shown the way it looks. */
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
    writing,
    draft,
    read,
    step,
    browse,
    close,
    here,
    html,
    file
  } = await open()
  try {
    step('a page of the browser')
    await browse()
    const was = await inside<string>('document.body.outerHTML')
    await id('pageLooks').click()
    await part('panel')
    // Nothing the page would do itself happens now.
    await hand({ on: '.go' })
    await picked('button.go')
    assert.equal(await inside('document.title'), 'Orbit')
    await shot('shaped-page')
    // The rule of the page insists on its own color, and gives way nevertheless.
    await (await at('lookHex-ground')).fill('#1d5c7a')
    await (await at('lookHex-ground')).press('Enter')
    await becomes('.go', 'background-color', 'rgb(29, 92, 122)')
    await number('border-radius', '24')
    await becomes('.go', 'border-top-left-radius', '24px')
    await press('lookSwatch-ground')
    const colors = await part('pop')
    await shot('shaped-colors')
    await colors.locator('.palette .swatch').first().click()
    await becomes('.go', 'background-color', /^rgb\((?!29, 92)/)
    await bar('lookUndo')
    await becomes('.go', 'background-color', 'rgb(29, 92, 122)')
    await bar('lookBefore')
    await becomes('.go', 'background-color', 'rgb(122, 59, 29)')
    await bar('lookBefore')
    await becomes('.go', 'background-color', 'rgb(29, 92, 122)')

    step('texts are written over where they stand')
    await hand({ on: '.lead', times: 2 })
    await writing()
    await inside('getSelection().selectAllChildren(document.querySelector("[contenteditable]"))')
    await hand({ type: 'Every room, every hour.' })
    await hand({ key: 'Escape' })
    await until(
      () => inside<string>('document.querySelector(".lead").textContent'),
      (x) => x === 'Every room, every hour.',
      'the new words'
    )
    assert.equal(await inside('document.querySelector(".lead").childNodes.length'), 1)

    step('the hand moves, pulls and picks several')
    await hand({ on: '.title', drag: [60, 24] })
    await picked('h1.title')
    const moved = await until(
      () => css1('.title', 'translate'),
      (x) => x !== 'none',
      'the move'
    )
    assert.match(moved, /^[\d.]+px [\d.]+px$/)
    await hand({ key: 'Right' })
    await until(
      () => css1('.title', 'translate'),
      (x) => parseFloat(x) === parseFloat(moved) + 1,
      'one step'
    )
    await hand({ key: 'z', with: [process.platform === 'darwin' ? 'meta' : 'control'] })
    await until(
      () => css1('.title', 'translate'),
      (x) => x === moved,
      'the step taken back'
    )
    await hand({ on: 'article:nth-of-type(1)' })
    await picked('article')
    await hand({ on: 'article:nth-of-type(2)', shift: true })
    await picked('2')
    await number('padding-x', '30')
    await number('padding-y', '30')
    await becomes('article:nth-of-type(2)', 'padding-left', '30px')
    assert.equal(await css1('article:nth-of-type(3)', 'padding-left'), '18px')
    await hand({ on: 'article:nth-of-type(3)' })
    await press('lookUp')
    await picked('div.cards')
    await number('gap', '40')
    await becomes('.cards', 'column-gap', '40px')
    await hand({ on: 'img' })
    await picked('img')
    await press('lookPictures')
    await (await part('panel')).locator('.shots button[title="pictures/b.png"]:enabled').click()
    await until(
      () => inside<string>('document.querySelector("img").src'),
      (x) => x.startsWith('data:image/png'),
      'the other picture'
    )
    await hand({ on: 'img' })
    await hand({ on: 'nav a:nth-of-type(2)' })
    await hand({ key: 'Delete' })
    await becomes('nav a:nth-of-type(2)', 'display', 'none')
    await hand({ on: '.go' })
    await hand({ on: '.lead', alt: true })
    await shot('shaped-many')
    await press('lookTab-changes')
    assert.equal(await (await part('panel')).locator('[data-change]').count(), 8)
    await shot('shaped-changes')

    step('it leaves as a request, and the page is what it was')
    await (await at('lookNote')).fill('The mood should stay calm.')
    await press('lookReview')
    await press('lookAttach')
    const asked = await until(draft, (x) => x.includes('calm'), 'the request')
    for (const part of [
      here + ' (',
      '`body > main > button.go`',
      '- background-color: rgb(122, 59, 29) → #1d5c7a',
      '- border-radius: 8px → 24px',
      '“Rooms, people and hours in one place.” → “Every room, every hour.”',
      '- padding: 18px → 30px',
      '- column-gap: 12px → 40px',
      'a.png → pictures/b.png',
      'The mood should stay calm.'
    ])
      assert.ok(asked.includes(part), part + '\n' + asked)
    assert.equal(asked.split('- padding: 18px → 30px').length, 2, 'said once for both')
    // Told already, so nobody is asked.
    await bar('lookEnd')
    await until(over, (x) => !x, 'the end')
    await until(
      () => inside<string>('document.body.outerHTML'),
      (x) => x === was,
      'the page as it was'
    )
    assert.equal(read(), html)
    // Something nobody was told of is only thrown away when the person says so.
    await id('pageLooks').click()
    await hand({ on: '.go' })
    await picked('button.go')
    await number('font-size', '20')
    await becomes('.go', 'font-size', '20px')
    await id('reloadPage').click()
    const ask = w.locator('dialog.verify')
    await ask.waitFor()
    await ask.locator('[data-id=cancelDecision]').click()
    await ask.waitFor({ state: 'detached' })
    await becomes('.go', 'font-size', '20px')
    await id('reloadPage').click()
    await ask.locator('[data-id=acceptDecision]').click()
    await until(over, (x) => !x, 'the end')
    await becomes('.go', 'font-size', '15px')

    step('a file the way it looks')
    await id('treeToggle').click()
    await w
      .locator('.explorer [data-file="index.html"], .explorer button', { hasText: 'index.html' })
      .first()
      .click()
    await id('looks').click()
    await until(
      () => inside<string>('location.protocol'),
      (x) => x === 'shikaki-paper:',
      'the file'
    )
    await becomes('.title', 'font-size', '34px')
    await until(
      () => inside<string>('document.querySelector("#made").textContent'),
      (x) => x === 'Made by a script',
      'its script'
    )
    // Its scripts cannot read what lies beside it.
    await until(
      () => inside<string>('document.documentElement.dataset.env'),
      (x) => x === 'nothing',
      'no secrets'
    )
    await until(over, Boolean, 'the panel')
    // A value that was typed for one element stays with it when the next one is pressed.
    await hand({ on: '.title' })
    await picked('h1.title')
    await (await at('look-font-size')).locator('input').fill('44')
    // Larger words move what stands below them.
    await becomes('.title', 'font-size', '44px')
    await hand({ on: '.go' })
    await picked('button.go')
    await becomes('.title', 'font-size', '44px')
    assert.notEqual(await css1('.go', 'font-size'), '44px')
    await bar('lookUndo')
    await becomes('.title', 'font-size', '34px')
    await hand({ on: '.title' })
    await picked('h1.title')
    // What was typed before is not left standing in the field.
    await until(
      async () => (await at('look-font-size')).locator('input').inputValue(),
      (x) => x === '34',
      'the size of the title'
    )
    await number('font-size', '48')
    await becomes('.title', 'font-size', '48px')
    await shot('shaped-file')
    await id('saveFile').waitFor()
    assert.equal(read(), html, 'nothing is written before it is saved')
    await hand({ on: '.title', times: 2 })
    await writing()
    // Something that ends its movement elsewhere in the window does not end the writing.
    await w.evaluate(() => document.dispatchEvent(new TransitionEvent('transitionend')))
    await inside('new Promise((ok) => setTimeout(ok, 300))')
    await writing()
    await inside('getSelection().selectAllChildren(document.querySelector("[contenteditable]"))')
    await hand({ type: 'Keep every day & minute' })
    await hand({ key: 'Escape' })
    // Made by the script, so it is not in the file.
    await hand({ on: '#made' })
    await until(
      () => inside<string>('document.querySelector("#made").textContent'),
      (x) => x === 'Made by a script',
      'the line'
    )
    // The same key as everywhere, pressed in the page.
    await hand({ key: 's', with: [process.platform === 'darwin' ? 'meta' : 'control'] })
    const wanted = html
      .replace('<h1 class="title">', '<h1 class="title" style="font-size: 48px">')
      .replace('Keep   every\n        hour &amp;', 'Keep   every\n        day &amp;')
    await until(
      async () => read(),
      (x) => x !== html,
      'the saved file'
    )
    const wrote = read()
    assert.equal(wrote.replace(/<h1[^]*<\/h1>/, ''), html.replace(/<h1[^]*<\/h1>/, ''))
    assert.equal(wrote.replace(/ style="[^"]*"/, ''), wanted.replace(/ style="[^"]*"/, ''))
    assert.match(wrote, /style="font-size: 48px"/)
    // Taking back also works after another tab was in front.
    await w.locator('.tabStrip [data-tab=browser]').click()
    await w.locator('.tabStrip [data-tab=file]').click()
    await until(over, Boolean, 'the panel again')
    await bar('lookUndo')
    await until(
      () => inside<string>('document.querySelector(".title").textContent'),
      (x) => /hour/.test(x),
      'the old words'
    )
    await id('saveFile').click()
    await until(
      async () => read(),
      (x) => x.includes('hour'),
      'the old words in the file'
    )

    step('someone else writes the same file')
    await hand({ on: '.lead' })
    await number('font-size', '22')
    await id('saveFile').waitFor()
    fs.writeFileSync(file, read().replace('Start now', 'Begin'))
    await id('stale').click()
    await w.locator('.menu [data-id=takeMine]').waitFor()
    await shot('shaped-both')
    await w.locator('.menu [data-id=takeMine]').click()
    await until(
      async () => read(),
      (x) => /22px/.test(x) && x.includes('Start now'),
      'what was written here'
    )
    fs.writeFileSync(file, read().replace('Start now', 'Begin'))
    // Without changes of its own the view follows.
    await until(
      () => inside<string>('document.querySelector(".go").textContent'),
      (x) => x === 'Begin',
      'what someone else wrote'
    )
    // What opens above the panel is seen: a picture stands where the panel was.
    await until(over, Boolean, 'the panel')
    const stood = await app.evaluate(({ BrowserWindow }) => {
      const views = BrowserWindow.getAllWindows()[0].contentView
        .children as import('electron').WebContentsView[]
      const one = views.find((x) => x.getVisible() && x.webContents.getURL().endsWith('/panel.html'))!
      return one.getBounds()
    })
    await id('paperWide').click()
    await until(
      () =>
        w
          .locator('img.lookStill')
          .evaluateAll((all) =>
            all
              .map((x) => x.getBoundingClientRect())
              .map(({ x, y, width, height }) => ({ x, y, width, height }))
          ),
      (all) =>
        all.length === 2 &&
        all.some((x) =>
          (['x', 'y', 'width', 'height'] as const).every((side) => Math.abs(x[side] - stood[side]) <= 1)
        ),
      'the picture of the panel at ' + JSON.stringify(stood)
    )
    assert.equal(await over(), false)
    await w.locator('.menu [data-id=wide-1280]').click()
    await until(
      () => inside<number>('innerWidth'),
      (x) => x === 1280,
      'the width of a computer'
    )
    await hand({ on: '.go' })
    await picked('button.go')
    await shot('shaped-wide')
    await id('looks').click()
    await w.locator('.editorPane .cm-content').waitFor()
    console.log('shaped ok')
  } finally {
    await close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
