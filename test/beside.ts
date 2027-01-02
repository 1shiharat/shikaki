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
/** Drives work beside the answer: background commands, subagents and what the agent says by itself. */
async function main() {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'beside-'))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project, { recursive: true })
  fs.writeFileSync(path.join(project, 'hours.js'), 'export const hours = minutes => minutes / 60\n')
  claudeDouble(bin)
  codexDouble(bin)
  const log = () =>
    fs
      .readFileSync(path.join(bin, 'log'), 'utf8')
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x))
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(fs.realpathSync(project)))
  store.run("update threads set provider='claude' where id=?", sid)
  require('./fixtureTrust.ts')(store, fs.realpathSync(project))
  const other = Number(store.create(store.thread(sid).project, 'codex', 'With Codex'))
  store.set('edits:' + other + ':codex', 'edit')
  store.set('active', sid)
  store.db.close()
  const until = async (ready: () => Promise<boolean>) => {
    const end = Date.now() + 15000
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
      SHELL: '/bin/sh',
      BESIDE: '1200',
      COMPACT: '500'
    }
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    const call = bridge(page)
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    const send = async (text: string) => {
      const box = writing(page)
      await box.fill(text)
      await box.press('Enter')
    }
    const idle = () => until(async () => !(await call('state')).running.length)

    await id('access').waitFor()

    // A command goes on after the answer, and its output can be read meanwhile.
    await send('beside')
    await idle()
    await id('sideWork').waitFor()
    await page.locator('.stateMark[data-state="beside"]').first().waitFor()
    await id('sideWork').click()
    await page.locator('.workList .sideName').click()
    await page.locator('.workList .sideOutput', { hasText: 'localhost:3000' }).waitFor()
    await shot('beside-list')
    await page.keyboard.press('Escape')
    await page.locator('.workList').waitFor({ state: 'detached' })

    // When it ends, the agent goes on by itself.
    await page.locator('[data-event="woke"]').waitFor()
    await page.locator('.entry.assistant', { hasText: 'the work is done' }).waitFor()
    await idle()
    await page.locator('.sideLine[data-state="done"]').waitFor()
    assert.equal(await id('sideWork').count(), 0)
    await shot('beside-woke')

    // A server runs until the person ends it.
    await send('serve')
    await idle()
    const pid = log().findLast((x) => x.pid).pid
    await page.locator('.sideLine[data-state="running"]').hover()
    await page.locator('.sideLine[data-state="running"] [data-id=endTask]').click()
    await page.locator('.sideLine[data-state="stopped"]').waitFor()

    // A subagent has its own record, and the conversation keeps one line of it.
    await send('team')
    await page.locator('.sideLine [data-id=openAgent]').nth(1).waitFor()
    await page.locator('.sideLine small', { hasText: 'src/search.ts' }).first().waitFor()
    await shot('beside-agents')
    await page.locator('.sideLine [data-id=openAgent]').first().click()
    const sheet = page.locator('.agentSheet')
    await sheet.locator('.steps').first().waitFor()
    await shot('beside-sheet')
    await page.mouse.click(20, 400)
    assert.equal(await sheet.count(), 1)
    await sheet.press('Alt+ArrowDown')
    await sheet.getByText('2/2').waitFor()
    await id('endAgent').click()
    await id('acceptDecision').click()
    await until(async () => (await call('state')).beside.at(-1)!.state === 'stopped')
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    await idle()

    // Something added on the way moves from the queue into the conversation when it is read.
    await send('chew')
    await page.locator('.entry.assistant', { hasText: 'chewing' }).waitFor()
    await until(async () => (await call('state')).steers)
    const box = writing(page)
    await box.fill('Leave the tests alone')
    await box.press('ControlOrMeta+Enter')
    await page.locator('.queued[data-told="true"]').waitFor()
    await box.fill('Then write the notes')
    await box.press('Enter')
    await page.locator('.queued').nth(1).waitFor()
    await shot('added-told')
    await id('stop').click()
    await page.locator('.heldBar').waitFor()
    await shot('added-held')
    await id('release').click()
    await page.locator('.heldBar').waitFor({ state: 'detached' })
    await idle()
    await send('long')
    await page.locator('.entry.assistant', { hasText: 'I will build it.' }).waitFor()
    await until(async () => (await call('state')).steers)
    await box.fill('Leave the tests alone')
    await box.press('ControlOrMeta+Enter')
    await page.locator('.addedMark').waitFor()
    await page.locator('.entry.assistant', { hasText: 'Heard: Leave the tests alone' }).waitFor()
    await idle()
    await shot('added-read')

    // The ring fills up, warns, and a summary empties it.
    await send('brim')
    await idle()
    await page.locator('.room[data-level="low"]').waitFor()
    await id('room').click()
    await page.locator('.roomCard').getByText('残りが少なくなっています').waitFor()
    await shot('room-low')
    await page.keyboard.press('Escape')
    await page.locator('.roomCard').waitFor({ state: 'detached' })
    await id('room').click()
    await id('shorten').click()
    await page.getByText('会話を要約しています').first().waitFor()
    await page.locator('[data-event="compacted"]').waitFor()
    await page.locator('.room[data-level="fine"]').waitFor()
    await idle()
    await shot('room-shortened')

    // Codex works the same way: it asks, tells how full it is, and hands work to others.
    await page.getByText('With Codex').first().click()
    await page.locator('[data-id="modelPicker"]', { hasText: 'Codex' }).waitFor()
    await send('run')
    await page.getByText('npm test').first().waitFor()
    await shot('codex-ask')
    await id('allowInChat').click()
    await idle()
    await page.locator('.entry.assistant', { hasText: 'after accept' }).waitFor()
    await send('team')
    await page.locator('.sideLine[data-state="done"]', { hasText: 'reader' }).waitFor()
    await idle()
    await send('brim')
    await page.locator('.room[data-level="low"]').waitFor()
    await id('room').click()
    await page.locator('.roomCard').getByText('使った分').waitFor()
    await shot('codex-room')
    await id('shorten').click()
    await page.locator('[data-event="compacted"]').waitFor()
    await idle()

    // Closing the window ends what is left.
    assert.doesNotThrow(() => process.kill(pid, 0))
    await app.close()
    const alive = () => {
      try {
        return process.kill(pid, 0)
      } catch {
        return false
      }
    }
    await until(async () => !alive())
    console.log('Background commands, subagents and own turns OK')
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
