const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
/** Waits for what no locator can say. */
async function until(is: () => unknown) {
  const start = Date.now()
  while (!(await is())) {
    if (Date.now() - start > 12000) throw Error('Timed out waiting for ' + String(is))
    await new Promise((next) => setTimeout(next, 25))
  }
}
/** What a terminal gives to the conversation, how it looks, when it calls, and what stays after a restart. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'shells-')))
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  store.run("update threads set provider='local',title='Hours' where id=?", sid)
  require('./fixtureTrust.ts')(store, project)
  store.set('active', sid)
  store.db.close()
  const start = async () => {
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
        SHELL: '/bin/sh',
        PS1: '$ '
      }
    })
    // Stands in for the key storage of the computer, and still knows its key after a restart.
    await app.evaluate(({ safeStorage }) => {
      const turned = (data: Uint8Array) => Buffer.from(data.map((x) => x ^ 90))
      const stub = {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'test',
        encryptString: (value: string) => turned(Buffer.from(value)),
        decryptString: (data: Buffer) => turned(data).toString()
      }
      for (const [key, value] of Object.entries(stub)) Object.defineProperty(safeStorage, key, { value })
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
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(now.page, path.join(process.env.SCENE_DIR, name + '.png'))
    assert.ok(await now.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const pane = (n: number) => now.page.locator(`.terminalPane[data-owner="${sid}:${n}"]`)
  const type = (value: string, n = 0) => now.call('input', { sid, pane: n, value: value + '\r' })
  /** Lets the shell write something, in the words of the shell that each system has. */
  const print = (text: string) => {
    const codes = (to: (code: number) => string) => text.replace(/[\x00-\x1f]/g, (x) => to(x.charCodeAt(0)))
    return process.platform === 'win32'
      ? type(`[Console]::Write("${codes((x) => `$([char]${x})`)}")`)
      : type(`printf '${codes((x) => '\\0' + x.toString(8).padStart(2, '0'))}'`)
  }
  const shows = (text: string, n = 0) =>
    until(async () => (await pane(n).locator('.xterm-rows').innerText()).includes(text))
  try {
    await now.page.locator('button[data-mode=development]').click()
    await now.id('terminal').click()
    await pane(0).locator('.xterm.focus').waitFor()
    await print('first line\nHours are wrong\nlast line\n')
    await shows('last line')

    // A link opens, whether its address is written there or lies under other words.
    await now.app.evaluate(({ shell }) => {
      const opened: string[] = []
      Object.assign(globalThis, { opened })
      Object.defineProperty(shell, 'openExternal', { value: async (url: string) => void opened.push(url) })
    })
    if (process.platform === 'win32') {
      await type('clear')
      await print(
        '\x1b]8;;https://example.com/under\x1b\\See the terms\x1b]8;;\x1b\\\nhttps://example.com/plain\n'
      )
    } else
      await type(
        "clear; printf '\\033]8;;https://example.com/under\\033\\\\See the terms\\033]8;;\\033\\\\\\nhttps://example.com/plain\\n'"
      )
    for (const [words, address] of [
      ['See the terms', 'https://example.com/under'],
      ['https://example.com/plain', 'https://example.com/plain']
    ]) {
      const line = pane(0)
        .locator('.xterm-rows > div', { hasText: new RegExp('^' + words.replaceAll(' ', '\\s')) })
        .first()
      const at = (await line.boundingBox())!
      await now.page.mouse.move(at.x + 30, at.y + at.height / 2)
      await now.page.mouse.move(at.x + 34, at.y + at.height / 2)
      await now.page.mouse.click(at.x + 34, at.y + at.height / 2, { delay: 40 })
      const asked = now.page.locator('dialog.verify')
      await asked.waitFor()
      assert.ok((await asked.innerText()).includes(address))
      if (words === 'See the terms') await shot('shells-link')
      await asked.locator('[data-id=acceptDecision]').click()
      await until(
        async () =>
          (await now.app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)).at(-1) ===
          address
      )
    }
    await type('clear')
    await print('first line\nHours are wrong\nlast line\n')
    await shows('last line')

    // What the mouse marks is offered to the conversation.
    const row = pane(0)
      .locator('.xterm-rows > div', { hasText: /^Hours are wrong/ })
      .first()
    const box = (await row.boundingBox())!
    await now.page.mouse.move(box.x + 1, box.y + box.height / 2)
    await now.page.mouse.down()
    await now.page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 3 })
    assert.equal(await pane(0).locator('.pickBar').count(), 0)
    await now.page.mouse.move(box.x + 160, box.y + box.height / 2, { steps: 3 })
    await now.page.mouse.up()
    await pane(0).locator('.pickBar').waitFor()
    // The words stand at the edge, and the bar for them is seen whole.
    assert.ok(
      await pane(0)
        .locator('.pickBar')
        .evaluate((bar) => {
          const [inner, outer] = [bar, bar.parentElement!].map((x) => x.getBoundingClientRect())
          return inner.left >= outer.left && inner.right <= outer.right
        })
    )
    await shot('shells-pick')
    await pane(0).locator('[data-id=tellPicked]').click()
    await pane(0).locator('.pickBar').waitFor({ state: 'detached' })
    const draft = writing(now.page)
    assert.match(await draft.inputValue(), /端末 1 の出力です。\n\n```text\nHours are wrong\n```/)
    await draft.fill('')
    await pane(0)
      .locator('.xterm-screen')
      .click({ button: 'right', position: { x: 300, y: 300 } })
    await now.page.locator('.menu [data-id=tellPicked]').waitFor()
    await shot('shells-menu')
    await now.page.keyboard.press('Escape')

    // What a search has found stays marked, at the same place, while the size changes.
    await now.id('terminalMenu').first().click()
    await now.page.locator('.menu [data-id=termFind]').click()
    const field = pane(0).locator('input[type=search]')
    await field.fill('last line')
    const marked = () =>
      pane(0).evaluate((x) => {
        const mark = x.querySelector('.xterm-selection div')?.getBoundingClientRect()
        return [...x.querySelectorAll<HTMLElement>('.xterm-rows > div')].find(
          (row) => mark && Math.abs(row.getBoundingClientRect().top - mark.top) < 3
        )?.innerText
      })
    const answer = async () => /^last line/.test((await marked()) || '')
    // The command itself has the words too. The answer comes after it.
    for (let n = 0; n < 4 && !(await answer()); n++) {
      await field.press('Enter')
      await now.page.waitForTimeout(150)
    }
    await until(answer)
    for (const width of ['55%', '80%', '']) {
      const rows = await pane(0)
        .locator('.xterm-screen')
        .evaluate((x) => x.clientWidth)
      await pane(0)
        .locator('.terminalScreen')
        .evaluate((x, width) => (x.style.maxWidth = width), width)
      await until(
        async () =>
          (await pane(0)
            .locator('.xterm-screen')
            .evaluate((x) => x.clientWidth)) !== rows
      )
      await now.page.waitForTimeout(150)
      await until(answer)
    }
    await field.press('Escape')
    await field.waitFor({ state: 'detached' })

    // Larger text, at once and after a while in the settings.
    const height = () =>
      pane(0)
        .locator('.xterm-rows > div')
        .first()
        .evaluate((x) => x.getBoundingClientRect().height)
    const before = await height()
    await pane(0).locator('.xterm-helper-textarea').focus()
    const key = process.platform === 'darwin' ? 'Meta+' : 'Control+Shift+'
    await now.page.keyboard.press(key + 'Equal')
    await now.page.keyboard.press(key + 'Equal')
    await until(async () => (await height()) > before)
    await now.page.keyboard.press(key + 'Digit0')
    await until(async () => (await height()) === before)
    if (process.platform === 'win32') {
      // The same keys as in the other terminals there.
      await now.app.evaluate(({ clipboard }) => clipboard.writeText('echo by-the-clipboard'))
      await now.page.keyboard.press('Control+v')
      await shows('echo by-the-clipboard')
      await now.page.keyboard.press(key + 'a')
      await now.page.keyboard.press('Control+c')
      const copied = await now.app.evaluate(({ clipboard }) => clipboard.readText())
      assert.match(copied, /Hours are wrong[^]*echo by-the-clipboard/)
      await now.page.keyboard.press('Control+c')
    }
    await now.id('settings').click()
    await now.id('terminalLook').scrollIntoViewIfNeeded()
    await now.id('termSize').fill('16')
    await now.page.locator('[data-cursor=bar]').click()
    // Nothing is kept until the person asks for it.
    assert.equal((await now.call('screens', { sid })).on, false)
    await now.id('keepScreens').click()
    await until(async () => (await now.call('screens', { sid })).on)
    await shot('shells-settings')
    await now.page.keyboard.press('Escape')
    await until(async () => (await height()) > before)
    await pane(0).locator('.xterm-helper-textarea').focus()
    await pane(0).locator('.xterm-cursor-bar').waitFor({ state: 'attached' })

    // A terminal behind another one rings, and its tab says so until somebody looks.
    await now.id('addTab').click()
    await now.page.locator('.menu [data-id=add-terminal]').click()
    await pane(1).locator('.xterm.focus').waitFor()
    await print('\x1b]9;Which one?\x07')
    const toasts = now.page.locator('.toasts .toast')
    await toasts.filter({ hasText: '端末 1 · Which one?' }).waitFor()
    const mark = now.page.locator('.tabChip [data-call]')
    await mark.waitFor()
    if (process.env.SCENE_DIR)
      await now.page.screenshot({ path: path.join(process.env.SCENE_DIR, 'shells-calls.png') })
    // It is told once.
    await print('again\x07')
    await until(async () => (await now.call('terminals')).length === 2)
    assert.equal(await toasts.count(), 1)
    await toasts.locator('button', { hasText: '開く' }).click()
    await pane(0).locator('.xterm.focus').waitFor()
    await mark.waitFor({ state: 'detached' })
    // One in sight says it on its own screen, and one that ends out of sight is told.
    await print('seen\x07')
    await shows('seen')
    assert.equal(await mark.count(), 0)
    await type('exit 3', 1)
    await toasts.filter({ hasText: '端末 2 · 終わりました (3)' }).waitFor()

    // After a restart the shell is new, and what it showed before can be read.
    await print('\x1b[31mred words\x1b[0m\n')
    await shows('red words')
    await now.app.close()
    now = await start()
    await now.id('earlier').click()
    const kept = now.page.locator('.pastScreens')
    await kept.locator('pre', { hasText: 'red words' }).waitFor()
    assert.equal(await kept.locator('li').count(), 2)
    await shot('shells-past')
    assert.ok(!fs.readFileSync(path.join(home, 'studio.db')).includes('red words'))
    await kept.locator('[data-id=tellPast]').first().click()
    await until(async () => (await writing(now.page).inputValue()).includes('red words'))
    await now.id('earlier').click()
    await now.id('dropScreens').click()
    await now.id('acceptDecision').click()
    await kept.locator('li').first().waitFor({ state: 'detached' })
    await now.id('keepScreens').click()
    await now.id('acceptDecision').click()
    await until(async () => !(await now.call('screens', { sid })).on)
    await shot('shells-past-off')
    if (process.platform === 'win32') {
      // Another shell is chosen with the pointer, and the list must wait for it where it opened.
      await now.page.keyboard.press('Escape')
      await kept.waitFor({ state: 'detached' })
      await type('exit')
      const list = pane(0).locator('select')
      const middle = async (at: import('playwright').Locator) => {
        const box = (await at.boundingBox())!
        return [box.x + box.width / 2, box.y + box.height / 2] as const
      }
      await list.waitFor()
      await now.page.mouse.click(...(await middle(list)))
      const option = list.locator('option', { hasText: 'cmd' })
      // The list slides in for a moment.
      await now.page.waitForTimeout(400)
      const place = await middle(option)
      await now.page.mouse.move(...place)
      await now.page.waitForTimeout(400)
      assert.deepEqual(await middle(option), place)
      await now.page.mouse.click(...place)
      await until(async () => (await list.inputValue()) === 'cmd')
      await now.id('reconnect').click()
      await list.waitFor({ state: 'detached' })
      // This one does not paste by itself.
      await shows('Orbit>')
      await now.app.evaluate(({ clipboard }) => clipboard.writeText('echo %OS%-chosen'))
      await pane(0).locator('.xterm-helper-textarea').focus()
      await now.page.keyboard.press('Control+v')
      await now.page.keyboard.press('Enter')
      await shows('Windows_NT-chosen')
    }
    process.stdout.write('Shells OK\n')
  } catch (error) {
    if (process.env.SCENE_DIR)
      await now.page
        .screenshot({ path: path.join(process.env.SCENE_DIR, 'shells-error.png') })
        .catch(() => undefined)
    throw error
  } finally {
    await now.app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
