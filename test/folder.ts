const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
/** The name of a folder opens its page, and the arrow beside it only opens the list. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'folder-')))
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Mika', '-c', 'user.email=mika@example.org', ...args], {
      cwd,
      stdio: 'pipe'
    })
  const orbit = path.join(home, 'Orbit')
  const side = path.join(home, 'Orbit-night')
  const papers = path.join(home, 'Papers')
  fs.mkdirSync(orbit)
  fs.mkdirSync(papers)
  fs.writeFileSync(path.join(orbit, 'hours.js'), 'export const hours = 1\n')
  git(orbit, 'init', '-qb', 'main')
  git(orbit, 'add', '.')
  git(orbit, 'commit', '-qm', 'Count hours')
  git(orbit, 'worktree', 'add', '-qb', 'night-shifts', side)
  fs.writeFileSync(path.join(side, 'night.js'), 'export const night = 1\n')
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const talk = (root: string, title: string, line: string) => {
    const sid = Number(store.project(root))
    require('./fixtureTrust.ts')(store, root)
    store.run('update threads set title=? where id=?', title, sid)
    store.add(sid, 'user', title)
    store.add(sid, 'assistant', line, 'local')
    return sid
  }
  const first = talk(orbit, 'Round to half hours', 'Half hours are counted now.')
  const night = talk(side, 'Night shifts', 'The night is counted apart.')
  talk(papers, 'Sort the letters', 'Sorted by month.')
  store.set('active', first)
  store.db.close()
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: {
      ...process.env,
      SHIKAKI_CLI_PATH: '',
      SHIKAKI_TEST_AI: '1',
      SHIKAKI_HOME: home,
      SHIKAKI_DISABLE_LOCAL_MODEL: '1',
      HOME: home,
      LANG: 'ja_JP.UTF-8',
      SHELL: '/bin/sh'
    }
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    const id = (value: string) => page.locator(`[data-id="${value}"]`).first()
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    await page.locator('button[data-mode=development]').click()
    const row = page.locator('.sideRow.repo', { hasText: 'Orbit' })
    const talks = page.locator('.sideRow.thread')
    await page.locator('.sideRow.checkout', { hasText: 'night-shifts' }).waitFor()

    // The arrow folds the list and stays where it is.
    const all = await talks.count()
    await row.locator('.foldButton').click()
    await page.waitForFunction((n) => document.querySelectorAll('.sideRow.thread').length === n, all - 2)
    assert.equal(await id('place').count(), 0)

    // The name opens the page and leaves the list as it was.
    await row.locator('.rowMain').click()
    await id('place').waitFor()
    assert.equal(await talks.count(), all - 2)
    assert.equal(await row.locator('.rowMain').getAttribute('aria-current'), 'true')
    await row.locator('.rowMain').press('ArrowRight')
    await page.waitForFunction((n) => document.querySelectorAll('.sideRow.thread').length === n, all)
    assert.equal(await page.locator('.sideRow .rowBox.session[data-active=true]').count(), 0)
    const trees = page.locator('.placeTrees button')
    assert.equal(await trees.count(), 2)
    await trees.filter({ hasText: 'night-shifts' }).filter({ hasText: '変更 1' }).waitFor()
    await page.locator('.placeTalks small', { hasText: 'night-shifts · The night' }).waitFor()
    await shot('folder')

    // Every tool of the page leads somewhere, and the way back is the page.
    await id('placeNewTree').click()
    await id('newTreeDialog').waitFor()
    await page.keyboard.press('Escape')
    await id('newTreeDialog').waitFor({ state: 'detached' })
    await id('placeCommands').click()
    await page.locator('dialog, [role=dialog]').first().waitFor()
    await page.keyboard.press('Escape')
    await id('placeHub').click()
    await id('place').waitFor({ state: 'detached' })
    await row.locator('.rowMain').click()
    await id('placeTerminal').click()
    await page.locator('.xterm').first().waitFor()
    assert.equal(await id('place').count(), 0)

    // A worktree opens its conversation.
    await row.locator('.rowMain').click()
    await trees.filter({ hasText: 'night-shifts' }).click()
    await id('place').waitFor({ state: 'detached' })
    await page.waitForFunction(async (sid) => (await window.shikaki.call('state')).t?.id === sid, night)

    // A folder without Git is its own row. It has no worktrees and no requests.
    await page.locator('.rowBox[data-top=true] .rowMain', { hasText: 'Papers' }).click()
    await id('place').waitFor()
    await page.locator('.chatTitle strong', { hasText: 'Papers' }).waitFor()
    assert.equal(await page.locator('.rowBox[data-page=true]').count(), 1)
    await id('placeCommands').waitFor()
    assert.equal(await id('placeHub').count(), 0)
    assert.equal(await trees.count(), 0)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(820, 700))
    await row.locator('.rowMain').click()
    await trees.first().waitFor()
    await shot('folder-narrow')
    if (process.env.SCENE_DIR) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1260, 820))
      await id('settings').click()
      await page.locator('[data-category="theme"]').click()
      await page.locator('[data-theme=dark]').click()
      await page.keyboard.press('Escape')
      await page.locator('.rowBox[data-top=true] .rowMain', { hasText: 'Papers' }).click()
      await shot('folder-plain-dark')
      await row.locator('.rowMain').click()
      await shot('folder-dark')
    }
    console.log('Folder page from the list OK')
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
