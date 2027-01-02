const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
/** What the row of tabs shows, and two panes above each other. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'strip-')))
  const project = path.join(home, 'Orbit')
  const bin = path.join(home, 'bin')
  fs.mkdirSync(project)
  const names = ['hours', 'rules', 'plan', 'notes', 'steps', 'rooms', 'members', 'export', 'summary']
  for (const name of names) fs.writeFileSync(path.join(project, name + '.md'), '# ' + name + '\n')
  claudeDouble(bin)
  for (const day of ['05', '16'])
    fs.writeFileSync(path.join(project, `a-long-name-of-a-budget-for-the-year-202609${day}.md`), '# Budget\n')
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  store.run("update threads set provider='claude',title='Hours' where id=?", sid)
  store.set('edits:' + sid + ':claude', 'edit')
  require('./fixtureTrust.ts')(store, project)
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
    return {
      app,
      page,
      call: bridge(page),
      id: (v: string) => page.locator(`[data-id="${v}"]:visible`).first()
    }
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
  const run = () => now.page.locator('.tabRun').first()
  const chip = (name: string) => now.page.locator('.tabChip', { hasText: name }).first()
  const groups = () => now.page.locator('.tabGroup')
  const pick = (what: string) => now.page.locator(`.menu [data-id="${what}"]`).click()
  const edges = () =>
    run().evaluate((x) => ['--before', '--after'].map((k) => parseFloat(x.style.getPropertyValue(k))))
  const box = async (n: number) => (await groups().nth(n).boundingBox())!
  const near = (a: number, b: number) => Math.abs(a - b) < 4
  try {
    await now.page.locator('button[data-mode=development]').click()
    // The two that are opened most often stand next to the plus.
    if (!(await now.page.locator('.explorer').count())) await now.id('files').click()
    await now.page.locator('.fileRow[title="hours.md"]').click()
    await chip('hours.md').waitFor()
    // The list stands to the right of what is open, and its left edge is pulled.
    const tree = now.page.locator('.treeDrawer')
    const beside = async () => [(await box(0)).x + (await box(0)).width, (await tree.boundingBox())!.x]
    const [end, begin] = await beside()
    assert.ok(Math.abs(end - begin) < 2, end + ' and ' + begin)
    const old = (await tree.boundingBox())!
    await now.page.mouse.move(old.x, old.y + 300)
    await now.page.mouse.down()
    await now.page.mouse.move(old.x - 50, old.y + 300, { steps: 4 })
    await now.page.mouse.up()
    assert.ok(near((await tree.boundingBox())!.width, old.width + 50))
    // Names that differ only at their end can be told apart.
    const ends = await now.page
      .locator('.fileRow[title^="a-long-name"] .wholeName > :last-child')
      .evaluateAll((list) =>
        list.map((x) => [
          x.textContent,
          x.getBoundingClientRect().right <= x.closest('.fileRow')!.getBoundingClientRect().right
        ])
      )
    assert.deepEqual(ends, [
      ['-20260905.md', true],
      ['-20260916.md', true]
    ])
    await shot('strip-tree')
    await now.id('treeToggle').click()
    await now.id('addShell').click()
    await now.page.locator('.workArea .xterm.focus').waitFor()
    await now.id('addBoard').click()
    await until(async () => (await now.page.locator('.tabChip').count()) === 3, 'the canvas')
    assert.deepEqual(await edges(), [0, 0])

    // A name somebody gave is marked, and what it really is stays in the tip.
    await chip('端末 1').locator('[role=tab]').dblclick()
    const field = now.page.locator('.tabChip input')
    assert.ok((await field.boundingBox())!.width > 190)
    await field.fill('サーバー')
    await field.press('Enter')
    const named = chip('サーバー').locator('.clip')
    assert.equal(await named.getAttribute('data-named'), 'true')
    assert.match(await named.evaluate((x) => getComputedStyle(x).textDecorationLine), /underline/)
    assert.equal(await chip('サーバー').locator('[role=tab]').getAttribute('title'), 'サーバー · 端末 1')
    assert.equal(await chip('hours.md').locator('[data-named]').count(), 0)
    await chip('hours.md').click({ button: 'right' })
    await now.page.locator('.menu button', { hasText: '固定' }).click()
    assert.equal((await now.page.locator('.tabChip.pinned').boundingBox())!.width, 34)

    // An agent at work in a terminal turns a ring on its tab, whichever tab is open.
    await now.call('terminal', { sid, pane: 5, agent: 'claude', accepted: true })
    await now.id('addTab').click()
    await now.page.locator('.menu button', { hasText: 'Claude Code 6' }).click()
    const agent = chip('Claude Code 6')
    await agent.waitFor()
    assert.equal(await agent.locator('.siteLoads').count(), 0)
    await until(
      async () =>
        (await now.call('terminal', { sid, pane: 5, agent: 'claude', accepted: true })).includes('›'),
      'the agent'
    )
    await now.call('input', { sid, pane: 5, value: 'take long\r' })
    await agent.locator('.siteLoads').waitFor()
    await chip('サーバー').locator('[role=tab]').click()
    await agent.locator('.siteLoads').waitFor()
    await shot('strip-names')
    await now.call('input', { sid, pane: 5, value: '\x03' })
    await agent.locator('.siteLoads').waitFor({ state: 'detached' })

    // More tabs than there is room: the edge with more behind it fades, and the buttons stay.
    await now.id('treeToggle').click()
    for (const name of names.slice(1)) {
      await now.page.locator(`.fileRow[title="${name}.md"]`).click()
      await chip(name + '.md').waitFor()
    }
    await now.id('treeToggle').click()
    await until(async () => (await edges())[0] === 28, 'more on the left')
    await shot('strip-more')
    await run().evaluate((x) => (x.scrollLeft = 60))
    await until(async () => (await edges()).every((x) => x === 28), 'more on both sides')
    await run().evaluate((x) => (x.scrollLeft = 9))
    await until(async () => (await edges())[0] === 9, 'only a little')
    await run().hover()
    await now.page.mouse.wheel(0, 2000)
    await until(async () => (await edges())[1] === 0, 'the end')
    for (const what of ['addTab', 'addShell', 'addBoard', 'tabList', 'closeArea'])
      assert.ok(
        await now.id(what).evaluate((el) => {
          const b = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))
        }),
        what
      )

    // Dragged below, a tab gets a pane there. The buttons for the whole area stay at the top.
    const whole = await box(0)
    const from = (await chip('summary.md').boundingBox())!
    await now.page.mouse.move(from.x + 40, from.y + 12)
    await now.page.mouse.down()
    await now.page.mouse.move(whole.x + whole.width / 2, whole.y + 300, { steps: 4 })
    await now.page.locator('.splitTarget[data-way=column]').waitFor()
    await now.page.mouse.move(whole.x + whole.width / 2, whole.y + whole.height - 80, { steps: 4 })
    await now.page.locator('.splitTarget[data-way=column][data-on=true]').waitFor()
    await shot('strip-target')
    await now.page.mouse.up()
    await until(async () => (await groups().count()) === 2, 'two panes')
    assert.ok(near((await box(0)).height, whole.height / 2) && near((await box(1)).width, whole.width))
    assert.ok((await now.id('closeArea').boundingBox())!.y < whole.y + 40)
    assert.match(await groups().nth(1).innerText(), /summary/)
    const handle = now.page.locator('.splitHandle')
    const at = (await handle.boundingBox())!
    await now.page.mouse.move(at.x + 100, at.y + 3)
    await now.page.mouse.down()
    await now.page.mouse.move(at.x + 100, whole.y + whole.height * 0.7, { steps: 4 })
    await now.page.mouse.up()
    await until(async () => near((await box(0)).height, whole.height * 0.7), 'more above')
    await handle.focus()
    await now.page.keyboard.press('ArrowUp')
    await until(async () => near((await box(0)).height, whole.height * 0.65), 'a little less')
    await now.page.mouse.move(5, 5)
    await shot('strip-below')

    // It is the same after a restart, and can stand beside the other one instead.
    await now.app.close()
    now = await start()
    await until(async () => (await groups().count()) === 2, 'two panes again')
    assert.ok(near((await box(0)).height, whole.height * 0.65))
    await chip('summary.md').click({ button: 'right' })
    await pick('turnArea')
    await until(async () => near((await box(1)).height, whole.height), 'beside')
    await chip('summary.md').click({ button: 'right' })
    await pick('splitTab')
    await until(async () => (await groups().count()) === 1, 'one pane')
    await chip('summary.md').click({ button: 'right' })
    await pick('splitTabDown')
    await until(async () => (await groups().count()) === 2, 'below by the menu')
    assert.ok((await box(1)).y > (await box(0)).y)
  } finally {
    await now.app.close().catch(() => undefined)
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
