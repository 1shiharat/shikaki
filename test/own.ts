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
const known = '11111111-1111-4111-8111-111111111111'
/** A conversation goes on in the screen of its own agent, and comes back with what was said there. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'own-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  fs.writeFileSync(path.join(project, 'hours.js'), 'export const hours = minutes => minutes / 60\n')
  claudeDouble(bin)
  codexDouble(bin)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  store.run("update threads set provider='claude',title='Rounding of the hours' where id=?", sid)
  store.set('edits:' + sid + ':claude', 'edit')
  require('./fixtureTrust.ts')(store, project)
  const other = Number(store.create(store.thread(sid).project, 'codex', 'Export as CSV'))
  store.set('active', sid)
  store.db.close()
  const start = async () => {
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
        CLAUDE_CONFIG_DIR: home + '/claude',
        CODEX_HOME: home + '/codex',
        SESSION: known,
        THREAD: known
      }
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    return { app, page, call: bridge(page), id: (v: string) => page.locator(`[data-id="${v}"]`).first() }
  }
  let now = await start()
  const until = async (ready: () => unknown, what: string) => {
    const end = Date.now() + 15000
    while (!(await ready())) {
      assert.ok(Date.now() < end, 'Too long: ' + what)
      await new Promise((ok) => setTimeout(ok, 30))
    }
  }
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(now.page, path.join(process.env.SCENE_DIR, name + '.png'))
    assert.ok(await now.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const row = (title: string) => now.page.locator('.session .rowMain', { hasText: title })
  const ask = () => now.page.locator('dialog[open]')
  const screen = () => now.page.locator('.ownScreen')
  const shows = (text: string) =>
    until(async () => (await screen().locator('.xterm-rows').innerText()).includes(text), text)
  /** The words of the conversation in their order, without steps and buttons. */
  const spoken = async () =>
    (await now.call('state')).messages
      .filter((m) => ['user', 'assistant', 'own'].includes(m.role))
      .map((m) => m.body)
  const send = async (text: string) => {
    const box = writing(now.page)
    await box.fill(text)
    await box.press('Enter')
    await until(async () => (await spoken()).at(-1) === 'ok', text)
    await until(async () => !(await now.call('state')).running.length, text)
  }
  const type = async (text: string) => {
    await screen().locator('.xterm.focus').waitFor()
    await shows('›')
    await now.page.keyboard.type(text)
    await now.page.keyboard.press('Enter')
  }
  try {
    await send('How are hours rounded?')
    await writing(now.page).fill('A draft that stays')
    await now.id('ownScreen').click()
    await screen().waitFor()
    // The screen takes the place of the messages and of the input, and has the keyboard at once.
    assert.equal(await now.page.locator('.composer, .log').count(), 0)
    assert.match(
      await screen().locator('header').innerText(),
      /Claude Code CLI[\s\S]*Orbit[\s\S]*入力を待っています/
    )
    await shows('Going on where you were.')
    await type('Look at the export too')
    await shows('In the screen: Look at the export too')
    await shot('own-screen')

    // Another conversation is open meanwhile. The program goes on, and shows the same when one comes back.
    await row('Export as CSV').click()
    await now.page.locator('.composer').waitFor()
    await now.page.locator('.awayMark').first().waitFor()
    await now.call('input', { sid, pane: 64, value: 'And in the summary\r' })
    await row('Rounding of the hours').click()
    await shows('In the screen: And in the summary')

    // Someone else asks for something. It waits, and that can be seen.
    await now.call('send', { sid, body: 'Then write a test' })

    // Work that goes on is not ended by accident.
    await type('take long')
    await screen().locator('.ownState[data-on=true]').waitFor()
    await screen().locator('.ownNote', { hasText: '1' }).waitFor()
    await now.id('ownBack').click()
    await ask().waitFor()
    assert.match(await ask().innerText(), /いまの作業は止まります/)
    await shot('own-stop')
    await now.page.keyboard.press('Escape')
    await ask().waitFor({ state: 'detached' })
    assert.ok(await screen().isVisible())
    await now.id('ownBack').click()
    await ask().getByRole('button', { name: 'チャットに戻る' }).click()
    await now.page.locator('.composer').waitFor()
    await now.page.locator('.toast', { hasText: '5 件の発言を取り込みました' }).waitFor()
    await until(async () => (await spoken()).at(-1) === 'ok', 'the request that waited')
    assert.deepEqual(await spoken(), [
      'How are hours rounded?',
      'ok',
      'in',
      'Look at the export too',
      'In the screen: Look at the export too',
      'And in the summary',
      'In the screen: And in the summary',
      'take long',
      'out',
      'Then write a test',
      'ok'
    ])
    assert.equal(await writing(now.page).inputValue(), 'A draft that stays')
    await now.page.locator('.eventLine[data-event=own]').first().scrollIntoViewIfNeeded()
    await shot('own-back')

    // Going there again shows the program again, and ending it there leads back as well.
    await now.id('chatMenu').click()
    await now.page.locator('.menu [data-id=ownScreen]').click()
    await screen().waitFor()
    await type('/exit')
    await now.page.locator('.composer').waitFor()
    await now.page.locator('.toast', { hasText: 'CLI で話した分はありません' }).waitFor()

    // One that may only read says first what that means there.
    await row('Export as CSV').click()
    await now.page.locator(`main[data-session="${other}"] .composer`).waitFor()
    await now.call('access', { sid: other, access: 'read' })
    await now.id('ownScreen').click()
    await ask().waitFor()
    assert.match(await ask().innerText(), /読むだけ/)
    await shot('own-read')
    await ask().getByRole('button', { name: '開く' }).click()
    await screen().waitFor()
    await type('Only look')
    await shows('In the screen: Only look')

    // The app ends while the program is open. What was said there is in the chat afterwards.
    await now.app.close()
    now = await start()
    await now.page.locator('.composer').waitFor()
    await until(async () => (await spoken()).includes('In the screen: Only look'), 'what was said before')
    assert.deepEqual(await spoken(), ['in', 'Only look', 'In the screen: Only look', 'out'])
    assert.ok((await now.call('state')).t!.remote)

    // A program that cannot begin says why, in its own words.
    fs.writeFileSync(path.join(bin, 'refuse'), '')
    await now.id('ownScreen').click()
    await ask().getByRole('button', { name: '開く' }).click()
    await now.page.locator('.toast', { hasText: 'Not signed in' }).waitFor()
    await shot('own-trouble')
  } catch (e) {
    await picture(now.page, path.join(require('node:os').tmpdir(), 'own-failed.png')).catch(() => undefined)
    throw e
  } finally {
    await now.app.close().catch(() => undefined)
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
