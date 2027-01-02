const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
/** Waits for what no locator can say. */
async function until(is: () => unknown) {
  const start = Date.now()
  while (!(await is())) {
    if (Date.now() - start > 12000) throw Error('Timed out waiting for ' + String(is))
    await new Promise((next) => setTimeout(next, 25))
  }
}
/** Keeps the list of conversations and folders in order: picking, deleting, sorting, noting and adding. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'lists-')))
  const work = path.join(home, 'work')
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Mika', '-c', 'user.email=mika@example.org', ...args], {
      cwd,
      stdio: 'pipe'
    })
  const repository = (place: string) => {
    fs.mkdirSync(place, { recursive: true })
    fs.writeFileSync(path.join(place, 'hours.js'), 'export const hours = 1\n')
    git(place, 'init', '-qb', 'main')
    git(place, 'add', '.')
    git(place, 'commit', '-qm', 'Count hours')
    return place
  }
  const orbit = repository(path.join(work, 'Orbit'))
  const garden = repository(path.join(work, 'Garden'))
  repository(path.join(work, 'tools', 'Lantern'))
  repository(path.join(work, 'tools', 'Compass'))
  repository(path.join(home, 'served', 'harbour.git'))
  const plain = path.join(home, 'Papers')
  fs.mkdirSync(plain)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const first = Number(store.project(orbit))
  const project = store.thread(first).project
  const titles = ['Round to half hours', 'Export as CSV', 'Night shifts', 'Name the colours', 'Weekly totals']
  const sids = titles.map((title, i) => {
    const sid = i ? Number(store.create(project)) : first
    store.run('update threads set title=?,updated=? where id=?', title, Date.now() - i * 60000, sid)
    store.add(sid, 'user', title)
    store.add(sid, 'assistant', 'It is written down now.', 'local')
    return sid
  })
  store.project(garden)
  require('./fixtureTrust.ts')(store, orbit)
  require('./fixtureTrust.ts')(store, garden)
  store.set('active', first)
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
      SHIKAKI_TEST_CLONE: '1',
      // Git turns the address into a folder of this test, so nothing goes over the network.
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: `url.file://${home}/served/.insteadOf`,
      GIT_CONFIG_VALUE_0: 'https://example.invalid/',
      SHELL: '/bin/sh'
    }
  })
  const page = await app.firstWindow()
  try {
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const row = (title: string) => page.locator('.rowBox.session', { hasText: title })
    const item = (value: string) => page.locator('.menu [data-id="' + value + '"]')
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    const shown = () => page.locator('.rowBox.session .rowTitle > .clip').allTextContents()
    const choose = async (title: string, what: string) => {
      await row(title).locator('.rowMain').click({ button: 'right' })
      await item(what).click()
    }
    await page.locator('button[data-mode=development]').click()
    await row(titles[0]).waitFor()

    // A copy opens at once, with everything that was said.
    await choose(titles[1], 'duplicate')
    await row('⑂ ' + titles[1])
      .and(page.locator('[data-active=true]'))
      .waitFor()
    await page.getByText('It is written down now.').first().waitFor()
    await choose(titles[2], 'unread')
    await row(titles[2]).and(page.locator('[data-fresh=true]')).waitFor()

    // Several are picked with the pointer, a range with Shift, and Escape ends it.
    await row(titles[0])
      .locator('.rowMain')
      .click({ modifiers: ['ControlOrMeta'] })
    await row(titles[2])
      .locator('.rowMain')
      .click({ modifiers: ['Shift'] })
    await until(async () => (await page.locator('.rowBox[data-picked=true]').count()) === 3)
    await shot('lists-picked')
    await page.keyboard.press('Escape')
    await page.locator('.manyBar').waitFor({ state: 'detached' })
    // The keyboard does the same.
    await row(titles[2]).locator('.rowMain').focus()
    await page.keyboard.press('Shift+ArrowDown')
    await until(async () => (await page.locator('.rowBox[data-picked=true]').count()) === 2)
    await id('pickArchive').click()
    await row(titles[3]).waitFor({ state: 'detached' })
    await page.locator('.toasts button', { hasText: '戻す' }).click()
    await row(titles[3]).waitFor()

    // Deleting asks first, says what is lost, and also ends what was open.
    await row(titles[3]).locator('.rowMain').click()
    await choose(titles[3], 'delete')
    await shot('lists-delete')
    await page.locator('[data-id=cancelDecision]').click()
    await row(titles[3]).waitFor()
    await choose(titles[3], 'pick')
    await row(titles[4]).locator('.rowMain').click()
    await id('pickRemove').click()
    await page.locator('dialog.verify', { hasText: '2' }).waitFor()
    await page.locator('[data-id=acceptDecision]').click()
    await row(titles[3]).waitFor({ state: 'detached' })
    assert.equal(await row(titles[4]).count(), 0)
    assert.equal(await page.locator('.rowBox.session[data-active=true]').count(), 1)
    assert.equal(await page.evaluate((sid) => localStorage.getItem('area:' + sid), sids[3]), null)

    // The list stands in the order the person wants.
    await id('listOrder').click()
    await shot('lists-order')
    await item('talks-name').click()
    const names = await shown()
    assert.deepEqual(names, [...names].sort(new Intl.Collator('ja', { numeric: true }).compare))
    await id('listOrder').click()
    await item('showLine').click()
    await id('listOrder').click()
    await item('showMark').click()
    await page.locator('.rowBox.session .rowLine').first().waitFor({ state: 'detached' })
    await shot('lists-slim')
    await id('listOrder').click()
    await item('showLine').click()
    const repos = () => page.locator('.sideRow.repo b').allTextContents()
    /** A folder that is not trusted yet stands without a repository above it. */
    const folders = () =>
      page.locator('.sideRow.repo b, .rowBox[data-top=true] .rowMain > .clip').allTextContents()
    const before = await repos()
    await page
      .locator('.sideRow.repo', { hasText: before[1] })
      .dragTo(page.locator('.sideRow.repo', { hasText: before[0] }))
    await until(async () => (await repos()).join() === [before[1], before[0]].join())
    await page.locator('.sideRow.repo', { hasText: before[1] }).locator('.rowMain').focus()
    await page.keyboard.press('Alt+ArrowDown')
    await until(async () => (await repos()).join() === before.join())

    // What the person says about a folder stands beside its name.
    await page.locator('.sideRow.checkout .rowBox').first().click({ button: 'right' })
    await item('markTree').click()
    await page.locator('.markChoices [data-mark=review]').click()
    await page.locator('[data-id=markTreeDialog] textarea').fill('Ask Mika about the night')
    await shot('lists-mark')
    await id('saveMark').click()
    await page.locator('.treeMark[data-mark=review]').waitFor()

    // New folders: made, copied from an address, found inside another one, and dropped.
    const answer = (place: string) =>
      app.evaluate(({ dialog }, place) => {
        dialog.showOpenDialog = async () => ({ canceled: !place, filePaths: place ? [place] : [] })
      }, place)
    await answer(work)
    await id('addFolder').click()
    await shot('lists-add')
    await item('newProject').click()
    await id('changeParent').click()
    await page.locator('.gatherPlace', { hasText: 'work' }).waitFor()
    await page.locator('[data-id=gatherDialog] input[name=name]').fill('../out')
    await page.locator('[data-id=gatherDialog] .fieldError').waitFor()
    await page.locator('[data-id=gatherDialog] input[name=name]').fill('Fresh')
    await id('gatherNow').click()
    await page.locator('[data-id=gatherDialog]').waitFor({ state: 'detached' })
    await until(() => fs.existsSync(path.join(work, 'Fresh', '.git')))
    await until(async () => (await repos()).includes('Fresh'))

    await id('addFolder').click()
    await item('cloneRepo').click()
    await page.locator('input[name=url]').fill('file:///etc/passwd')
    await page.locator('[data-id=gatherDialog] .fieldError').waitFor()
    assert.ok(await id('gatherNow').isDisabled())
    await page.locator('input[name=url]').fill('https://example.invalid/harbour.git')
    await shot('lists-clone')
    await id('gatherNow').click()
    await page
      .locator('[data-id=gatherDialog]')
      .waitFor({ state: 'detached', timeout: 8000 })
      .catch(async () => {
        throw Error('Clone: ' + (await page.locator('.toasts').allTextContents()).join())
      })
    await until(async () => (await folders()).includes('harbour'))

    await id('addFolder').click()
    await item('addMany').click()
    await page.locator('.gatherList li').first().waitFor()
    assert.equal(await page.locator('.gatherList li').count(), 6)
    assert.equal(await page.locator('.gatherList [data-known=true]').count(), 4)
    await shot('lists-many')
    await id('gatherNow').click()
    await until(async () => (await folders()).includes('Lantern') && (await folders()).includes('Compass'))

    // Text on its way over the list is nothing for it. What is dropped here has no place on the disk.
    await page.evaluate(() => {
      const data = new DataTransfer()
      data.items.add(new File(['x'], 'x.txt'))
      const at = document.querySelector('.sideList')!
      at.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }))
    })
    await page.locator('.folderDrop').waitFor()
    await shot('lists-drop')
    await page.evaluate(() => {
      const data = new DataTransfer()
      data.items.add(new File(['x'], 'x.txt'))
      const at = document.querySelector('.sideList')!
      at.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }))
    })
    await page.locator('.folderDrop').waitFor({ state: 'detached' })
    await page.locator('.toast', { hasText: 'フォルダをここに' }).waitFor()

    // In a chat the days can give way to the names.
    await page.locator('button[data-mode=chat]').click()
    await id('listOrder').click()
    await item('chats-name').click()
    await until(async () => {
      // What has no name yet comes last.
      const all = await shown()
      const list = all.filter((x) => x !== '新しい会話')
      return (
        list.length > 2 &&
        all.slice(0, list.length).join() === list.join() &&
        list.join() === [...list].sort(new Intl.Collator('ja', { numeric: true }).compare).join()
      )
    })
    await shot('lists-chat')
    process.stdout.write('Lists OK\n')
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
