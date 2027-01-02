const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
const mac = process.platform === 'darwin'
const keys = {
  right: mac ? 'Meta+d' : 'Control+Shift+D',
  down: mac ? 'Meta+Shift+d' : 'Alt+Shift+D',
  big: mac ? 'Meta+Shift+Enter' : 'Alt+Shift+Enter',
  next: mac ? 'Meta+]' : 'Alt+Shift+]',
  to: (side: string) => (mac ? 'Meta+Alt+Arrow' : 'Control+Alt+Shift+Arrow') + side
}
/** Several terminals in one tab, and next to the CLI of a conversation. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'split-')))
  const project = path.join(home, 'Orbit')
  const bin = path.join(home, 'bin')
  fs.mkdirSync(project)
  claudeDouble(bin)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  store.run("update threads set provider='claude',title='Hours' where id=?", sid)
  store.set('edits:' + sid + ':claude', 'edit')
  require('./fixtureTrust.ts')(store, project)
  const other = Number(store.create(store.thread(sid).project, 'claude', 'Export as CSV'))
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
        CLAUDE_CONFIG_DIR: home + '/claude',
        SHELL: '/bin/sh',
        PS1: '$ '
      }
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => {
      throw error
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    return { app, page, call: bridge(page), id: (v: string) => page.locator(`[data-id="${v}"]`).first() }
  }
  let now = await start()
  const until = async (ready: () => unknown, what: string) => {
    const end = Date.now() + 12000
    while (!(await ready())) {
      assert.ok(Date.now() < end, 'Too long: ' + what)
      await new Promise((ok) => setTimeout(ok, 25))
    }
  }
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(now.page, path.join(process.env.SCENE_DIR, name + '.png'))
    assert.ok(await now.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const area = () => now.page.locator('.workArea .splitTerminals:not([hidden])')
  const pane = (n: number, inside = area()) => inside.locator(`.splitPane[data-pane="${n}"]`)
  const count = () => area().locator('.splitPane').count()
  const shows = (n: number, text: string, inside = area()) =>
    until(async () => (await pane(n, inside).locator('.xterm-rows').innerText()).includes(text), text)
  const type = (n: number, value: string) => now.call('input', { sid, pane: n, value: value + '\r' })
  const chosen = async () =>
    Number(await area().locator('.splitPane[data-chosen=true]').getAttribute('data-pane'))
  const box = async (n: number, inside = area()) => (await pane(n, inside).boundingBox())!
  const near = (a: number, b: number) => Math.abs(a - b) < 4
  const press = (key: string) => now.page.keyboard.press(key)
  /** A narrow pane has only some of the buttons. Its menu always has all of them. */
  const tool = async (n: number, name: string) => {
    await pane(n).hover()
    const button = pane(n).locator(`.splitTools [data-id=${name}]`)
    if (await button.isVisible()) return button.click()
    await pane(n).locator('[data-id=terminalMenu]').click()
    await now.page.locator(`.menu [data-id=${name}]`).click()
  }
  const confirm = async () => {
    await now.page.locator('dialog[open] button.primary, dialog[open] button.danger').last().click()
    await now.page.locator('dialog[open]').waitFor({ state: 'detached' })
  }
  try {
    await now.page.locator('button[data-mode=development]').click()
    await now.id('terminal').click()
    await pane(0).locator('.xterm.focus').waitFor()
    await type(0, (process.platform === 'win32' ? '$mark="stays"' : 'mark=stays') + '; echo first-$mark')
    await shows(0, 'first-stays')
    const whole = await box(0)

    // Beside it and below it, by the keys people know. The keyboard follows, and nothing begins again.
    await press(keys.right)
    await pane(1).locator('.xterm.focus').waitFor()
    assert.ok(
      near((await box(0)).width, whole.width / 2) && near((await box(1)).x, whole.x + whole.width / 2)
    )
    await press(keys.down)
    await pane(2).locator('.xterm.focus').waitFor()
    await type(0, 'echo again-$mark')
    await shows(0, 'again-stays')
    assert.equal(await now.page.locator('.workArea [role=tab]').count(), 1)
    await type(1, 'echo in-the-second')
    await type(2, 'echo in-the-third')
    await shows(2, 'in-the-third')
    // The keys that go to a neighbour. Where there is nobody, they stay in the shell.
    await press(keys.to('Left'))
    await pane(0).locator('.xterm.focus').waitFor()
    await press(keys.to('Left'))
    assert.equal(await chosen(), 0)
    await press(keys.next)
    await pane(1).locator('.xterm.focus').waitFor()
    await now.page.mouse.move(5, 5)
    await shot('split-three')

    // The bars: with the mouse, with the keys, and back to the half.
    const bars = area().locator('.paneHandle')
    const upright = area().locator('.paneHandle:not([data-lying])')
    const at = (await upright.boundingBox())!
    await now.page.mouse.move(at.x + 3, at.y + 200)
    await now.page.mouse.down()
    await now.page.mouse.move(whole.x + whole.width * 0.3, at.y + 210, { steps: 4 })
    await now.page.mouse.up()
    assert.ok(near((await box(0)).width, whole.width * 0.3))
    await upright.focus()
    await press('ArrowRight')
    await until(async () => near((await box(0)).width, whole.width * 0.35), 'five parts more')
    await area().locator('.paneHandle[data-lying]').focus()
    await press('ArrowUp')
    await until(async () => near((await box(1)).height, whole.height * 0.45), 'less above')
    // Everyone the same, and as it was before.
    await tool(0, 'paneEven')
    await until(async () => near((await box(0)).width, whole.width / 2), 'the same')
    await tool(0, 'paneEven')
    await until(async () => near((await box(0)).width, whole.width * 0.35), 'as before')
    await upright.dblclick({ position: { x: 3, y: 300 } })
    await until(async () => near((await box(0)).width, whole.width / 2), 'the half')

    // One of them covers the others for a while. The next one can be read the same way.
    await pane(0).locator('.xterm-screen').click()
    await press(keys.big)
    await until(async () => near((await box(0)).width, whole.width), 'the whole room')
    assert.equal(await area().locator('.splitPane:visible').count(), 1)
    assert.equal(await bars.count(), 0)
    await pane(0).hover()
    // Whatever takes the focus, the words stay where they are.
    assert.ok(
      await pane(0).evaluate((x) =>
        [x, ...x.querySelectorAll('.terminalPane, .terminalScreen')].every((y) => !y.scrollTop)
      )
    )
    await shot('split-big')
    await press(keys.next)
    await pane(1).locator('.xterm.focus').waitFor()
    assert.match(await pane(1).locator('.paneCount').innerText(), /2 \/ 3/)
    await press(keys.big)
    await until(async () => (await area().locator('.splitPane:visible').count()) === 3, 'all of them')

    // Taken by its handle, one goes to another side. Its shell does not notice.
    await pane(0).hover()
    const grip = (await pane(0).locator('[data-id=paneGrip]').boundingBox())!
    const goal = await box(2)
    await now.page.mouse.move(grip.x + 6, grip.y + 6)
    await now.page.mouse.down()
    await now.page.mouse.move(goal.x + goal.width / 2, goal.y + goal.height / 2, { steps: 4 })
    await now.page.mouse.move(goal.x + goal.width / 2, goal.y + goal.height - 20, { steps: 4 })
    await pane(2).locator('.paneTarget[data-side=down]').waitFor()
    await shot('split-move')
    await now.page.mouse.up()
    await until(async () => near((await box(0)).width, whole.width), 'its new place')
    assert.ok((await box(0)).y > (await box(2)).y)
    await type(0, 'echo moved-$mark')
    await shows(0, 'moved-stays')

    // A shell that ends leaves, and so does one that is closed. Both give their room away.
    await new Promise((ok) => setTimeout(ok, 1600))
    await type(1, 'exit')
    await until(async () => (await count()) === 2, 'one less')
    await tool(2, 'paneClose')
    await confirm()
    await until(async () => (await area().getAttribute('data-many')) === 'false', 'only one')
    assert.ok(near((await box(0)).height, whole.height))
    await until(async () => (await now.call('terminals')).length === 1, 'its program as well')

    // Four at once, from the menu. One of them gets its own tab.
    await pane(0).hover()
    await pane(0).locator('[data-id=terminalMenu]').click()
    await now.page.locator('.menu [data-id=splitFour]').click()
    await until(async () => (await count()) === 4, 'four')
    await until(async () => (await now.call('terminals')).length === 4, 'four programs')
    for (const n of [0, 1, 2, 3]) await pane(n).locator('.xterm').waitFor()
    await now.page.mouse.move(5, 5)
    await shot('split-four')
    await pane(3).hover()
    await pane(3).locator('[data-id=terminalMenu]').click()
    await shot('split-menu')
    await now.page.locator('.menu [data-id=paneTab]').click()
    await until(async () => (await now.page.locator('.workArea [role=tab]').count()) === 2, 'two tabs')
    await area().locator('.splitPane[data-pane="3"] .xterm.focus').waitFor()
    await now.page.locator('.workArea [role=tab]').first().click()
    await until(async () => (await count()) === 3, 'three are left')

    // How far the others step back is one's own choice.
    const veil = () =>
      pane(1)
        .locator('.terminalPane')
        .evaluate((x) => getComputedStyle(x, '::after').opacity)
    await pane(0).locator('.xterm-screen').click()
    assert.equal(await veil(), '0.35')
    await now.id('settings').click()
    await now.id('termDim').fill('0')
    await press('Escape')
    await until(async () => (await veil()) === '0', 'no veil')

    // After a restart the frames are there again, with new shells in them.
    await now.app.close()
    now = await start()
    await area().waitFor()
    await until(async () => (await count()) === 3, 'three again')
    await until(
      async () => (await now.call('terminals')).length === 4,
      'new programs, also behind the other tab'
    )

    // Next to the CLI of the conversation the same is possible.
    const own = () => now.page.locator('.ownScreen')
    await now.id('ownScreen').click()
    await shows(64, '›', own())
    await now.id('own-splitRight').click()
    const beside = own().locator('.splitPane:not([data-pane="64"])')
    await beside.locator('.xterm.focus').waitFor()
    const number = Number(await beside.getAttribute('data-pane'))
    await now.call('input', { sid, pane: number, value: 'echo beside-the-cli\r' })
    await shows(number, 'beside-the-cli', own())
    await shot('split-own')
    // Another conversation, and back. Both are still there.
    await now.page.locator('.session .rowMain', { hasText: 'Export as CSV' }).click()
    await now.page.locator('.composer').waitFor()
    await now.page.locator('.session .rowMain', { hasText: 'Hours' }).click()
    await shows(number, 'beside-the-cli', own())
    // The CLI ends by itself. The other terminal is not taken away with it.
    await new Promise((ok) => setTimeout(ok, 1600))
    await now.call('input', { sid, pane: 64, value: 'Look here\r' })
    await shows(64, 'In the screen: Look here', own())
    await now.call('input', { sid, pane: 64, value: '/exit\r' })
    await now.id('ownAgain').waitFor()
    await until(async () => (await own().locator('.splitPane').count()) === 1, 'only the shell')
    const [edge, back] = [(await own().boundingBox())!, (await now.id('ownBack').boundingBox())!]
    assert.ok(back.x + back.width <= edge.x + edge.width)
    await shot('split-over')
    await now.id('ownAgain').click()
    await shows(64, '›', own())
    assert.equal(await own().locator('.splitPane').count(), 2)
    // Going back says what ends with it.
    await now.id('ownBack').click()
    assert.match(await now.page.locator('dialog[open]').innerText(), /並べた端末 1 枚も終わります/)
    await confirm()
    await now.page.locator('.composer').waitFor()
    await until(async () => !(await now.call('terminals')).some((x) => x.pane === number), 'the shell ends')
    assert.ok((await now.call('state')).messages.some((m) => m.body === 'In the screen: Look here'))
    assert.ok(other)
  } finally {
    await now.app.close().catch(() => undefined)
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
