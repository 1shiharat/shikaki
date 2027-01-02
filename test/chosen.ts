const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }

/** Works with parts of an answer: quotes them, comments on them, and lets the conversation go on from there. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'chosen-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(path.join(project, 'lib'), { recursive: true })
  fs.writeFileSync(
    path.join(project, 'lib', 'round.js'),
    'export const half = (x) => Math.round(x * 2) / 2\n'
  )
  fs.writeFileSync(path.join(project, 'hours.js'), 'export const hours = (minutes) => minutes / 60\n')
  fs.writeFileSync(path.join(project, 'notes.md'), '# 覚え書き\n')
  claudeDouble(bin)
  fs.writeFileSync(path.join(bin, 'words'), '{"next":"では、丸めの試験を書いてください"}')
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
  const { project: number } = s.thread(s.project(project))
  const sid = s.create(number, 'claude', '時間の集計を直す')
  const talk = [
    ['時間の数え方を説明して', '分を 60 で割って時間にしています。端数はそのまま残ります。'],
    ['端数の丸めを直したい', '半時間に丸めるようにします。15 分未満は切り捨てです。'],
    ['表の見出しも直して', '見出しを「時間」にそろえました。直したのは `lib/round.js:1` です。'],
    ['書き出しの形を変えたい', '書き出しは一行に一件です。日付は先頭に置きます。'],
    [
      '最後にまとめて',
      '丸めは半時間です。\n\n- 15 分未満は切り捨て\n- 15 分以上は切り上げ\n\n書き出しは先頭に日付を置きます。'
    ]
  ]
  for (const [ask, answer] of talk) {
    s.add(sid, 'user', ask)
    s.add(
      sid,
      'assistant',
      (answer + '\n\n').padEnd(answer.length + 2) + '補足として、確かめ方も書いておきます。\n\n'.repeat(4),
      'claude'
    )
  }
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
      SHELL: '/bin/sh'
    }
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => {
      throw error
    })
    const id = (value: string) => page.locator(`[data-id="${value}"]:visible`).first()
    const input = writing(page)
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    const until = async <T>(read: () => T | Promise<T>, right: (value: T) => boolean, what: string) => {
      let last: T | undefined
      for (let i = 0; i < 100; i++) {
        last = await read()
        if (right(last)) return last
        await new Promise((ok) => setTimeout(ok, 60))
      }
      throw Error(what + ': ' + JSON.stringify(last))
    }
    /** Draws the pointer over words, as one does by hand. */
    const choose = async (from: string, to = from) => {
      const box = await page.evaluate(
        ([from, to]) => {
          const log = document.querySelector('.log')!
          const spot = (words: string) => {
            const walker = document.createTreeWalker(log, NodeFilter.SHOW_TEXT)
            let found: [Text, number] | undefined
            while (walker.nextNode()) {
              const node = walker.currentNode as Text
              const at = node.data.indexOf(words)
              if (at >= 0) found = [node, at]
            }
            const range = document.createRange()
            range.setStart(...found!)
            range.setEnd(found![0], found![1] + words.length)
            return range
          }
          spot(to).startContainer.parentElement!.scrollIntoView({ block: 'center' })
          const a = spot(from).getBoundingClientRect(),
            b = spot(to).getBoundingClientRect()
          return { x: a.left + 1, y: a.top + a.height / 2, right: b.right - 1, bottom: b.top + b.height / 2 }
        },
        [from, to]
      )
      await page.mouse.move(box.x, box.y)
      await page.mouse.down()
      await page.mouse.move(box.right, box.bottom, { steps: 6 })
      await page.mouse.up()
    }
    const painted = (name: string) => page.evaluate((name) => CSS.highlights.get(name)?.size ?? 0, name)
    const requests = () =>
      page.evaluate(
        (sid) =>
          window.shikaki
            .call('history', { sid, before: 1e9 })
            .then((x) => x.filter((m) => m.role === 'user').map((m) => m.body)),
        sid
      )
    const settled = () => page.locator('.live').waitFor({ state: 'detached' })
    await input.waitFor()

    // One mark for each request, with a look at what was said there.
    const marks = page.locator('.rail > button')
    await until(
      () => marks.count(),
      (n) => n === talk.length,
      'marks'
    )
    await until(
      () => marks.last().getAttribute('aria-current'),
      (x) => x === 'true',
      'the last is read'
    )
    await marks.nth(1).hover()
    const card = page.locator('.railCard')
    await card.waitFor()
    assert.match(await card.innerText(), /端数の丸めを直したい[^]*半時間に丸める/)
    await shot('chosen-rail')
    await marks.first().click()
    await until(
      () => marks.first().getAttribute('aria-current'),
      (x) => x === 'true',
      'the first is read'
    )
    await marks.first().press('End')
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute('aria-label')),
      '最後にまとめて'
    )
    await page.keyboard.press('ArrowUp')
    await card.getByText('書き出しの形を変えたい').waitFor()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    await page.mouse.move(400, 300)

    // Words of an answer can be quoted. The bar goes away with Escape or a press elsewhere.
    const bar = page.locator('.pickBar')
    await choose('丸めは半時間です')
    await bar.waitFor()
    await shot('chosen-bar')
    await page.keyboard.press('Escape')
    await bar.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => String(getSelection())), '')
    await input.fill('ここから')
    await choose('15 分未満は切り捨て', '15 分以上は切り上げ')
    await id('quotePicked').click()
    await bar.waitFor({ state: 'detached' })
    assert.equal(await input.inputValue(), 'ここから\n\n> 15 分未満は切り捨て\n> 15 分以上は切り上げ\n\n')
    assert.ok(await input.evaluate((x) => x === document.activeElement))
    await input.fill('')
    // Nothing is offered for the words of the person, or for a choice that goes beyond one answer.
    await choose('最後にまとめて')
    await page.waitForTimeout(150)
    assert.equal(await bar.count(), 0)
    await choose('最後にまとめて', '丸めは半時間です')
    await page.waitForTimeout(150)
    assert.equal(await bar.count(), 0)

    // Comments wait at the input, stay after a restart of the window, and go together.
    await choose('15 分未満は切り捨て')
    await id('remarkPicked').click()
    await until(
      () => painted('picked'),
      (n) => n === 1,
      'marked while writing'
    )
    assert.ok(await id('keepRemark').isDisabled())
    await page.keyboard.type('10 分未満にしてほしい')
    await shot('chosen-remark')
    await page.keyboard.press('Enter')
    const waiting = page.locator('.remarkList li')
    await waiting.first().waitFor()
    await choose('書き出しは先頭に日付を置きます')
    await id('remarkPicked').click()
    await page.keyboard.type('曜日も')
    await id('keepRemark').click()
    await until(
      () => waiting.count(),
      (n) => n === 2,
      'two comments'
    )
    await until(
      () => painted('remarked'),
      (n) => n === 2,
      'both underlined'
    )
    await waiting.nth(1).locator('input').fill('曜日も入れて')
    await shot('chosen-remarks')
    await page.reload()
    await until(
      () => waiting.count(),
      (n) => n === 2,
      'comments after a reload'
    )
    await until(
      () => painted('remarked'),
      (n) => n === 2,
      'found again after a reload'
    )
    await marks.first().click()
    await waiting.first().locator('[data-id=remarkGo]').click()
    await until(
      () =>
        page.evaluate(() => {
          const at = [...CSS.highlights.get('remarked')!][0] as Range
          const y = at.getBoundingClientRect().top
          const log = document.querySelector('.log')!.getBoundingClientRect()
          return y > log.top && y < log.bottom
        }),
      (x) => x,
      'the place of the comment'
    )
    await choose('半時間です')
    await id('remarkPicked').click()
    await page.keyboard.type('いらない')
    await page.keyboard.press('Enter')
    await waiting.nth(2).locator('[data-id=remarkDrop]').click()
    await until(
      () => waiting.count(),
      (n) => n === 2,
      'one taken back'
    )
    await input.fill('そのうえで who')
    await input.press('Enter')
    await until(
      () => waiting.count(),
      (n) => n === 0,
      'sent comments leave'
    )
    await until(
      requests,
      (x) =>
        x.at(-1) ===
        '> 15 分未満は切り捨て\n\n10 分未満にしてほしい\n\n> 書き出しは先頭に日付を置きます\n\n曜日も入れて\n\nそのうえで who',
      'the comments in the request'
    )
    await settled()
    assert.equal(await painted('remarked'), 0)
    assert.deepEqual(await page.locator('.entry.user').last().locator('blockquote').allTextContents(), [
      '15 分未満は切り捨て',
      '書き出しは先頭に日付を置きます'
    ])
    await shot('chosen-sent')
    // A comment alone is enough to send.
    await choose('丸めは半時間です')
    await id('remarkPicked').click()
    await page.keyboard.type('who')
    await page.keyboard.press('Enter')
    await waiting.first().waitFor()
    await id('send').click()
    await until(requests, (x) => x.at(-1) === '> 丸めは半時間です\n\nwho', 'only a comment')
    await settled()
    // Or the words themselves are the request, and the draft stays as it is.
    await input.fill('まだ書いている')
    await choose('見出しを「時間」にそろえました')
    await id('runPicked').click()
    await until(requests, (x) => x.at(-1) === '見出しを「時間」にそろえました', 'asked at once')
    assert.equal(await input.inputValue(), 'まだ書いている')
    await input.fill('')
    // The answer may be over before the button is reached.
    if (await id('stop').isVisible())
      await id('stop')
        .click({ timeout: 1000 })
        .catch(() => undefined)
    await settled()

    // What may come next is only asked for when the person turned it on.
    await page.waitForTimeout(1200)
    assert.equal(log().filter((x) => 'words' in x).length, 0, 'nothing was asked for in secret')
    await page.keyboard.press('ControlOrMeta+,')
    const choice = page.getByRole('switch', { name: '次の一言の候補' })
    await choice.scrollIntoViewIfNeeded()
    assert.equal(await choice.isChecked(), false)
    await choice.click()
    await shot('chosen-setting')
    await page.keyboard.press('Escape')
    const say = async (text: string) => {
      await input.fill(text)
      await input.press('Enter')
      await until(requests, (x) => x.at(-1) === text, text)
    }
    const offer = id('takeNext')
    await say('続けて become')
    await offer.waitFor()
    assert.equal(await input.hint(), 'では、丸めの試験を書いてください')
    await shot('chosen-next')
    const words = log().filter((x) => 'words' in x)
    assert.equal(words.length, 1)
    await input.press('Tab')
    assert.equal(await input.inputValue(), 'では、丸めの試験を書いてください')
    await offer.waitFor({ state: 'detached' })
    await say('もう一度 become')
    await offer.waitFor()
    await input.press('Escape')
    await offer.waitFor({ state: 'detached' })
    assert.equal(await input.inputValue(), '')
    // Somebody who writes already does not need to be asked.
    const so = log().filter((x) => 'words' in x).length
    await say('さらに become')
    await input.fill('自分で書く')
    await settled()
    await page.waitForTimeout(1200)
    assert.equal(log().filter((x) => 'words' in x).length, so)
    await input.fill('')

    // Files leave as real files. The system would carry them, so here it is only written down.
    await app.evaluate(({ BrowserWindow }) => {
      const [win] = BrowserWindow.getAllWindows()
      win.webContents.startDrag = (item) => {
        Object.assign(globalThis, {
          dragged: {
            file: item.file,
            files: item.files,
            drawn: typeof item.icon !== 'string' && !item.icon.isEmpty()
          }
        })
      }
    })
    type Dragged = { file: string; files: string[]; drawn: boolean }
    const dragged = () =>
      app.evaluate(() => {
        const at = globalThis as { dragged?: unknown }
        const found = at.dragged
        delete at.dragged
        return found as Dragged | undefined
      })
    await page.keyboard.press('ControlOrMeta+E')
    const row = page.locator('.fileRow', { hasText: 'hours.js' })
    await row.waitFor()
    const at = (await row.boundingBox())!
    await page.mouse.move(at.x + 40, at.y + 12)
    await page.mouse.down()
    await page.mouse.move(at.x + 60, at.y + 60, { steps: 6 })
    const gone = await until(dragged, (x) => !!x, 'handed to the system')
    assert.deepEqual(gone, {
      file: path.join(project, 'hours.js'),
      files: [path.join(project, 'hours.js')],
      drawn: true
    })
    // So do the files an answer names. Nothing begins for one that lies elsewhere.
    const link = page.locator('.fileLink', { hasText: 'round.js' }).first()
    await page.mouse.up()
    await link.evaluate((x) =>
      x.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true }))
    )
    assert.deepEqual((await until(dragged, (x) => !!x, 'from an answer'))!.files, [
      path.join(project, 'lib', 'round.js')
    ])
    await row.evaluate((x) =>
      x.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true }))
    )
    await until(dragged, (x) => !!x, 'once more')
    // Back over this window it is a file of the conversation, not something foreign.
    const files = await page.evaluateHandle(() => {
      const data = new DataTransfer()
      data.items.add(new File(['x'], 'hours.js'))
      return data
    })
    await input.dispatchEvent('dragover', { dataTransfer: files })
    await input.dispatchEvent('drop', { dataTransfer: files })
    await page.mouse.up()
    await until(
      () => input.inputValue(),
      (x) => x === '@hours.js ',
      'dropped into the input'
    )
    await page.locator('.attachment', { hasText: 'hours.js' }).waitFor()
    // Nothing outside the folder leaves by its name, and neither does what is not there.
    for (const what of [{ sid, files: ['../studio.db'] }, { sid, files: ['gone.txt'] }, { download: 999 }])
      assert.equal(
        await page.evaluate(
          (what) =>
            window.shikaki.call('dragOut', what).then(
              () => 'out',
              () => 'kept'
            ),
          what
        ),
        'kept'
      )
    assert.equal(await dragged(), undefined)
    // In a narrow window the marks give their place to the words.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 700))
    await until(
      () => page.locator('.rail').isVisible(),
      (x) => !x,
      'no marks where it is narrow'
    )
    await shot('chosen-narrow')
    console.log('CHOSEN OK')
  } finally {
    await app.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
