const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { light, dark } = require('../dist/shared/theme') as typeof import('../shared/theme')
const { double } = require('./aiDouble.ts') as {
  double: (dir: string, provider: string, mode?: string) => void
}

/** What is left of every AI: the same words on the cards, next to the models and at the foot. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'left-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project, { recursive: true })
  for (const name of ['claude', 'codex', 'agy', 'amp', 'cursor-agent', 'copilot']) double(bin, name)
  const s = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  require('./fixtureTrust.ts')(s, project)
  const sid = s.create(s.thread(s.project(project)).project, 'claude', '時間の集計を直す')
  s.set('active', sid)
  s.set('guide', { mode: 'solo' })
  for (const [n, cost] of [0.3, 0.39].entries())
    s.run('insert into ai_usage values(?,?,?,?,?)', -1 - n, 'claude:default', Date.now(), 5200, cost)
  s.db.close()
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: {
      ...process.env,
      LANG: 'ja_JP.UTF-8',
      HOME: home,
      CLAUDE_CONFIG_DIR: path.join(home, 'claude'),
      SHIKAKI_HOME: home,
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
    const flag = (text: string | null) =>
      text === null ? fs.rmSync(path.join(bin, 'usage')) : fs.writeFileSync(path.join(bin, 'usage'), text)
    const questions = (p: string) =>
      fs.existsSync(path.join(bin, 'questions'))
        ? fs
            .readFileSync(path.join(bin, 'questions'), 'utf8')
            .trim()
            .split('\n')
            .filter((x) => JSON.parse(x).p === p).length
        : 0
    const fits = async () =>
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const both = async (name: string) => {
      await fits()
      // No words about a button that was just pressed.
      await page.mouse.move(600, 2)
      if (!process.env.SCENE_DIR) return
      for (const [scheme, theme] of Object.entries({ dark, light })) {
        await page.evaluate((theme) => {
          const old = JSON.parse(localStorage.getItem('options') ?? '{}')
          localStorage.setItem('options', JSON.stringify({ ...old, theme }))
          dispatchEvent(new StorageEvent('storage', { key: 'options' }))
        }, theme)
        await page.locator(`html[data-scheme=${scheme}]`).waitFor()
        await page.waitForTimeout(400)
        await picture(page, path.join(process.env.SCENE_DIR, `${name}-${scheme}.png`))
      }
    }
    const card = page.locator('.accountCard').first()
    const rows = (within = card) =>
      within.locator('.limit[role=listitem]').evaluateAll((all) =>
        all.map((x) => [
          x.querySelector('span')!.textContent,
          x.querySelector('b')!.textContent,
          // Times depend on when this runs.
          x.querySelector('small')!.textContent!.replace(/[\d/: ]+/g, '')
        ])
      )
    const menu = async () => {
      await card.locator('[aria-haspopup=menu]').click()
      const names = await page.locator('.menu [role=menuitem]').allInnerTexts()
      await page.keyboard.press('Escape')
      return names
    }
    const pick = async (provider: string) => {
      const chip = id('accountProvider').locator(`button[data-provider="${provider}"]`)
      if (await chip.count()) return chip.click()
      await id('accountProvider').locator('[aria-haspopup=menu]').click()
      await page.locator('.menu [role=menuitem]').filter({ hasText: provider }).first().click()
    }
    await writing(page).waitFor()
    // Nobody looks, so nobody is asked.
    assert.equal(questions('claude'), 0)
    await id('aiAccounts').click()
    await card.locator('.limit[role=listitem]').first().waitFor()
    const claude = [
      ['5 時間', '残り 94%', 'に回復'],
      ['今週', '残り 31%', 'に回復'],
      ['今週 · Fable残りわずか', '残り 8%', 'に回復']
    ]
    assert.deepEqual(await rows(), claude)
    assert.match(await card.innerText(), /この端末のデフォルト\s+利用できます · Max/)
    assert.match(await card.innerText(), /今日 2 回 · 今週 2 回 · 今月 2 回 · \$0\.69/)
    assert.deepEqual(await menu(), ['接続確認', '残量を更新', 'ログインし直す'])
    await both('quota-claude')
    assert.equal(questions('claude'), 1)
    // While it takes its time, the place of the rows is kept. When it ends without an answer, that is said.
    flag('wait')
    await pick('codex')
    await card.locator('.limitWait').waitFor()
    await both('quota-wait')
    for (let i = 0; i < 100 && !questions('codex'); i++) await page.waitForTimeout(40)
    flag(null)
    const last = JSON.parse(fs.readFileSync(path.join(bin, 'questions'), 'utf8').trim().split('\n').at(-1)!)
    for (const pid of last.pids) process.kill(pid, 'SIGKILL')
    await card.getByText('残量を読み取れませんでした。').waitFor()
    await id('limitsAgain').click()
    await card.locator('.limit[role=listitem]').first().waitFor()
    assert.deepEqual(await rows(), [
      ['5 時間残りわずか', '残り 9%', 'に回復'],
      ['今週', '残り 70%', 'に回復'],
      ['今週 · Orbit Spark', '残り 88%', 'に回復']
    ])
    await both('quota-codex')
    await pick('antigravity')
    await card.locator('.limit[role=listitem]').first().waitFor()
    assert.deepEqual(await card.locator('.limits h4').allInnerTexts(), [
      'Gemini Models',
      'Claude and GPT models'
    ])
    assert.deepEqual(await rows(), [
      ['今週', '残り 64%', 'に回復'],
      ['5 時間', '残り 22%', 'に回復'],
      ['今週利用上限に達しました', '残り 0%', 'に回復'],
      ['5 時間利用上限に達しました', '残り 0%', 'に回復']
    ])
    assert.deepEqual(await menu(), ['接続確認', '残量を更新', 'ログイン'])
    await both('quota-antigravity')
    await card.locator('[aria-haspopup=menu]').click()
    await page.locator('.menu [role=menuitem]').filter({ hasText: 'ログイン' }).click()
    await card.locator('.nextStep code', { hasText: 'agy login' }).waitFor()
    await both('quota-login-by-hand')
    await id('checkAgain').click()
    await card.locator('.nextStep').waitFor({ state: 'detached' })
    // Signed out, this one opens a page when it is asked. So that is left to the person.
    await pick('amp')
    await card.getByText('残量はまだ聞いていません。').waitFor()
    assert.equal(questions('amp'), 0)
    await both('quota-not-yet')
    await card.getByRole('button', { name: '残量を確かめる' }).click()
    await card.locator('.limit[role=listitem]').first().waitFor()
    assert.deepEqual(await rows(), [
      ['Orbit Free', '残り 61%', '回復時刻は不明'],
      ['Individual credits', '残り $17.23', '']
    ])
    assert.equal(questions('amp'), 1)
    await pick('cursor')
    await card.locator('.readiness[data-state=foundAI]').waitFor()
    assert.match(await card.innerText(), /この AI は残量を外へ出していません。/)
    assert.deepEqual(await menu(), ['接続確認', 'ログイン'])
    await both('quota-none')
    // An API without an account of its own has nothing to choose from, so there is no empty menu.
    await pick('OpenAI')
    await card.getByText('次の応答のあとに残りを表示します。').waitFor()
    assert.equal(await card.locator('[aria-haspopup=menu]').count(), 0)
    // The time of the values stays visible while nothing new can be read.
    await pick('claude')
    await card.locator('.limit[role=listitem]').first().waitFor()
    flag('broken')
    await id('updateLimits').click()
    await id('limitsAgain').waitFor()
    assert.deepEqual(await rows(), claude)
    await both('quota-trouble')
    flag(null)
    await id('limitsAgain').click()
    await id('limitsAgain').waitFor({ state: 'detached' })
    await page.keyboard.press('Escape')
    // The same words wherever it is shown.
    assert.match((await id('aiAccounts').getAttribute('title'))!, /Claude Code · 今週 · 残り 31% · .+ に回復/)
    await id('modelPicker').click()
    assert.equal(await page.locator('.pickLeft').innerText(), '今週 · 残り 31%')
    await both('quota-models')
    await id('pickAccounts').click()
    const list = page.locator('.pickAccounts section').first()
    assert.deepEqual(await rows(list), claude)
    await both('quota-picker')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    // Somebody signs out and in again without this app.
    const check = async () => {
      await card.locator('[aria-haspopup=menu]').click()
      await page.locator('.menu [role=menuitem]').filter({ hasText: '接続確認' }).click()
    }
    fs.writeFileSync(path.join(bin, 'out'), '')
    await id('aiAccounts').click()
    await card.locator('.limit[role=listitem]').first().waitFor()
    await check()
    await card.locator('.readiness[data-state=loginAI]').waitFor()
    assert.equal(await card.locator('.limit').count(), 0)
    assert.doesNotMatch(await card.innerText(), /Max|に確認/)
    await both('quota-signed-out')
    await page.keyboard.press('Escape')
    await id('modelPicker').click()
    assert.equal(await page.locator('.pickLeft').count(), 0)
    await id('pickAccounts').click()
    await list.getByText('ログインしていません').waitFor()
    await both('quota-picker-signed-out')
    await list.getByRole('button', { name: '設定' }).click()
    await card.locator('.readiness[data-state=loginAI]').waitFor()
    fs.rmSync(path.join(bin, 'out'))
    await check()
    await card.locator('.limit[role=listitem]').first().waitFor()
    assert.deepEqual(await rows(), claude)
    await page.keyboard.press('Escape')
    // An answer is followed by one question, to the program that gave it.
    flag('less')
    const before = questions('claude')
    await writing(page).fill('Review')
    await writing(page).press('Enter')
    await page.locator('.log').getByText('Check the README').waitFor()
    await page.waitForTimeout(800)
    assert.ok(questions('claude') <= before + 1)
    // Another login also ends what goes on in the background, so that is said before.
    await writing(page).fill('Work beside me')
    await writing(page).press('Enter')
    await page.locator('.log').getByText('Check the README').nth(1).waitFor()
    await id('aiAccounts').click()
    await card.locator('[aria-haspopup=menu]').click()
    await page.locator('.menu [role=menuitem]').filter({ hasText: 'ログインし直す' }).click()
    const sure = page.locator('dialog.verify')
    await sure.waitFor()
    assert.match(await sure.innerText(), /この端末の Claude Code は[^]+裏で動いている作業 1 件も止まります。/)
    await both('relogin-beside')
    await sure.locator('[data-id=cancelDecision]').click()
    await page.keyboard.press('Escape')
    // A narrow window keeps everything readable.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(640, 700))
    await id('aiAccounts')
      .click()
      .catch(() => page.keyboard.press('Control+,'))
    await card.locator('.limit[role=listitem]').first().waitFor()
    // A warning of the program is not yet an alarm.
    const first = card.locator('.limit[role=listitem]').first()
    assert.equal(await first.getAttribute('data-level'), 'less')
    assert.deepEqual((await rows())[0], ['5 時間', '残り 25%', 'に回復'])
    await both('quota-narrow')
    console.log('what is left: 4 programs, menus, models, foot')
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
if (process.platform !== 'win32')
  main().catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
