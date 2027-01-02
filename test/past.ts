const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { codexDouble } = require('./codexDouble.ts') as { codexDouble: (dir: string) => string }
const { pastRecords } = require('./pastRecords.ts') as {
  pastRecords: (
    home: string,
    folder: string
  ) => { claude: string; codex: string; ids: Record<string, string> }
}
/** Brings conversations of other programs in, from the first start on. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bring-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  fs.writeFileSync(path.join(project, 'hours.js'), 'export const hours = minutes => minutes / 60\n')
  claudeDouble(bin)
  codexDouble(bin)
  const { claude, codex, ids } = pastRecords(home, project)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  require('./fixtureTrust.ts')(store, project)
  store.db.close()
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: {
      ...process.env,
      LANG: 'ja_JP.UTF-8',
      HOME: home,
      CLAUDE_CONFIG_DIR: claude,
      CODEX_HOME: codex,
      SHIKAKI_HOME: home,
      SHIKAKI_TEST_AI: '1',
      SHIKAKI_CLI_PATH: bin,
      SHIKAKI_DISABLE_LOCAL_MODEL: '1',
      SHELL: '/bin/sh'
    }
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const row = (title: string) => page.locator('.pastRow', { hasText: title })
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    // Nothing is open yet. The window is there from the first screen.
    await id('solo').click()
    await page.locator('.welcome [data-id="past"]').waitFor()
    await shot('past-welcome')
    await page.locator('.welcome [data-id="past"]').click()
    await row('Half hours in the timesheet').waitFor()
    assert.equal(await page.locator('.pastRow').count(), 4)
    await shot('past-list')
    // Without its folder and without another one there is nowhere to go.
    assert.ok(await row('Name the colours').locator('input').isDisabled())
    await row('Name the colours').locator('button').click()
    await page.locator('.pastTalk', { hasText: 'Pine and moss.' }).waitFor()
    assert.ok(await id('pastContinue').isDisabled())

    // The keyboard finds, looks inside and chooses.
    const search = page.locator('.pastSearch input')
    await search.fill('orbit csv')
    await row('Export as CSV').waitFor()
    assert.equal(await page.locator('.pastRow').count(), 1)
    await search.fill('nothing like this')
    await page.locator('.pastBlank button').click()
    await page.locator('[data-source="claude"]').click()
    assert.equal(await page.locator('.pastRow').count(), 2)
    await page.locator('[data-source="claude"]').click()
    await search.focus()
    await search.press('ArrowDown')
    await page.keyboard.press('Home')
    await row('Half hours').locator('button').click()
    await page.locator('.pastTalk', { hasText: 'Half hours work now.' }).waitFor()
    assert.doesNotMatch(await page.locator('.pastTalk').innerText(), /unspoken|taken back/)
    await shot('past-look')
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Space')
    await page.locator('.pastTalk', { hasText: 'The export is ready.' }).waitFor()
    assert.match(await id('pastTake').innerText(), /2/)
    await shot('past-chosen')
    await id('pastTake').click()
    await page.locator('.pastKnown').nth(1).waitFor()
    await page.locator('.toast', { hasText: '2 件' }).waitFor()

    // Now there is a folder, so the lost one has a place to go.
    await row('Name the colours').locator('button').click()
    await page.locator('.pastNote').waitFor()
    assert.ok(await id('pastPlace').isVisible())
    await shot('past-gone')
    await id('pastContinue').click()
    await page.locator('.log', { hasText: 'Pine and moss.' }).waitFor()
    assert.equal(await page.locator('.modal').count(), 0)

    // Automated runs come when asked for, and what is here opens at once.
    await page.locator('.sideFilter [data-id="past"]').click()
    await row('Half hours').waitFor()
    await id('pastAutomated').click()
    await row('Check the night build').waitFor()
    assert.equal(await page.locator('.pastRow').count(), 6)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(880, 620))
    await row('Half hours').locator('button').click()
    await page.locator('.pastMain').waitFor({ state: 'hidden' })
    await shot('past-narrow')
    await id('pastOpen').click()
    await page.locator('.log', { hasText: 'Half hours work now.' }).waitFor()
    await shot('past-opened')

    // The next request goes on in a copy.
    const box = writing(page)
    await box.fill('go on')
    await box.press('Enter')
    await page.locator('.log [data-role="user"], .log', { hasText: 'go on' }).first().waitFor()
    const end = Date.now() + 15000
    const started = () => {
      try {
        return fs.readFileSync(path.join(bin, 'log'), 'utf8').includes('--fork-session')
      } catch {
        return false
      }
    }
    while (!started()) {
      assert.ok(Date.now() < end, 'A copy is made')
      await new Promise((ok) => setTimeout(ok, 30))
    }
    assert.ok(fs.readFileSync(path.join(bin, 'log'), 'utf8').includes(ids.hours))
    console.log('Past chats ok')
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
