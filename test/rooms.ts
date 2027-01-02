const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { codexDouble } = require('./codexDouble.ts') as { codexDouble: (dir: string) => string }
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
/** Several bots in one conversation: who answers, whom one calls, and how all of them stop. */
async function main() {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'rooms-'))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project, { recursive: true })
  fs.writeFileSync(path.join(project, 'hours.js'), 'export const hours = minutes => minutes / 60\n')
  claudeDouble(bin)
  codexDouble(bin)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(fs.realpathSync(project)))
  store.run("update threads set provider='claude' where id=?", sid)
  require('./fixtureTrust.ts')(store, fs.realpathSync(project))
  store.set('active', sid)
  store.db.close()
  const until = async (ready: () => Promise<boolean>) => {
    const end = Date.now() + 20000
    while (!(await ready())) {
      assert.ok(Date.now() < end, 'Timed out waiting for ' + ready)
      await new Promise((ok) => setTimeout(ok, 30))
    }
  }
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: {
      ...process.env,
      LANG: 'ja_JP.UTF-8',
      HOME: home,
      SHIKAKI_HOME: home,
      SHIKAKI_TEST_AI: '1',
      SHIKAKI_CLI_PATH: bin,
      SHIKAKI_DISABLE_LOCAL_MODEL: '1',
      SHELL: '/bin/sh'
    }
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    page.on('pageerror', (error) => {
      throw error
    })
    const call = bridge(page)
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    const input = writing(page)
    const send = async (text: string) => {
      await input.fill(text)
      await input.press('Enter')
    }
    const view = async () => (await call('state')).rooms[0]
    const quiet = () =>
      until(async () => {
        const state = await call('state')
        return !state.running.length && !state.rooms.some((x) => x.busy.length)
      })
    const spoken = page.locator('.handoff[data-room]')

    // One bot alone needs no room.
    await id('access').waitFor()
    assert.equal(await id('newRoom').count(), 0)
    const { project: folder } = (await call('state')).t!
    const make = (name: string, hue: 'sky' | 'rose' | 'amber', seed: number, role: string) =>
      call('bots', {
        command: {
          do: 'create',
          name,
          hue,
          seed,
          role,
          picture: '',
          provider: 'claude',
          model: '',
          effort: '',
          access: 'edit',
          project: folder
        }
      })
    await make('Nao', 'sky', 3, 'Reads every change and says what may break.')
    await make('Ann', 'rose', 8, 'Speaks for those who use it.')
    await make('Ren', 'amber', 21, 'Writes the notes for a release.')
    await call('select', { sid })
    await page.reload()
    await id('newRoom').click()

    // Two are the least, and without a name it takes theirs.
    const form = page.locator('dialog[data-id=roomForm]')
    await form.waitFor()
    assert.ok(await id('saveRoom').isDisabled())
    await form.locator('.roomPick button', { hasText: 'Nao' }).click()
    assert.ok(await id('saveRoom').isDisabled())
    await form.locator('.roomPick button', { hasText: 'Ann' }).click()
    await form.locator('.roomPick button', { hasText: 'Ren' }).click()
    await form.locator('[data-mode=all]').click()
    await shot('rooms-new')
    await id('saveRoom').click()
    await page.locator('.roomIntro').waitFor()
    assert.equal((await view()).title, 'Nao, Ann, Ren')
    // Each bot brings its own AI, so none is chosen here.
    assert.equal(await id('modelPicker').count(), 0)
    assert.equal(await id('access').count(), 0)
    await shot('rooms-intro')
    await page.locator('.introSamples button').first().click()
    assert.match(await input.inputValue(), /^@全員 /)

    // Everyone answers in turn, and one with nothing to add says nothing.
    await send('How should the hours be rounded? Tell me aloud')
    await spoken.nth(1).waitFor()
    await page.locator('.roomQuiet[data-state=silent]', { hasText: 'Ren' }).waitFor()
    await quiet()
    assert.equal(await spoken.count(), 2)
    assert.doesNotMatch(await page.locator('.bots').innerText(), /NO_REPLY/)
    assert.match(await page.locator('[data-room] .rowLine').innerText(), /^Ann: /)
    await shot('rooms-talk')
    // What somebody said is found while one types, and shown where it stands.
    await id('roomSearch').click()
    const sought = page.locator('.searchPane input[type=search]')
    await sought.fill('doubt')
    const hit = page.locator('.searchHit')
    await hit.locator('mark', { hasText: 'doubt' }).waitFor()
    assert.equal(await hit.locator('b').innerText(), 'Ann')
    await shot('rooms-search')
    await sought.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.locator('.handoff.found', { hasText: 'doubt' }).waitFor()
    await sought.fill('nobody says this')
    await page.locator('.searchPane [role=status]').waitFor()
    await page.locator('.tabChip.on .closeTab').click()

    // A name after @ is completed, also in the middle of a sentence.
    await input.fill('それは@a')
    await page.locator('.suggestions [role=option]', { hasText: 'Ann' }).waitFor()
    await shot('rooms-call')
    await input.press('Enter')
    assert.equal(await input.inputValue(), 'それは@Ann ')
    // One bot calls another. The two answers of before stay above.
    await send('@Nao please nudge')
    await spoken.nth(3).waitFor()
    await quiet()
    assert.match(await spoken.nth(3).locator('header small').innerText(), /Nao/)
    assert.equal(await page.locator('.bots li[data-bot] .faceBox[data-state=unread]').count(), 0)
    await shot('rooms-called')

    // A question of one is answered from the room.
    await page.evaluate(() => (document.hasFocus = () => true))
    await send('@Ren please run')
    await page.locator('.handoff[data-state=asks]').waitFor()
    await page.locator('[data-room] .faceState').waitFor()
    await shot('rooms-asks')
    await page.locator('.handoff[data-state=asks] [data-id=handOpen]').click()
    await id('allow').click()
    await quiet()
    await page.locator('[data-room] .botRow').click()
    await page.locator('.handoff[data-room]', { hasText: 'after allow' }).waitFor()
    // What is said while one reads something else is told, and leads to the room.
    await send('@Ren please slow')
    await page.locator('.rowBox.session').first().click()
    await page.locator('.toasts', { hasText: 'Ren' }).waitFor()
    await page.locator('.toasts > *', { hasText: 'Ren' }).last().locator('.toastAction').click()
    await page.locator('.botTitle', { hasText: 'Nao, Ann, Ren' }).waitFor()
    await page.locator('.handoff[data-room]', { hasText: 'working on it' }).waitFor()

    // With everybody it is told once, also when the last one stays silent.
    await page.locator('.toast', { hasText: 'Ren' }).waitFor({ state: 'detached' })
    await send('And the weeks? Tell me aloud')
    await page.locator('.rowBox.session').first().click()
    await page.locator('.toast', { hasText: 'Nao, Ann, Ren · Ann' }).waitFor()
    await quiet()
    await page.waitForTimeout(600)
    assert.equal(await page.locator('.toast', { hasText: 'Nao, Ann, Ren' }).count(), 1)
    await page.locator('[data-room] .botRow').click()
    await page.locator('.handoff[data-room]').nth(6).waitFor()

    // One stop is enough for all of them.
    await send('@all please chew')
    await page.locator('.handoff[data-state=working]').waitFor()
    assert.equal(await page.locator('.roomQuiet[data-state=waiting]').count(), 2)
    await shot('rooms-working')
    await id('stop').click()
    await quiet()
    await page.locator('.handoff[data-state=interrupted]').waitFor()
    assert.equal(await page.locator('.roomQuiet[data-state=gone]').count(), 2)

    // Who answers is changed where one writes, and a note may stay a note.
    await id('roomMode').click()
    await shot('rooms-mode')
    await page.locator('.menu [data-id=mode-called]').click()
    await until(async () => (await view()).mode === 'called')
    const before = await page.locator('[data-handoff]').count()
    await send('Only a note')
    await page.locator('.entry.user', { hasText: 'Only a note' }).waitFor()
    assert.equal(await page.locator('[data-handoff]').count(), before)

    // Its name and its members can change.
    await id('roomMenu').click()
    await page.locator('.menu [data-id=roomEdit]').click()
    await id('roomName').fill('Rounding')
    await form.locator('.roomPick button', { hasText: 'Ren' }).click()
    await id('saveRoom').click()
    await page.locator('.botTitle strong', { hasText: 'Rounding' }).waitFor()
    assert.equal(await page.locator('.roomPeople button').count(), 2)

    // A face leads to the bot, the palette back to the room.
    await page.locator('.roomPeople button').first().click()
    await page.locator('.botTabs').waitFor()
    await id('palette').click()
    await page.locator('.paletteInput input').fill('round')
    await page.locator('.paletteList button', { hasText: 'Rounding' }).click()
    await spoken.first().waitFor()

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 760))
    await id('settings').click()
    await page.locator('[data-category="theme"]').click()
    await page.locator('[data-theme=dark]').click()
    await page.keyboard.press('Escape')
    await spoken.first().waitFor()
    await shot('rooms-dark')
    await id('newRoom').click()
    await form.waitFor()
    await shot('rooms-new-dark')
    await page.keyboard.press('Escape')

    // Closing it asks, keeps the bots, and leads somewhere else.
    await page.locator('[data-room] .botRow').click({ button: 'right' })
    await page.locator('.menu [data-id=roomGone]').click()
    await page.locator('dialog.verify [data-id=acceptDecision]').click()
    await until(async () => !(await call('state')).rooms.length)
    const last = await call('state')
    assert.equal(last.bots.length, 3)
    assert.equal(last.t!.id, sid)
    console.log('Rooms OK')
  } catch (error) {
    if (process.env.SCENE_DIR)
      await (await app.firstWindow()).screenshot({ path: path.join(process.env.SCENE_DIR, 'failed.png') })
    throw error
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
