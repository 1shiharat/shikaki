const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
type Item = Electron.MenuItemConstructorOptions
type Seen = {
  menus: Item[][]
  keys: Map<string, () => void>
  refuse: string
  awake: Set<number>
  ever: number
}

/** What the app does outside of its window. The key and the picture of the screen are played, never taken. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'outside-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  const other = path.join(home, 'Lantern')
  for (const x of [project, other]) fs.mkdirSync(x)
  fs.writeFileSync(path.join(project, 'notes.txt'), 'start')
  claudeDouble(bin)
  // Stands in for the tool of the system. It writes what the file next to it holds, or nothing.
  const tool = path.join(home, 'capture')
  const shotFile = path.join(home, 'shot.png')
  fs.writeFileSync(
    tool,
    `#!/bin/sh\necho "$@" >> "${home}/captures"\nfor last; do :; done\n[ -f "${home}/refused" ] && exit 1\n[ -f "${shotFile}" ] && cp "${shotFile}" "$last"\nexit 0\n`,
    { mode: 0o755 }
  )
  const log = () =>
    fs.existsSync(path.join(bin, 'log'))
      ? fs
          .readFileSync(path.join(bin, 'log'), 'utf8')
          .trim()
          .split('\n')
          .map((x) => JSON.parse(x))
      : []
  const s = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  require('./fixtureTrust.ts')(s, project)
  require('./fixtureTrust.ts')(s, other)
  s.project(other)
  const { project: number } = s.thread(s.project(project))
  const sid: number = s.create(number, 'claude', '時間の集計を直す')
  s.add(sid, 'user', '端数の丸めを直したい')
  s.add(sid, 'assistant', '半時間に丸めるようにしました。', 'claude')
  s.set('active', sid)
  s.set('guide', { mode: 'solo' })
  s.db.close()
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: {
      ...process.env,
      LANG: 'ja_JP.UTF-8',
      HOME: home,
      CLAUDE_CONFIG_DIR: path.join(home, 'claude'),
      SHIKAKI_HOME: home,
      SHIKAKI_TEST_AI: '1',
      SHIKAKI_CLI_PATH: bin,
      SHIKAKI_DISABLE_LOCAL_MODEL: '1',
      SHIKAKI_TEST_CAPTURE: tool,
      SHELL: '/bin/sh'
    }
  })
  let ended = false
  const trouble = (e: unknown) => {
    console.error(e)
    throw e
  }
  try {
    const page = await app.firstWindow()
    await writing(page).waitFor()
    await app.evaluate(({ Menu, globalShortcut, powerSaveBlocker }) => {
      const seen: Seen = { menus: [], keys: new Map(), refuse: '', awake: new Set(), ever: 0 }
      Object.assign(globalThis, { seen })
      const build = Menu.buildFromTemplate.bind(Menu)
      Menu.buildFromTemplate = (list) => {
        seen.menus.push(list as Item[])
        return build(list)
      }
      globalShortcut.register = (key: string, fn: () => void) => {
        if (key === seen.refuse) return false
        seen.keys.set(key, fn)
        return true
      }
      globalShortcut.unregister = (key: string) => void seen.keys.delete(key)
      powerSaveBlocker.start = (kind) => {
        if (kind !== 'prevent-app-suspension') throw Error(kind)
        seen.awake.add(++seen.ever)
        return seen.ever
      }
      powerSaveBlocker.stop = (id) => seen.awake.delete(id)
    })
    await page.reload()
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => {
      throw error
    })
    const id = (value: string) => page.locator(`[data-id="${value}"]:visible`).first()
    const until = async <T>(read: () => T | Promise<T>, right: (value: T) => boolean, what: string) => {
      let last: T | undefined
      for (let i = 0; i < 120; i++) {
        last = await read()
        if (right(last)) return last
        await new Promise((ok) => setTimeout(ok, 60))
      }
      throw Error(what + ': ' + JSON.stringify(last))
    }
    const shot = async (at: import('playwright').Page, name: string) => {
      if (process.env.SCENE_DIR) await picture(at, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await at.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    const input = writing(page)
    await input.waitFor()
    /** The labels of the newest menu that has this item, and the way to press it. */
    const menu = (has: string) =>
      app.evaluate((_, has) => {
        const { menus } = (globalThis as unknown as { seen: Seen }).seen
        const flat = (list: Item[]): Item[] =>
          list.flatMap((x) => [x, ...(Array.isArray(x.submenu) ? flat(x.submenu) : [])])
        // The parts of the menu are built one by one as well. Only the whole one consists of nothing but parts.
        const found = menus.findLast(
          (x) =>
            flat(x).some((y) => y.id === has) &&
            ((x.length > 0 && x.every((y) => y.submenu)) || x.at(-1)?.id === 'quit')
        )
        return (
          found && flat(found).map((x) => ({ id: x.id, label: x.label, role: x.role, key: x.accelerator }))
        )
      }, has)
    const press = (what: string, tray = false) =>
      app.evaluate(
        (_, [what, tray]) => {
          const { menus } = (globalThis as unknown as { seen: Seen }).seen
          const flat = (list: Item[]): Item[] =>
            list.flatMap((x) => [x, ...(Array.isArray(x.submenu) ? flat(x.submenu) : [])])
          const mine = menus.findLast((x) =>
            tray ? x.at(-1)?.id === 'quit' : x.length > 0 && x.every((y) => y.submenu)
          )
          const item = flat(mine!).find((x) => x.id === what)
          ;(item!.click as () => void)()
        },
        [what, tray] as const
      )
    const visible = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((x) => /index\.html$/.test(x.webContents.getURL()))
          ?.isVisible()
      )

    // The menu speaks the language of the person, keeps the usual keys for editing, and shows the chosen ones.
    const top = (await until(
      () => menu('files'),
      (x) => !!x,
      'menu'
    ))!
    const roles = top.map((x) => x.role).filter(Boolean)
    for (const role of ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'minimize', 'quit'])
      assert.ok(roles.includes(role as Item['role']), role)
    assert.ok(top.some((x) => x.label === '編集'))
    assert.equal(top.find((x) => x.id === 'files')!.key, 'CommandOrControl+E')
    assert.equal(top.filter((x) => x.label?.includes('{')).length, 0)
    // No key belongs to two things.
    const used = top.flatMap((x) => x.key ?? [])
    assert.equal(new Set(used).size, used.length)
    await press('files')
    await page.locator('.explorer').waitFor()
    await press('palette')
    await page.locator('dialog[open]').waitFor()
    // A dialog waits for its own answer.
    await press('library')
    await page.waitForTimeout(200)
    assert.equal(await page.locator('dialog[open]').count(), 1)
    await page.keyboard.press('Escape')
    await press('update')
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    await page.keyboard.press('Escape')
    await press('new')
    await until(
      () => page.locator('.entry').count(),
      (n) => n === 0,
      'a new conversation'
    )
    await page.evaluate((sid) => window.shikaki.call('select', { sid }), sid)
    await page.reload()
    await page.locator('.entry').first().waitFor()

    // Without the mark next to the clock, closing leaves, as before. With it the window only goes away.
    await page.keyboard.press('ControlOrMeta+,')
    const choice = (name: string) => page.getByRole('switch', { name })
    const tray = process.platform === 'darwin' ? 'メニューバーに置く' : '通知領域に置く'
    assert.equal(await choice(tray).isChecked(), false)
    assert.equal(await choice('作業中はスリープさせない').isChecked(), false)
    await choice(tray).scrollIntoViewIfNeeded()
    await shot(page, 'outside-settings')
    await choice(tray).click()
    await choice('作業中はスリープさせない').click()
    await until(
      () => menu('quit'),
      (x) => !!x,
      'the menu next to the clock'
    )
    await page.keyboard.press('Escape')
    const close = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((x) => /index\.html$/.test(x.webContents.getURL()))!
          .close()
      )
    await close()
    await until(visible, (x) => x === false, 'only put away')
    // Work goes on, is counted, and keeps the computer awake until it ends.
    const awake = () => app.evaluate(() => (globalThis as unknown as { seen: Seen }).seen.awake.size)
    assert.equal(await awake(), 0)
    await page.evaluate((sid) => window.shikaki.call('send', { sid, body: 'chew' }), sid)
    await until(awake, (n) => n === 1, 'awake while working')
    await until(
      () => menu('working'),
      (x) => !!x?.some((y) => y.label === '1 件の会話で作業中'),
      'counted'
    )
    await page.evaluate((sid) => window.shikaki.call('stop', { sid }), sid)
    await until(awake, (n) => n === 0, 'asleep again after a stop')
    await page.evaluate((sid) => window.shikaki.call('send', { sid, body: 'who' }), sid)
    await until(
      () => app.evaluate(() => (globalThis as unknown as { seen: Seen }).seen.ever),
      (n) => n === 2,
      'again'
    )
    await until(awake, (n) => n === 0, 'asleep again after the answer')
    await press('openApp', true)
    await until(visible, (x) => x === true, 'back again')

    // The key for the small window. One without a modifier would take a letter from everybody.
    await page.keyboard.press('ControlOrMeta+,')
    await page.getByRole('button', { name: 'ショートカット', exact: true }).click()
    const record = id('quickKey')
    await record.scrollIntoViewIfNeeded()
    assert.equal(await app.evaluate(() => (globalThis as unknown as { seen: Seen }).seen.keys.size), 0)
    await record.click()
    await page.keyboard.press('j')
    await page.getByText('Alt のどれかと一緒に押してください').waitFor()
    await app.evaluate(() => ((globalThis as unknown as { seen: Seen }).seen.refuse = 'Alt+Shift+Space'))
    await page.keyboard.press('Alt+Shift+Space')
    await page.getByText('ほかのアプリが使っているキーです').waitFor()
    await shot(page, 'outside-key')
    await record.click()
    await page.keyboard.press('Alt+Shift+J')
    const keys = () => app.evaluate(() => [...(globalThis as unknown as { seen: Seen }).seen.keys.keys()])
    await until(keys, (x) => x.join() === 'Alt+Shift+J', 'registered')
    await page.getByText('ほかのアプリが使っているキーです').waitFor({ state: 'detached' })
    await page.keyboard.press('Escape')

    // The key brings the small window. It knows less than the main one.
    const call = () =>
      app.evaluate(() => (globalThis as unknown as { seen: Seen }).seen.keys.values().next().value!())
    const [small] = await Promise.all([app.waitForEvent('window'), call()])
    small.setDefaultTimeout(12000)
    small.on('pageerror', (error) => {
      throw error
    })
    const field = small.locator('textarea')
    await field.waitFor()
    await until(
      () => small.locator('[data-id=folder] option').count(),
      (n) => n === 2,
      'both folders'
    )
    assert.equal(await small.evaluate(() => 'shikaki' in window && typeof window.shikaki.listen), 'function')
    const refused = await small.evaluate(async () => {
      const bridge = (window as unknown as { quick: { ask: (...x: unknown[]) => Promise<unknown> } }).quick
      const tries = [
        ['send', { sid: 1, body: 'x' }],
        ['terminal', {}],
        ['access', { sid: 1, access: 'full' }],
        ['link', { url: 'file:///etc/hosts' }],
        ['create', { project: 1, body: 'x', key: crypto.randomUUID() }, ['data:text/html;base64,eA==']]
      ]
      return Promise.all(
        tries.map((x) =>
          bridge.ask(...x).then(
            (y) => JSON.stringify(y),
            () => 'no'
          )
        )
      )
    })
    assert.deepEqual(refused, ['{"refused":"invalid"}', 'no', 'no', 'no', 'no'])
    // A part of the screen goes along. A changed mind is not an error, and a refusal says what to do.
    await small.locator('[data-id=grab]').click()
    await until(
      () => fs.existsSync(path.join(home, 'captures')),
      (x) => x,
      'asked the system'
    )
    assert.match(fs.readFileSync(path.join(home, 'captures'), 'utf8'), /^-i -x -t png \S+part\.png\n$/)
    await field.waitFor()
    assert.equal(await small.locator('.quickShots button, .toast').count(), 0)
    fs.writeFileSync(path.join(home, 'refused'), '')
    await small.locator('[data-id=grab]').click()
    await small.locator('.toast', { hasText: '画面を撮る許可がありません' }).waitFor()
    fs.rmSync(path.join(home, 'refused'))
    await small.locator('.toast .iconButton').click()
    fs.writeFileSync(shotFile, await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } }))
    await small.locator('[data-id=grab]').click()
    await small.locator('.quickShots img').waitFor()
    await field.fill('この画面の丸めを見て who')
    await shot(small, 'outside-quick')
    // Escape puts it away, and what was written is still there.
    await field.press('Escape')
    const smallSeen = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some(
          (x) => /quick\.html$/.test(x.webContents.getURL()) && x.isVisible()
        )
      )
    await until(smallSeen, (x) => !x, 'put away')
    await call()
    await until(smallSeen, (x) => x, 'here again')
    assert.equal(await field.inputValue(), 'この画面の丸めを見て who')
    const before = log().length
    await field.press('Enter')
    await small.locator('.entry.assistant', { hasText: 'ok' }).waitFor()
    assert.ok(
      log()
        .slice(before)
        .some((x) => /\[image\]/.test(x.text ?? '') && x.text.includes('この画面の丸めを見て')),
      'the picture went along'
    )
    await until(
      () => small.evaluate(() => innerHeight),
      (n) => n > 400,
      'room for the answer'
    )
    await shot(small, 'outside-answer')
    // Going on works right here, permissions included.
    await field.fill('run')
    await field.press('Enter')
    await small.locator('.question').waitFor()
    await shot(small, 'outside-asks')
    await small.locator('.question button', { hasText: '許可' }).first().click()
    await small.locator('.entry.assistant', { hasText: 'after allow' }).waitFor()
    await small.locator('[data-id=goOn]').click()
    await until(smallSeen, (x) => !x, 'handed over')
    await page.locator('.entry.assistant', { hasText: 'after allow' }).waitFor()

    // The same from the input of the main window, which steps aside meanwhile.
    await id('add').click()
    await id('grab').click()
    await page.locator('.attachment img').waitFor()
    assert.equal(await visible(), true)

    // Leaving asks about unsaved work, also when the window was put away. Staying means it can be put away again.
    await press('files')
    if (!(await page.locator('.explorer').isVisible())) await press('files')
    await page.locator('.explorer button[title="notes.txt"]').first().click()
    await page.locator('.editorPane .cm-content').press('End')
    await page.locator('.editorPane .cm-content').pressSequentially('!')
    await page.locator('[role=tab][aria-selected=true] .editedDot').waitFor()
    await close()
    await until(visible, (x) => x === false, 'put away with unsaved work')
    await press('quit', true)
    await id('quitDialog').waitFor()
    assert.equal(await visible(), true)
    await id('cancelQuit').click()
    await close()
    await until(visible, (x) => x === false, 'still only put away')
    await press('quit', true)
    await id('saveQuit').waitFor()
    await Promise.all([app.waitForEvent('close', { timeout: 30000 }), id('saveQuit').click()])
    ended = true
    assert.equal(fs.readFileSync(path.join(project, 'notes.txt'), 'utf8'), 'start!')
    console.log('OUTSIDE OK')
  } catch (e) {
    trouble(e)
  } finally {
    if (!ended) await app.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
