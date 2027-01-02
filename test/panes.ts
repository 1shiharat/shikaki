const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
type Locator = import('playwright').Locator
const assert: typeof import('node:assert/strict') = require('node:assert/strict')

/** Tabs beside a conversation: found in a list, held together, and kept as an arrangement. */
async function main() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'panes-')))
  const home = path.join(root, 'home')
  const project = path.join(root, 'Orbit')
  for (const x of [home, project, path.join(project, 'docs'), path.join(project, 'src')]) fs.mkdirSync(x)
  const names = ['rooms', 'hours', 'plan', 'rules', 'members', 'notes', 'steps', 'words']
  for (const name of names) fs.writeFileSync(path.join(project, 'docs', name + '.md'), `# ${name}\n`)
  fs.writeFileSync(path.join(project, 'src/plan.ts'), 'export const rooms = 4\n')
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  store.run("update threads set provider='local',title='Rooms' where id=?", sid)
  const owner = store.db.prepare('select project from threads where id=?').get(sid) as { project: number }
  const second = Number(store.create(owner.project, 'local'))
  store.run("update threads set title='Hours' where id=?", second)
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
      SHIKAKI_DISABLE_LOCAL_MODEL: '1',
      SHELL: '/bin/sh'
    }
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(20000)
  page.on('pageerror', (error) => {
    throw error
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  const id = (value: string) => page.locator(`[data-id="${value}"]:visible`).first()
  const command = process.platform === 'darwin' ? 'Meta' : 'Control'
  const until = async (right: () => boolean | Promise<boolean>, what: string) => {
    for (let i = 0; i < 120; i++) {
      if (await right()) return
      await page.waitForTimeout(50)
    }
    assert.fail(what)
  }
  const tabs = () => page.locator('.tabChip').evaluateAll((all) => all.map((x) => x.textContent))
  const same = async (want: string[], what: string) => {
    await until(async () => JSON.stringify(await tabs()) === JSON.stringify(want), what + ': ' + want).catch(
      async (error) => {
        console.error('Tabs are', await tabs())
        throw error
      }
    )
  }
  const chip = (name: string) => page.locator('.tabChip', { hasText: name }).first()
  const tab = (name: string) => chip(name).locator('[role=tab]')
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  /** Whether nothing lies above the middle and the end of the open tab. */
  const free = () =>
    page
      .locator('.tabChip.on')
      .first()
      .evaluate((el) => {
        const box = el.getBoundingClientRect()
        return [box.left + 4, box.left + box.width / 2, box.right - 4].every((x) =>
          el.contains(document.elementFromPoint(x, box.top + box.height / 2))
        )
      })
  const open = async (name: string) => {
    if (!(await page.locator('.explorer').count())) await id('treeToggle').click()
    const file = page.locator(`.fileRow[title="${name}"]`)
    await page.locator('.fileRow').first().waitFor()
    if (!(await file.count())) await page.locator(`.fileRow[title="${name.split('/')[0]}"]`).click()
    await file.click()
    await tab(name.split('/').pop()!).waitFor()
  }
  /** Both have to be in sight: the strip would move below the pointer otherwise. */
  const drag = async (from: Locator, to: Locator, x: number) => {
    const [a, b] = [(await from.boundingBox())!, (await to.boundingBox())!]
    await page.mouse.move(a.x + a.width / 2, a.y + 13)
    await page.mouse.down()
    await page.mouse.move(b.x + x, b.y + 13, { steps: 8 })
    await page.mouse.up()
  }
  const pick = async (what: string) => page.locator(`.menu [data-id="${what}"]`).click()
  const find = page.locator('.tabFinder input[role=combobox]')
  const row = (text: string) => page.locator('.finderRow', { hasText: text }).first()
  try {
    await page.locator('button[data-mode=development]').click()
    if (!(await page.locator('.explorer').count())) await id('files').click()
    for (const name of names) await open(`docs/${name}.md`)
    await open('src/plan.ts')
    await id('treeToggle').click()

    // However many there are, the one that is open is seen whole.
    assert.ok(await free())
    for (const name of ['rooms.md', 'words.md', 'plan.ts']) {
      await tab(name).evaluate((el: HTMLElement) => el.click())
      await page.waitForTimeout(80)
      assert.ok(await free(), name + ' is covered')
    }

    // One list finds each of them, tells two of the same name apart, and needs no pointer.
    await page.keyboard.press(command + '+Shift+a')
    await find.waitFor()
    assert.equal(
      await page
        .locator('[data-at=true]')
        .innerText()
        .then((x) => x.split('\n')[0]),
      'plan.ts'
    )
    assert.match(await row('plan.ts').innerText(), /src/)
    await shot('panes-find')
    await find.fill('docs plan')
    assert.equal(await page.locator('.finderRow').count(), 1)
    await page.keyboard.press('Enter')
    await until(async () => (await page.locator('.tabChip.on').innerText()).trim() === 'plan.md', 'Not found')
    await until(async () => !(await page.locator('.tabFinder').count()), 'The list stays')
    await id('tabList').click()
    await find.waitFor()
    await id('tabList').click()
    await until(async () => !(await page.locator('.tabFinder').count()), 'The button does not close the list')

    // A tab is closed from the list and brought back from it.
    await id('tabList').click()
    await row('words.md').hover()
    await row('words.md').locator('[data-id=finderClose]').click()
    await until(async () => !(await tabs()).includes('words.md'), 'Still open')
    await page.locator('[data-find^="closed:"]', { hasText: 'words.md' }).click()
    await tab('words.md').waitFor()
    await tab('words.md').click({ button: 'middle' })

    // Several are chosen and held together. The card for the name opens by itself.
    await tab('rooms.md').click()
    await tab('hours.md').click({ modifiers: [command] })
    await tab('rules.md').click({ modifiers: [command] })
    assert.equal(await page.locator('[data-picked]').count(), 3)
    await tab('hours.md').click({ button: 'right' })
    await pick('clusterNew')
    const card = page.locator('.clusterCard:popover-open')
    await card.locator('input').fill('Booking')
    await card.locator('[data-hue=violet]').click()
    await shot('panes-card')
    await page.keyboard.press('Enter')
    const head = page.locator('.clusterHead')
    await until(async () => (await head.innerText()).trim() === 'Booking', 'No name')
    assert.equal(await head.getAttribute('data-hue'), 'violet')
    await same(
      ['rooms.md', 'hours.md', 'rules.md', 'plan.md', 'members.md', 'notes.md', 'steps.md', 'plan.ts'],
      'Not together'
    )
    assert.equal(await page.locator('.tabChip[data-hue=violet]').count(), 3)

    // Put away, only the open one of them stays. Keys pass over the others.
    await tab('plan.md').click()
    await head.locator('button').click()
    await same(['plan.md', 'members.md', 'notes.md', 'steps.md', 'plan.ts'], 'Not put away')
    assert.match(await head.innerText(), /3/)
    await shot('panes-folded')
    await tab('plan.md').focus()
    await page.keyboard.press('ArrowLeft')
    await until(async () => (await page.locator('.tabChip.on').innerText()).trim() === 'plan.ts', 'Wrong tab')
    await head.locator('button').click()
    await until(async () => (await tabs()).length === 8, 'Not brought back')

    // Dragged onto the head a tab enters, and the whole cluster moves by its head.
    await tab('rooms.md').click()
    await drag(chip('plan.md'), head, 50)
    await until(async () => (await page.locator('.tabChip[data-hue]').count()) === 4, 'Not taken in')
    await head.locator('button').click()
    await until(async () => (await tabs()).length === 4, 'Not put away again')
    await drag(head, chip('members.md'), 80)
    await head.locator('button').click()
    await same(
      ['members.md', 'rooms.md', 'hours.md', 'rules.md', 'plan.md', 'notes.md', 'steps.md', 'plan.ts'],
      'Not moved'
    )
    await tab('plan.md').click({ button: 'right' })
    await pick('clusterOut')
    await until(async () => (await page.locator('.tabChip[data-hue]').count()) === 3, 'Not taken out')
    await tab('plan.ts').click({ button: 'right' })
    await page.locator('.menu [data-id^="into-"]').click()
    await until(async () => (await page.locator('.tabChip[data-hue]').count()) === 4, 'Not put in')

    // To the other side as a whole.
    await head.locator('button').click({ button: 'right' })
    await card.locator('[data-id=clusterMove]').click()
    await until(async () => (await page.locator('.tabGroup').count()) === 2, 'Not split')
    assert.equal(await page.locator('.tabGroup').nth(1).locator('.tabChip').count(), 4)
    await shot('panes-split')

    // Kept under a name, everything is closed, and it comes back as it was.
    await id('tabList').click()
    await id('layoutKeep').click()
    await page.locator('.finderName input').fill('Writing')
    await page.keyboard.press('Enter')
    await page.locator('[data-at=true]', { hasText: 'Writing' }).waitFor()
    await shot('panes-layout')
    await page.keyboard.press('Escape')
    const all = await tabs()
    await tab('plan.md').click()
    await tab('plan.md').click({ button: 'right' })
    await pick('closeAll')
    await until(async () => (await page.locator('.tabGroup').count()) === 1, 'Not closed')

    // What is not saved stays open next to what comes back.
    await tab('hours.md').click()
    await page.locator('.editorPane .cm-content').click()
    await page.keyboard.type('Draft ')
    await tab('rooms.md').click()
    await tab('rooms.md').click({ button: 'middle' })
    await open('docs/words.md')
    await id('treeToggle').click()
    await page.locator('.editorPane .cm-content').click()
    await page.keyboard.type('Open ')
    await page.waitForTimeout(200)
    await page.keyboard.press(command + '+Shift+a')
    await find.fill('writing')
    await page.keyboard.press('Enter')
    await until(async () => (await page.locator('.tabGroup').count()) === 2, 'Not restored')
    const back = await tabs()
    assert.deepEqual([...back].sort(), [...all, 'words.md'].sort())
    await tab('hours.md').click()
    assert.match(
      await page.locator('.tabGroup').nth(1).locator('.editorPane .cm-content').innerText(),
      /Draft/
    )
    await page.locator('.toast button', { hasText: '元に戻す' }).first().click()
    await until(async () => (await page.locator('.tabGroup').count()) === 1, 'Not undone')

    for (const name of ['hours.md', 'words.md']) {
      await tab(name).click()
      await page.locator('.editorPane .cm-content').click()
      await page.keyboard.press(command + '+s')
    }
    await until(async () => !(await page.locator('.tabChip .editedDot').count()), 'Not saved')

    // Another conversation of the folder opens the same arrangement, though nothing is open there yet.
    await page.locator('.chatTab', { hasText: 'Hours' }).click()
    await until(async () => !(await page.locator('.tabChip').count()), 'The other conversation has tabs')
    await page.keyboard.press(command + '+Shift+a')
    await find.waitFor()
    await shot('panes-empty')
    await row('Writing').click()
    await until(async () => (await tabs()).length === 8, 'Not shown in the other conversation')
    assert.equal((await head.innerText()).trim(), 'Booking')

    // Its name changes, it is thrown away, and that is taken back.
    await id('tabList').click()
    await row('Writing').hover()
    await row('Writing').locator('[data-id=layoutRename]').click()
    await page.locator('.finderName input').fill('Evening')
    await page.keyboard.press('Enter')
    await row('Evening').hover()
    await row('Evening').locator('[data-id=layoutDrop]').click()
    await until(async () => !(await page.locator('[data-find^="layout:"]').count()), 'Still kept')
    await page.locator('.toast button', { hasText: '元に戻す' }).last().click()
    await until(
      async () => (await page.evaluate(() => localStorage.getItem('layouts')))?.includes('Evening') ?? false,
      'Not taken back'
    )

    // Clusters are there again after the window was loaded anew.
    await page.reload()
    await head.waitFor()
    assert.equal((await head.innerText()).trim(), 'Booking')
    assert.equal(await page.locator('.tabChip[data-hue=violet]').count(), 4)
    await id('settings').click()
    await page.locator('[data-category="theme"]').click()
    await page.locator('[data-theme=dark]').click()
    await page.keyboard.press('Escape')
    await head.locator('button').dblclick()
    await card.waitFor()
    await shot('panes-dark-card')
    await page.keyboard.press('Escape')
    await id('tabList').click()
    await shot('panes-dark')
    console.log('Tabs are found, held together and arranged OK')
  } catch (error) {
    if (process.env.SCENE_DIR)
      await page.screenshot({ path: path.join(process.env.SCENE_DIR, 'panes-fail.png') }).catch(() => null)
    app.process().kill('SIGKILL')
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
