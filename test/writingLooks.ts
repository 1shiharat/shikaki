const picture = require('./picture.ts')
const writing = require('./writing.ts') as import('./writing').Writing
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { light, dark } = require('../dist/shared/theme.js') as typeof import('../shared/theme')
/** What is written shows how it will look, and stays the plain text it is. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'looks-')))
  const project = path.join(home, 'Orbit')
  const bin = path.join(home, 'bin')
  fs.mkdirSync(project)
  fs.writeFileSync(path.join(project, 'hours.js'), 'export const hours = (minutes) => minutes / 60\n')
  claudeDouble(bin)
  fs.writeFileSync(path.join(bin, 'words'), '{"next":"試験も書いてください"}')
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const first = Number(store.project(project))
  const second = Number(store.create(store.thread(first).project, 'claude', 'Second'))
  store.run("update threads set provider='claude',title='First' where id=?", first)
  require('./fixtureTrust.ts')(store, project)
  store.set('active', first)
  store.db.close()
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
      SHELL: '/bin/sh'
    }
  })
  const until = async (ready: () => Promise<boolean> | boolean) => {
    const end = Date.now() + 12000
    while (!(await ready())) {
      assert.ok(Date.now() < end, 'Timed out waiting for ' + ready)
      await new Promise((ok) => setTimeout(ok, 30))
    }
  }
  /** Everything that reached the agent. */
  const sent = () =>
    !fs.existsSync(path.join(bin, 'log'))
      ? []
      : fs
          .readFileSync(path.join(bin, 'log'), 'utf8')
          .split('\n')
          .filter(Boolean)
          .flatMap((x) => (JSON.parse(x) as { text?: string }).text ?? [])
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => {
      throw error
    })
    const id = (value: string) => page.locator(`[data-id="${value}"]:visible`).first()
    const box = writing(page)
    const shot = async (name: string) => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (!process.env.SCENE_DIR) return
      for (const [scheme, theme] of Object.entries({ dark, light })) {
        await page.evaluate((theme) => {
          const old = JSON.parse(localStorage.getItem('options') ?? '{}')
          localStorage.setItem('options', JSON.stringify({ ...old, theme }))
          dispatchEvent(new StorageEvent('storage', { key: 'options' }))
        }, theme)
        await page.locator(`html[data-scheme=${scheme}]`).waitFor()
        await page.waitForTimeout(300)
        await picture(page, path.join(process.env.SCENE_DIR, `${name}-${scheme}.png`))
      }
    }
    const row = (title: string) => page.locator('.rowBox.session', { hasText: title })
    const settled = () =>
      until(() => page.evaluate(async () => !(await window.shikaki.call('state')).running.length))
    /** What can be seen in the field, without the signs that are put away. */
    const seen = () => box.evaluate((x) => (x as HTMLElement).innerText)
    const open = async (title: string, sid: number) => {
      await row(title).locator('.rowMain').click()
      await until(() => page.evaluate(async (sid) => (await window.shikaki.call('state')).t!.id === sid, sid))
    }
    await page.locator('button[data-mode=development]').click()
    await row('First').waitFor()

    // It is a field for words, and says what it is for.
    assert.equal(await box.getAttribute('role'), 'textbox')
    assert.equal(await box.getAttribute('aria-multiline'), 'true')
    assert.equal(await box.getAttribute('aria-label'), 'このフォルダで何をしますか？')
    assert.ok(await box.hint())
    await box.click()

    // Signs are shown where the cursor is. Everywhere else the words already look the way they say.
    await box.pressSequentially('**太字** と *斜体* と `code` と ~~消す~~')
    assert.equal(await seen(), '太字 と 斜体 と code と ~~消す~~')
    assert.equal(
      Number(await page.locator('.writing .liveBold').evaluate((x) => getComputedStyle(x).fontWeight)) > 600,
      true
    )
    await box.press('Home')
    assert.equal(await seen(), '**太字** と 斜体 と code と 消す')
    assert.equal(await box.inputValue(), '**太字** と *斜体* と `code` と ~~消す~~')
    await box.fill('call snake_case_name on src/*.ts and test/*.ts')
    assert.equal(await seen(), 'call snake_case_name on src/*.ts and test/*.ts')

    // A key gives chosen words a mark and takes it away. One step back is one of them.
    await box.fill('This part matters')
    await box.choose('part')
    await page.locator('.writingBar').waitFor()
    await box.press('ControlOrMeta+b')
    assert.equal(await box.inputValue(), 'This **part** matters')
    assert.equal(await id('write-bold').getAttribute('aria-pressed'), 'true')
    await box.press('ControlOrMeta+i')
    assert.equal(await box.inputValue(), 'This ***part*** matters')
    await box.press('ControlOrMeta+z')
    assert.equal(await box.inputValue(), 'This **part** matters')
    await box.press('ControlOrMeta+b')
    assert.equal(await box.inputValue(), 'This part matters')
    await id('write-code').click()
    assert.equal(await box.inputValue(), 'This `part` matters')
    await box.press('ControlOrMeta+z')
    await id('write-link').click()
    assert.equal(await box.inputValue(), 'This [part](url) matters')
    await box.press('ControlOrMeta+z')
    await id('write-bullets').click()
    assert.equal(await box.inputValue(), '- This part matters')
    // The bar goes away when it is not wanted, and comes with the next choice, also by hand.
    await box.choose('part')
    await page.locator('.writingBar').waitFor()
    await box.press('Escape')
    await page.locator('.writingBar').waitFor({ state: 'detached' })
    await page.locator('.writing .cm-line').dblclick({ position: { x: 20, y: 10 } })
    await page.locator('.writingBar').waitFor()
    // Without chosen words the key belongs to the app, here to the list on the left.
    await box.press('End')
    await page.locator('.writingBar').waitFor({ state: 'detached' })
    const shown = () => page.locator('.app').getAttribute('data-collapsed')
    const was = await shown()
    await box.press('ControlOrMeta+b')
    await until(async () => (await shown()) !== was)
    await box.press('ControlOrMeta+b')
    await until(async () => (await shown()) === was)
    assert.equal(await box.inputValue(), '- This part matters')

    // A list goes on by itself, and an empty item ends it.
    await box.press('Shift+Enter')
    await box.pressSequentially('two')
    await box.press('Shift+Enter')
    assert.equal(await box.inputValue(), '- This part matters\n- two\n- ')
    await box.press('Shift+Enter')
    await box.pressSequentially('end')
    assert.equal(await box.inputValue(), '- This part matters\n- two\nend')
    assert.match(await seen(), /^• This part matters\n• two\nend$/)

    // Each conversation has its own words and its own way back.
    await open('Second', second)
    await until(async () => (await box.inputValue()) === '')
    await box.press('ControlOrMeta+z')
    assert.equal(await box.inputValue(), '')
    await box.pressSequentially('Other words')
    await open('First', first)
    await until(async () => (await box.inputValue()) === '- This part matters\n- two\nend')
    await box.press('ControlOrMeta+z')
    assert.equal(await box.inputValue(), '- This part matters\n- two\nend')
    await open('Second', second)
    await until(async () => (await box.inputValue()) === 'Other words')
    await open('First', first)
    await until(async () => (await box.inputValue()).startsWith('- This part'))

    // The Enter that ends a conversion chooses words, and sends nothing.
    await box.fill('')
    const cdp = await page.context().newCDPSession(page)
    const compose = (text: string) =>
      cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
    const enter = (code: number) =>
      cdp.send('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: code
      })
    await compose('あ')
    await compose('あい')
    await enter(229)
    await cdp.send('Input.insertText', { text: '愛' })
    assert.equal(await box.inputValue(), '愛')
    await box.fill('')
    await box.pressSequentially('**強調** ')
    await compose('に')
    await compose('にほん')
    assert.equal(await box.inputValue(), '**強調** にほん')
    await shot('writing-converting')
    await enter(229)
    await enter(13)
    await compose('日本')
    await enter(229)
    await cdp.send('Input.insertText', { text: '日本' })
    assert.equal(await box.inputValue(), '**強調** 日本')
    // Some input methods report the key only after they have finished.
    await box.evaluate((x) => {
      x.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      x.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
      x.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true })
      )
    })
    await page.waitForTimeout(200)
    assert.deepEqual(sent(), [])
    assert.equal(await box.inputValue(), '**強調** 日本')
    // In the middle of marked words they stay marked, and the signs around them stay where they are.
    await box.fill('**太い字**')
    await box.press('Home')
    for (let i = 0; i < 3; i++) await box.press('ArrowRight')
    await compose('か')
    assert.equal(await box.inputValue(), '**太かい字**')
    assert.equal(await page.locator('.writing .liveBold').innerText(), '**太かい字**')
    await cdp.send('Input.insertText', { text: '化' })
    assert.equal(await box.inputValue(), '**太化い字**')

    // Words sent are the words written, to the last character. Code is pasted as it is.
    const code =
      'Fix this:\n\n```ts\nconst a = `**b** ${c}`\t// _d_ *e*\n- not a list\n  > 1\n```\n\n* a  \n1) b'
    await box.fill('')
    await box.evaluate((x, text) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', text)
      clipboardData.setData('text/html', '<b>never this</b>')
      x.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    }, code)
    assert.equal(await box.inputValue(), code)
    assert.equal(await page.locator('.writing .liveFence :is(.liveBold, .liveItalic, .liveCode)').count(), 0)
    // The last key and the one that sends may come right after each other.
    await box.pressSequentially('!')
    await box.press('Enter')
    await until(() => sent().length === 1)
    assert.equal(sent()[0], code + '!')
    await until(async () => (await box.inputValue()) === '')
    const own = page.locator('.entry.user').last()
    assert.equal(await own.locator('figure.code pre').innerText(), code.split('```')[1].slice(3, -1))
    await settled()
    await box.fill(
      '# Plan\n- **one** `two`\n- [three](https://example.org)\n> said\n\n<b>plain</b> snake_case_name'
    )
    await box.press('Enter')
    await until(() => sent().length === 2)
    const words = page.locator('.entry.user').last().locator('.userText')
    await words.locator('strong', { hasText: 'one' }).waitFor()
    assert.equal(await words.innerText(), 'Plan\n• one two\n• three\nsaid\n<b>plain</b> snake_case_name')
    assert.equal(await words.locator('a').getAttribute('href'), 'https://example.org')
    assert.equal(await words.locator('b').count(), 0)
    await settled()

    // An empty field gives the last request back, and its end is where one goes on.
    await box.press('ArrowUp')
    await until(async () => (await box.inputValue()).startsWith('# Plan'))
    await box.pressSequentially('!')
    assert.ok((await box.inputValue()).endsWith('snake_case_name!'))

    // What is chosen in a list follows the keys, and words go on behind it.
    await box.fill('')
    await box.pressSequentially('See @hou')
    const option = page.locator('.suggestions [role=option]', { hasText: 'hours.js' })
    await option.waitFor()
    assert.equal(
      await box.getAttribute('aria-activedescendant'),
      await page.locator('.suggestions [aria-selected=true]').getAttribute('id')
    )
    await box.press('Enter')
    await until(async () => (await box.inputValue()) === 'See @hours.js ')
    await box.pressSequentially('now')
    assert.equal(await box.inputValue(), 'See @hours.js now')
    // A file that goes along is told from a word.
    assert.deepEqual(await page.locator('.writing .liveName').allInnerTexts(), ['@hours.js'])
    assert.equal(sent().length, 2)
    // Something put in from elsewhere is one step, and does not take the way back along.
    await page.locator('.attachments .iconButton').first().click()
    await box.press('ControlOrMeta+z')
    assert.equal(await box.inputValue(), 'See @hours.js ')
    await box.press('ControlOrMeta+z')
    assert.equal(await box.inputValue(), 'See @hou')

    // Files belong to the conversation. What stands in them is not put between the words.
    await box.fill('Look at this')
    await box.evaluate((x) => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File(['inner words'], 'a.txt', { type: 'text/plain' }))
      x.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
    })
    await page.locator('.toast').first().waitFor()
    assert.equal(await box.inputValue(), 'Look at this')
    // Copying nothing takes nothing, and cutting nothing leaves the line.
    const copied = (kind: string) =>
      box.evaluate((x, kind) => {
        const clipboardData = new DataTransfer()
        x.dispatchEvent(new ClipboardEvent(kind, { clipboardData, bubbles: true, cancelable: true }))
        return clipboardData.getData('text/plain')
      }, kind)
    assert.equal(await copied('cut'), '')
    assert.equal(await box.inputValue(), 'Look at this')
    await box.fill('so **much** more')
    await box.choose('**much**')
    assert.equal(await copied('copy'), '**much**')

    // The cursor comes back to where it was after something else had the keyboard.
    await box.fill('one two')
    await box.press('Home')
    for (let i = 0; i < 4; i++) await box.press('ArrowRight')
    await page.locator('aside input').first().click()
    await page.keyboard.type('x')
    await box.evaluate((x) => (x as HTMLElement).focus())
    await page.keyboard.type('and ')
    assert.equal(await box.inputValue(), 'one and two')
    await page.locator('aside input').first().fill('')
    // Another conversation is ready to be written in at once.
    await open('Second', second)
    await until(() => box.evaluate((x) => x === document.activeElement))
    await open('First', first)
    await until(() => box.evaluate((x) => x === document.activeElement))
    await until(async () => (await box.inputValue()) === 'one and two')

    // Something chosen in the middle of a conversion takes the place of what was being converted.
    await box.fill('')
    await box.pressSequentially('See @')
    await compose('hou')
    await option.waitFor()
    await option.click()
    await until(async () => /hours/.test(await box.inputValue()))
    await page.waitForTimeout(200)
    await page.keyboard.type('!')
    assert.equal(await box.inputValue(), 'See @hours.js !')
    await page.locator('.attachments .iconButton').first().click()

    // It grows with the words up to a limit, and scrolls from there.
    const tall = () => page.locator('.writing').evaluate((x) => x.clientHeight)
    await box.fill('')
    const low = await tall()
    await box.fill('a\nb\nc\nd')
    assert.ok((await tall()) > low)
    await box.fill('line\n'.repeat(80))
    assert.ok((await tall()) <= 281)

    // What may come next stands in the empty field, and a key takes it.
    await page.evaluate(() => {
      const old = JSON.parse(localStorage.getItem('options') ?? '{}')
      localStorage.setItem('options', JSON.stringify({ ...old, nextWords: true }))
      dispatchEvent(new StorageEvent('storage', { key: 'options' }))
    })
    const offered = async () => {
      const count = sent().length
      await box.fill('続けて become')
      await box.press('Enter')
      await until(() => sent().length > count)
      await id('takeNext').waitFor()
      assert.equal(await box.hint(), '試験も書いてください')
    }
    await offered()
    await shot('writing-next')
    await box.press('Tab')
    assert.equal(await box.inputValue(), '試験も書いてください')
    await box.pressSequentially('!')
    assert.equal(await box.inputValue(), '試験も書いてください!')
    await box.fill('')
    await offered()
    await box.press('Escape')
    await id('takeNext').waitFor({ state: 'detached' })
    assert.equal(await box.inputValue(), '')
    const before = sent().length

    const sample =
      '# 丸めの直し方\n**先に** 試験を足してから、*小さく* 直してください。`hours()` は ~~四捨五入~~ 切り上げです。\n- 合計の画面\n- [書き出しの説明](https://example.org/export)\n> 30 分ごとに丸める\n```ts\nexport const hours = (m: number) => Math.ceil(m / 30) / 2\n```\nお願いします'
    await box.fill(sample)
    await shot('writing-looks')
    await box.press('Enter')
    await until(() => sent().length > before)
    await settled()
    await shot('writing-sent')
    await box.fill('締め切りは **金曜日** です。先に試験だけ見せてください')
    await box.choose('先に試験だけ')
    await page.locator('.writingBar').waitFor()
    await page.mouse.move(600, 2)
    await shot('writing-bar')
    await app.evaluate(({ BrowserWindow }) => {
      const [win] = BrowserWindow.getAllWindows()
      win.setMinimumSize(400, 400)
      win.setSize(720, 700)
    })
    await page.waitForTimeout(300)
    await shot('writing-narrow-bar')
    await box.fill(sample)
    await shot('writing-narrow')
    console.log('Writing passed')
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
