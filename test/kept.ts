const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }

/** Writes down what holds for a folder and for the person, and sees it arrive at the AI. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'kept-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  claudeDouble(bin)
  fs.writeFileSync(
    path.join(bin, 'words'),
    JSON.stringify([
      { about: 'folder', kind: 'decision', text: '端数は半時間に丸める（本編の区切りに合わせるため）' },
      { about: 'folder', kind: 'todo', text: '書き出しの見出しを直す' },
      { about: 'person', kind: 'style', text: '結論から短く答えてほしい' }
    ])
  )
  const heard = () =>
    fs
      .readFileSync(path.join(bin, 'log'), 'utf8')
      .trim()
      .split('\n')
      .flatMap((x) => JSON.parse(x).text ?? [])
  /** What the AI was given with a request, once it arrived. */
  const request = async (body: string) => {
    for (let i = 0; i < 200; i++) {
      const found = heard().findLast((x: string) => x.endsWith(body))
      if (found) return found
      await new Promise((ok) => setTimeout(ok, 50))
    }
    throw Error('Not asked: ' + body)
  }
  const s = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  require('./fixtureTrust.ts')(s, project)
  const { project: number } = s.thread(s.project(project))
  const sid = s.create(number, 'claude', '時間の集計を直す')
  s.add(sid, 'user', '端数の丸めを直したい')
  s.add(
    sid,
    'assistant',
    '半時間に丸めるようにしました。\n\n- 15 分未満は切り捨て\n- 15 分以上は切り上げ',
    'claude'
  )
  s.create(number, 'codex', '書き出しの列を増やす')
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
      SHIKAKI_TEST_REST: '50',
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
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    const send = async (text: string) => {
      await writing(page).fill(text)
      await writing(page).press('Enter')
    }
    // An empty folder says what it is for.
    await id('placeChip').click()
    await id('place').waitFor()
    await id('editInstructions').waitFor()
    await shot('kept-empty')

    // Instructions survive a look at another page before they are saved.
    await id('editInstructions').click()
    await id('instructionsText').fill('時間は 30 分単位で数える。\n\n- 説明は短く\n- 理由を先に書く')
    await id('closePlace').click()
    await id('placeChip').click()
    assert.match(await id('instructionsText').inputValue(), /30 分単位/)
    await id('instructionsText').press('ControlOrMeta+Enter')
    await page.locator('.keptText', { hasText: '30 分単位' }).waitFor()

    // Documents come as notes, from the window, by dropping them, and from an answer.
    await id('addNote').click()
    await id('noteTitle').fill('丸めの決まり')
    await id('noteText').fill('本編は半時間、付録は 15 分で丸める。')
    await id('saveSource').click()
    await page.locator('.sourceList li', { hasText: '丸めの決まり' }).waitFor()
    fs.writeFileSync(path.join(home, 'guide.html'), '<title>x</title><h1>手引き</h1><p>区切りは月末。</p>')
    fs.writeFileSync(path.join(home, 'broken.pdf'), '%PDF-1.4 nothing')
    await app.evaluate(
      ({ dialog }, files) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
      },
      [path.join(home, 'guide.html'), path.join(home, 'broken.pdf')]
    )
    await id('addFiles').click()
    await page.locator('.sourceList li', { hasText: 'guide.html' }).waitFor()
    await page.locator('.toast[data-kind="error"]', { hasText: 'broken.pdf' }).locator('.iconButton').click()
    const files = await page.evaluateHandle(() => {
      const data = new DataTransfer()
      data.items.add(new File(['色見本は四半期ごとに見直す。'], '色見本.txt'))
      return data
    })
    await id('sources').dispatchEvent('dragover', { dataTransfer: files })
    await page.locator('.keptDrop').waitFor()
    await shot('kept-drop')
    await id('sources').dispatchEvent('drop', { dataTransfer: files })
    await page.locator('.sourceList li', { hasText: '色見本.txt' }).waitFor()
    // One look shows what an AI will get of it.
    await page.locator('.sourceList li', { hasText: 'guide.html' }).locator('.sourceName').click()
    await page.locator('.sourceText pre', { hasText: '区切りは月末' }).waitFor()
    await shot('kept-source')
    await page.keyboard.press('Escape')
    await page.locator('.sourceList li', { hasText: '色見本.txt' }).locator('input').uncheck()

    // Things to remember are written, corrected and taken back.
    await id('addMemory').click()
    await page.locator('.memoryEditor textarea').fill('公開用のファイルには手を入れない')
    await page.locator('.memoryEditor textarea').press('Enter')
    const memory = page.locator('.memoryRow[data-memory]')
    await memory.first().waitFor()
    await page.locator('.memoryEditor textarea').press('Escape')
    await memory.first().hover()
    await id('forgetMemory').click()
    await page.locator('.toast', { hasText: '忘れました' }).locator('.toastAction').click()
    await memory.first().locator('.memoryText').click()
    await page.locator('.memoryEditor textarea').fill('公開用のファイルは直さない')
    await page.locator('.memoryEditor textarea').press('Enter')
    await page.locator('.memoryRow', { hasText: '公開用のファイルは直さない' }).waitFor()
    await shot('kept-place')

    // A conversation begins with all of it, and none of it is in the way.
    await id('placeStart').fill('付録の丸めは？')
    await id('placeStart').press('Enter')
    await page.locator('.assistant').waitFor()
    assert.equal(
      await page
        .locator('.user')
        .innerText()
        .then((x) => x.split('\n')[0]),
      '付録の丸めは？'
    )
    const [first] = heard()
    for (const part of ['30 分単位', '付録は 15 分', '区切りは月末', '公開用のファイルは直さない'])
      assert.ok(first.includes(part), part)
    assert.doesNotMatch(first, /四半期/)
    await page.locator('.assistant').hover()
    await id('storeAnswer').click()
    await page.locator('.toast', { hasText: '資料に入れました' }).waitFor()

    // After the conversation the AI names what it noticed, and the person chooses.
    await send('本編と付録で丸めを分けたので、これからも書き出しの見出しは後で直すことにします。'.repeat(6))
    await id('offers').waitFor()
    await id('offers').click()
    const offers = page.locator('.offerCard .offerRow')
    await offers.nth(2).waitFor()
    await shot('kept-offers')
    await offers.filter({ hasText: '半時間に丸める' }).locator('[data-id="keepOffer"]').click()
    await page.waitForFunction(() => document.querySelectorAll('.offerCard .offerRow').length === 2)
    await offers.filter({ hasText: '見出しを直す' }).locator('[data-id="dismissOffer"]').click()
    await page.waitForFunction(() => document.querySelectorAll('.offerCard .offerRow').length === 1)
    await offers.first().locator('[data-id="keepOffer"]').click()
    await page.locator('.offerBox').waitFor({ state: 'detached' })
    await send('続けて')
    const last = await request('続けて')
    assert.ok(
      last.includes('半時間に丸める') && last.includes('結論から短く') && !last.includes('見出しを直す')
    )
    await send('もう一度')
    assert.equal(await request('もう一度'), 'もう一度')

    // What concerns the person has its own page.
    await id('settings').click()
    await page.locator('[data-category="memory"]').click()
    await page.locator('#root .memoryRow', { hasText: '結論から短く' }).waitFor()
    await id('bringMemory').click()
    await id('bringText').fill('- 集計の仕事をしている\n- 結論から短く答えてほしい\n- 朝に連絡を読む')
    await page.locator('.bringList li').nth(2).waitFor()
    assert.equal(await page.locator('.bringList input:checked').count(), 2)
    await shot('kept-bring')
    await id('bringTake').click()
    await page.locator('.memoryRow', { hasText: '朝に連絡を読む' }).waitFor()
    await shot('kept-own')
    await id('ownLearning').selectOption('off')
    await page.locator('input[role="switch"]:disabled').first().waitFor()

    // A narrow window puts one below the other.
    await page.keyboard.press('Escape')
    await writing(page).waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 760))
    await id('placeChip').click()
    await id('place').waitFor()
    await shot('kept-narrow')
    if (process.env.SCENE_DIR) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1260, 820))
      await id('settings').click()
      await page.locator('[data-category="theme"]').click()
      await page.locator('[data-theme=dark]').click()
      await page.keyboard.press('Escape')
      await id('place').waitFor()
      await shot('kept-dark')
    }
    console.log('Folder, documents, memory and offers OK')
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
