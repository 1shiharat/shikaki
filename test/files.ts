const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { zip } = require('./sampleZip.ts') as { zip: (files: Record<string, string>) => Buffer }
/** Waits for what no locator can say. */
async function until(is: () => unknown) {
  const start = Date.now()
  while (!(await is())) {
    if (Date.now() - start > 12000) throw Error('Timed out waiting for ' + String(is))
    await new Promise((next) => setTimeout(next, 25))
  }
}
const paragraph = (text: string, style = '') =>
  `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const word = (rows: string[][]) =>
  zip({
    'word/document.xml': `<w:document><w:body>${paragraph('Rules for the studio', 'Heading1')}${paragraph('Work is written down on the day it was done, in half hours. What is shorter than that belongs to the task it was done for.')}${paragraph('Who writes', 'Heading2')}${paragraph('Everyone writes for themselves.')}<w:tbl>${rows
      .map((row) => `<w:tr>${row.map((x) => `<w:tc>${paragraph(x)}</w:tc>`).join('')}</w:tr>`)
      .join('')}</w:tbl></w:body></w:document>`
  })
const sheet = (rows: (string | number)[][]) =>
  `<worksheet><sheetData>${rows
    .map(
      (row, i) =>
        `<row r="${i + 1}">${row
          .map((x, j) => {
            const at = String.fromCharCode(65 + j) + (i + 1)
            return typeof x === 'number'
              ? `<c r="${at}"><v>${x}</v></c>`
              : `<c r="${at}" t="inlineStr"><is><t>${x}</t></is></c>`
          })
          .join('')}</row>`
    )
    .join('')}</sheetData></worksheet>`
const book = zip({
  'xl/workbook.xml':
    '<workbook><sheets><sheet name="Hours" sheetId="1" r:id="r1"/><sheet name="People" sheetId="2" r:id="r2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':
    '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml': sheet([
    ['Task', 'Hours', 'Rate'],
    ['Sketch', 3.5, 80],
    ['Review', 1, 95]
  ]),
  'xl/worksheets/sheet2.xml': sheet([['Name'], ['Aoi']])
})
const talk = zip({
  'ppt/slides/slide1.xml':
    '<p:sld><a:p><a:r><a:t>Where we are</a:t></a:r></a:p><a:p><a:r><a:t>Three weeks in, two to go</a:t></a:r></a:p></p:sld>',
  'ppt/slides/slide2.xml': '<p:sld/>',
  'ppt/slides/slide3.xml': '<p:sld><a:p><a:r><a:t>What comes next</a:t></a:r></a:p></p:sld>'
})
const hours = 'Task,Hours,Note\r\nSketch,3.5,"first, rough"\r\nReview,1,\r\nLayout,12,done\r\n'
/** Files of every kind: tables that are changed, documents that are read, and the way out to other programs. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'files-')))
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(path.join(project, 'papers'), { recursive: true })
  const at = (name: string) => path.join(project, name)
  fs.writeFileSync(at('hours.csv'), hours)
  fs.writeFileSync(at('empty.csv'), '')
  fs.writeFileSync(at('broken.csv'), 'a,"b\nc')
  fs.writeFileSync(at('notes.md'), '# Notes\n\nHours are rounded.\nEveryone writes.\n')
  fs.writeFileSync(at('go.command'), 'echo hi\n')
  fs.writeFileSync(at('old.doc'), Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]))
  fs.writeFileSync(
    at('papers/rules.docx'),
    word([
      ['Role', 'Writes', 'Checks'],
      ['Lead', 'weekly', 'all']
    ])
  )
  fs.writeFileSync(at('papers/plan.xlsx'), book)
  fs.writeFileSync(at('papers/talk.pptx'), talk)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  store.run("update threads set provider='local',title='Papers' where id=?", sid)
  require('./fixtureTrust.ts')(store, project)
  store.set('active', sid)
  store.db.close()
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: {
      ...process.env,
      SHIKAKI_CLI_PATH: '',
      SHIKAKI_TEST_AI: '1',
      LANG: 'ja_JP.UTF-8',
      HOME: home,
      SHIKAKI_HOME: home,
      SHIKAKI_DISABLE_LOCAL_MODEL: '1'
    }
  })
  const seen = () =>
    app.evaluate(
      () => (globalThis as unknown as { seen: { opened: string[]; shown: string[]; asked: string } }).seen
    )
  const saveAs = (file: string) =>
    app.evaluate((_, value) => {
      ;(globalThis as unknown as { seen: { save: string } }).seen.save = value
    }, file)
  const page = await app.firstWindow()
  // Nothing outside of the app is opened, and the dialog for a new name answers by itself.
  await app.evaluate(async ({ shell, dialog, BrowserWindow }, target) => {
    const seen = { opened: [] as string[], shown: [] as string[], save: '', asked: '' }
    Object.assign(globalThis, { seen })
    shell.openPath = async (file) => (seen.opened.push(file), file.endsWith('old.doc') ? 'No program' : '')
    shell.showItemInFolder = (file) => void seen.shown.push(file)
    dialog.showSaveDialog = (async (_: unknown, options: Electron.SaveDialogOptions) => {
      seen.asked = options.defaultPath ?? ''
      return { canceled: !seen.save, filePath: seen.save }
    }) as unknown as typeof dialog.showSaveDialog
    const maker = new BrowserWindow({ show: false })
    const pages = ['Orbit', 'Second page', 'Third page']
      .map((x) => `<h1 style="page-break-after:always;font-family:sans-serif">${x}</h1>`)
      .join('')
    await maker.loadURL('data:text/html,' + encodeURIComponent(pages))
    const data = await maker.webContents.printToPDF({})
    maker.destroy()
    process.getBuiltinModule('node:fs').writeFileSync(target, data)
  }, at('papers/orbit.pdf'))
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => {
    throw error
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  const id = (v: string) => page.locator(`[data-id="${v}"]`).first()
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const row = (name: string) => page.locator(`.fileRow[title="${name}"]`)
  const cell = (name: string) => page.locator(`.gridCell[data-cell="${name}"]`)
  const press = async (...keys: string[]) => {
    for (const key of keys) await page.keyboard.press(key)
  }
  const command = process.platform === 'darwin' ? 'Meta+' : 'Control+'
  const text = (name: string) => fs.readFileSync(at(name), 'utf8')
  const menu = async (what: string) => {
    await id('editorMenu').click()
    await page.locator(`.menu [data-id=${what}]`).click()
  }
  try {
    await page.locator('button[data-mode=development]').click()
    if (!(await page.locator('.explorer').count())) await id('files').click()
    await row('hours.csv').click()

    // A table opens as one, with its first row and its letters in sight.
    await cell('A1').waitFor()
    assert.equal(await cell('C2').innerText(), 'first, rough')
    await cell('B2').click()
    assert.equal(await id('gridAt').innerText(), 'B2')
    await press('Shift+ArrowDown', 'Shift+ArrowDown')
    assert.equal(await id('gridAt').innerText(), 'B2:B4')
    assert.match(await id('gridValue').innerText(), /16\.5/)
    await shot('files-table')

    // Writing begins with the first letter, and goes on below or beside it.
    await cell('B3').click()
    await page.keyboard.type('2')
    assert.equal(await id('gridInput').inputValue(), '2')
    await press('Enter')
    assert.equal(await id('gridAt').innerText(), 'B4')
    assert.equal(await cell('B3').innerText(), '2')
    await cell('C3').dblclick()
    await page.keyboard.type('two, "sure"')
    await press('Alt+Enter')
    await page.keyboard.type('and more')
    await shot('files-cell')
    // Saving takes along what is still being written, and leaves every other letter alone.
    await press(command + 's')
    const saved =
      'Task,Hours,Note\r\nSketch,3.5,"first, rough"\r\nReview,2,"two, ""sure""\r\nand more"\r\nLayout,12,done\r\n'
    await until(() => text('hours.csv') === saved)
    await cell('C3').click()
    await press('Escape', 'Delete')
    assert.equal(await cell('C3').innerText(), '')
    await press(command + 'z')
    assert.match(await cell('C3').innerText(), /sure/)
    await cell('A2').click()
    await page.keyboard.type('gone')
    await press('Escape')
    assert.equal(await cell('A2').innerText(), 'Sketch')

    // Rows, columns and their order.
    await cell('B2').click({ button: 'right' })
    await shot('files-table-menu')
    await id('sortDown').click()
    assert.equal(await cell('A2').innerText(), 'Layout')
    assert.equal(await cell('A1').innerText(), 'Task')
    await page.locator('.gridRow .gridNumber', { hasText: /^3$/ }).click({ button: 'right' })
    await id('dropRows').click()
    assert.equal(await cell('A3').innerText(), 'Review')
    await id('gridRow').click()
    assert.equal(await id('gridAt').innerText(), 'A4:C4')
    await page.keyboard.type('Print')
    await press('Tab')
    await page.keyboard.type('4')
    await press('Enter')
    assert.equal(await cell('B4').innerText(), '4')
    // What other tables hand over fills as many cells as it has.
    await cell('A4').click()
    await page.evaluate(() => {
      const data = new DataTransfer()
      data.setData('text/plain', 'Paper\t5\nInk\t6\n')
      document.activeElement!.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
      )
    })
    assert.equal(await id('gridAt').innerText(), 'A4:B5')
    assert.equal(await cell('B5').innerText(), '6')
    const copied = await page.evaluate(() => {
      const data = new DataTransfer()
      document.activeElement!.dispatchEvent(
        new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true })
      )
      return data.getData('text/plain')
    })
    assert.equal(copied, 'Paper\t5\nInk\t6')
    await id('gridColumn').click()
    await page.locator('.gridLetter', { hasText: 'D' }).waitFor()
    await cell('A1').click()
    await press(command + 'f')
    await page.keyboard.type('ink')
    await press('Enter')
    assert.equal(await id('gridAt').innerText(), 'A5')
    await press('Escape')
    assert.ok(await id('gridInput').evaluate((x) => x === document.activeElement))
    await cell('A5').click({ button: 'right' })
    await id('gridNote').click()
    assert.match(await writing(page).inputValue(), /hours\.csv · A5\n```text\nInk/)
    await writing(page).fill('')
    await cell('A5').click()
    await press(command + 's')
    await until(() => /Ink,6/.test(text('hours.csv')))
    assert.ok(text('hours.csv').endsWith('\r\n'))

    // Another program changes the file: the table follows.
    fs.writeFileSync(at('hours.csv'), 'a,b\n1,2\n')
    await until(async () => (await cell('A2').innerText()) === '1')
    // Nothing there yet, and something that is no table.
    await row('empty.csv').click()
    await id('render').click()
    await cell('A1').click()
    await page.keyboard.type('first')
    await press(command + 's')
    await until(() => text('empty.csv') === 'first')
    await row('broken.csv').click()
    await id('tableSource').click()
    await page.locator('.editorPane .cm-content', { hasText: 'a,"b' }).waitFor()

    // Documents of other programs show their words in the parts they have there.
    await row('papers').click()
    await row('papers/rules.docx').click()
    await page.locator('.officeWords h3', { hasText: 'Rules for the studio' }).waitFor()
    assert.equal(await page.locator('.officeWords td').count(), 6)
    await shot('files-word')
    await row('papers/plan.xlsx').click()
    assert.equal(await cell('B2').innerText(), '3.5')
    await cell('B2').click()
    await page.keyboard.type('9')
    assert.equal(await cell('B2').innerText(), '3.5')
    await page.locator('.sheetTabs button', { hasText: 'People' }).click()
    await until(async () => (await cell('A2').innerText()) === 'Aoi')
    await page.locator('.sheetTabs button', { hasText: 'Hours' }).click()
    await shot('files-sheet')
    await row('papers/talk.pptx').click()
    await until(async () => (await page.locator('.officeSlides li').count()) === 3)
    await shot('files-slides')
    fs.writeFileSync(at('papers/plan.xlsx'), talk)
    await row('old.doc').click()
    await id('officeOutside').click()
    await page.locator('.toast', { hasText: 'No program' }).waitFor()
    await page.locator('.toast button').first().click()

    // Pages are shown as they are, by the viewer, and nothing else can be reached from there.
    await row('papers/orbit.pdf').click()
    await page.locator('.pagesSurface[data-live=true]').waitFor()
    const viewer = () =>
      app.evaluate(({ webContents }) => {
        const found = webContents.getAllWebContents().find((x) => x.getURL().endsWith('.pdf'))
        return found?.mainFrame.framesInSubtree.map((x) => x.url) ?? []
      })
    await until(async () => (await viewer()).length === 3)
    await page.waitForTimeout(1200)
    if (process.env.SCENE_DIR) {
      const image = await app.evaluate(async ({ webContents }) => {
        const found = webContents.getAllWebContents().find((x) => x.getURL().endsWith('.pdf'))!
        return (await found.capturePage(undefined, { stayHidden: true })).toPNG().toString('base64')
      })
      fs.writeFileSync(path.join(process.env.SCENE_DIR, 'files-pages.png'), Buffer.from(image, 'base64'))
    }
    // A menu above it leaves a picture of the pages in their place.
    await id('editorMenu').click()
    await page.locator('.pagesSurface img').waitFor()
    await shot('files-pages-still')
    await press('Escape')
    await page.locator('.pagesSurface[data-live=true]').waitFor()
    await id('render').click()
    await page.locator('.pageWords', { hasText: 'Second page' }).waitFor()

    // The way out: where it is, its own program, and a copy under another name.
    await row('notes.md').click({ button: 'right' })
    await shot('files-menu')
    await page.locator('.menu [data-id=showFile]').click()
    await until(async () => (await seen()).shown[0] === at('notes.md'))
    await row('notes.md').click({ button: 'right' })
    await page.locator('.menu [data-id=openOutside]').click()
    await until(async () => (await seen()).opened.includes(at('notes.md')))
    await row('go.command').click({ button: 'right' })
    await page.locator('.menu [data-id=openOutside]').click()
    await id('cancelDecision').click()
    assert.ok(!(await seen()).opened.includes(at('go.command')))
    await row('go.command').click({ button: 'right' })
    await page.locator('.menu [data-id=openOutside]').click()
    await id('acceptDecision').click()
    await until(async () => (await seen()).opened.includes(at('go.command')))
    await row('notes.md').click()
    const lines = page.locator('.editorPane .cm-line')
    const written = async () => (await lines.allInnerTexts()).map((x) => x.replace(/\n$/, ''))

    // Something chosen in a file is said something about, and goes along with the next message.
    await lines.nth(2).click({ clickCount: 3 })
    await page.locator('.editorPane .pickBar').waitFor()
    await shot('files-picked')
    await id('remarkPicked').click()
    await page.keyboard.type('Say to the half hour')
    await press('Enter')
    const waiting = page.locator('.remarkList li')
    assert.equal(await waiting.locator('.remarkAt').innerText(), 'notes.md:3')
    await page.locator('.cm-remarked', { hasText: 'Hours are rounded.' }).waitFor()
    await shot('files-remark')
    await row('hours.csv').click()
    await id('remarkGo').click()
    await page.locator('.cm-remarked').waitFor()
    await lines.nth(3).click({ clickCount: 3 })
    await id('quotePicked').click()
    assert.equal(await writing(page).inputValue(), 'notes.md:4\n```text\nEveryone writes.\n```\n')
    await writing(page).fill('')
    await id('remarkDrop').click()
    await until(async () => !(await page.locator('.cm-remarked').count()))

    // The tools for writing: one press puts a mark there, the next one takes it away.
    await lines.nth(2).click()
    await press(process.platform === 'darwin' ? command + 'ArrowLeft' : 'Home', 'Shift+End')
    await id('mark-bold').click()
    assert.equal((await written())[2], '**Hours are rounded.**')
    assert.equal(await id('mark-bold').getAttribute('aria-pressed'), 'true')
    await press(command + 'b')
    assert.equal((await written())[2], 'Hours are rounded.')
    await id('mark-checks').click()
    await id('mark-heading').click()
    await page.locator('.menu [data-id=mark-h2]').click()
    await shot('files-marks')
    await press(command + 'z', command + 'z')
    assert.equal((await written())[2], 'Hours are rounded.')
    await press('ArrowRight')
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 8
      const blob = await new Promise<Blob | null>((next) => canvas.toBlob(next))
      const data = new DataTransfer()
      data.items.add(new File([blob!], 'x.png', { type: 'image/png' }))
      document
        .querySelector('.editorPane .cm-content')!
        .dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await until(async () => /^Hours are rounded\.!\[\]\(images\/.*\.png\)$/.test((await written())[2]))
    assert.equal(fs.readdirSync(at('images')).length, 1)
    await press(command + 'End')
    await page.keyboard.type('More.')
    await saveAs(at('papers/copy.md'))
    await menu('saveCopy')
    await page.locator('.toast', { hasText: 'copy.md' }).waitFor()
    assert.equal((await seen()).asked, at('notes.md'))
    assert.match(text('papers/copy.md'), /More\.$/)
    assert.doesNotMatch(text('notes.md'), /More/)
    await saveAs(at('notes.md'))
    await page.locator('.editorPane .cm-content').click()
    await press(command + 'Shift+s')
    await until(() => /More/.test(text('notes.md')))
    // The window learns of it a moment after the file does, and would ask about it until then.
    await until(async () => !(await page.locator('.editedDot').count()))
    console.log('Tables, documents, pages and the way out OK')
  } catch (error) {
    // An app with something unsaved in it asks before it leaves, and nobody is there to answer.
    app.process().kill('SIGKILL')
    throw error
  } finally {
    await app.close().catch(() => undefined)
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
