const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { codexDouble } = require('./codexDouble.ts') as { codexDouble: (dir: string) => string }
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
/** Drives what only some agents can do: workflows, goals, reviews and teams. */
async function main() {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'special-'))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project, { recursive: true })
  fs.writeFileSync(path.join(project, 'hours.js'), 'export const hours = minutes => minutes / 60\n')
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Mika', '-c', 'user.email=mika@example.org', ...args], {
      cwd: project
    })
  git('init', '-qb', 'main')
  git('add', '.')
  git('commit', '-qm', 'Count hours')
  git('checkout', '-qb', 'faster')
  fs.appendFileSync(path.join(project, 'hours.js'), '\n// Rounds to the half hour.\n')
  claudeDouble(bin)
  codexDouble(bin)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(fs.realpathSync(project)))
  store.run("update threads set provider='claude' where id=?", sid)
  require('./fixtureTrust.ts')(store, fs.realpathSync(project))
  const other = Number(store.create(store.thread(sid).project, 'codex', 'With Codex'))
  store.set('edits:' + other + ':codex', 'edit')
  store.set('ACP', { cmd: process.execPath, args: [path.resolve('test/acpDouble.ts')] })
  const third = Number(store.create(store.thread(sid).project, 'ACP', 'With another'))
  store.set('edits:' + third + ':ACP', 'edit')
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
      FLOW: '1500',
      GOAL: '900',
      CLOCK: '4000'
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

    // A workflow is shown before it starts, with what it will do.
    await send('flow')
    await page.locator('.question .askPhases li').nth(1).waitFor()
    await page.locator('.question summary').click()
    await page.locator('.question pre', { hasText: "phase('Look')" }).waitFor()
    await shot('flow-ask')
    await id('allow').click()

    // One of its agents asks later, and says who it is.
    await page.locator('.askFrom', { hasText: 'rounding' }).waitFor()
    assert.equal(await page.locator('[data-event="woke"]').count(), 0)
    await shot('flow-from')
    await page.locator('.sideLine [data-id=openAgent]').click()
    const sheet = page.locator('.agentSheet')
    await sheet.locator('[data-agent="1"][data-state="running"]').waitFor()
    await sheet.locator('.flowPhase[data-begun="false"]').waitFor()
    await shot('flow-begun')
    await page.keyboard.press('Escape')
    await id('allow').click()
    await page.locator('.sideLine small', { hasText: '1/3 · Decide' }).waitFor()
    await page.locator('.sideLine [data-id=openAgent]').click()
    await sheet.locator('[data-agent="2"][data-state="failed"]').waitFor()
    await shot('flow-sheet')
    await sheet.locator('[data-agent="1"]').click()
    await sheet.locator('.entry.assistant', { hasText: 'Half hours are right' }).waitFor()
    await shot('flow-record')
    await id('flowBack').click()

    // It reports by itself when it is over.
    await sheet.locator('[data-agent="3"][data-state="done"]').waitFor()
    await id('flowKeep').click()
    await page.locator('.toast', { hasText: 'two-sides.js' }).waitFor()
    assert.ok(fs.existsSync(path.join(project, '.claude/workflows/two-sides.js')))
    await id('closeSheet').click()
    await page.locator('.entry.assistant', { hasText: 'The rounding can stay.' }).waitFor()
    await idle()

    // One that was stopped can be picked up again.
    await send('flow')
    await id('allow').click()
    await page.locator('.askFrom').waitFor()
    await id('allow').click()
    await page.locator('.sideLine[data-state="running"] [data-id=openAgent]').click()
    await sheet.locator('[data-agent="3"][data-state="running"]').waitFor()
    await id('endAgent').click()
    await id('acceptDecision').click()
    await id('flowResume').waitFor()
    await shot('flow-stopped')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 760))
    await shot('flow-narrow')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1260, 820))
    await id('flowResume').click()
    await sheet.waitFor({ state: 'detached' })
    await page.locator('.entry.user', { hasText: 'two-sides' }).waitFor()
    await idle()

    // The same in the dark.
    await id('settings').click()
    await page.locator('[data-category="theme"]').click()
    await page.locator('[data-theme=dark]').click()
    await page.keyboard.press('Escape')
    await send('flow')
    await id('allow').waitFor()
    await shot('flow-ask-dark')
    await id('allow').click()
    await page.locator('.askFrom').waitFor()
    await id('allow').click()
    await page.locator('.sideLine[data-state="running"] [data-id=openAgent]').click()
    await sheet.locator('[data-agent="2"][data-state="failed"]').waitFor()
    await shot('flow-dark')
    await id('closeSheet').click()
    await idle()
    await id('settings').click()
    await page.locator('[data-category="theme"]').click()
    await page.locator('[data-theme=light]').click()
    await page.keyboard.press('Escape')

    await until(async () => !(await page.locator('[data-id=sideWork]').count()))
    await idle()

    // A goal is set where requests are written, and stays in sight until it is reached.
    const pick = async (what: string) => {
      await id('add').click()
      await page.locator('.menu [data-id="' + what + '"]').click()
    }
    const box = writing(page)
    await id('add').click()
    await shot('add')
    await page.locator('.menu [data-id="aim"]').click()
    await box.fill('all tests pass')
    await shot('goal-aim')
    await box.press('Enter')
    await page.locator('.entry.user .orderMark').waitFor()
    await page.locator('[data-id=goal][data-state=active]').waitFor()
    await page.locator('.goalLine[data-event=round]').first().waitFor()
    await id('goalOpen').click()
    await shot('goal-round')
    await id('goalPause').click()
    await page.locator('[data-id=goal][data-state=paused]').waitFor()
    await idle()
    await shot('goal-paused')
    await id('goalResume').click()
    await page.locator('.goalCard[data-event=done]').waitFor()
    await idle()
    assert.equal(await page.locator('[data-id=goal]').count(), 0)
    await shot('goal-done')

    // Escape takes the goal back, and what was written stays.
    await pick('aim')
    await box.fill('half a thought')
    await box.press('Escape')
    assert.equal(await page.locator('.aimBar').count(), 0)
    assert.equal(await box.inputValue(), 'half a thought')

    // Moments at which it goes on are in sight, and can be taken back.
    await send('clock')
    await page.locator('[data-timer="j1"]').waitFor()
    await shot('timers')
    await page.locator('[data-event=woke]', { hasText: '決めた時刻' }).waitFor()
    await idle()
    await shot('timer-woke')

    // A review asks for what to look at, and its findings are cards.
    await pick('review')
    await page.locator('.reviewKinds [data-kind=commit]').click()
    await page.locator('.reviewCommits button', { hasText: 'Count hours' }).waitFor()
    await shot('review-commit')
    await page.locator('.reviewKinds [data-kind=branch]').click()
    await until(async () => (await id('reviewBranch').inputValue()) === 'main')
    await shot('review-ask')
    await id('reviewStart').click()
    await page.locator('.findings li').nth(1).waitFor()
    await idle()
    await shot('review-found')
    await id('fixFinding').click()
    assert.match(await box.inputValue(), /Divide by sixty（hours\.js:1）/)
    await box.fill('')

    // Planning first is a switch that the approval of a plan turns off.
    await pick('planFirst')
    await id('planOff').waitFor()
    await send('planned')
    await id('approvePlan').waitFor()
    await shot('plan-ask')
    await id('approvePlan').click()
    await page.locator('.entry.assistant', { hasText: 'It is done in acceptEdits' }).waitFor()
    await id('planOff').waitFor({ state: 'detached' })
    await idle()

    // The model brings its efforts, and the agent how and by whom requests are answered.
    await id('modelPicker').click()
    await page.locator('.modelPicker [data-trait=style]').selectOption('Explanatory')
    await page.locator('.modelPicker [data-trait=agent]').selectOption('reviewer')
    const level = page.locator('.pickLevel input')
    assert.equal(await level.getAttribute('max'), '6')
    await level.press('End')
    await page.locator('.pickNote').waitFor()
    await shot('traits')
    await page.locator('.modelPicker [data-model="claude-haiku-4-5-20251001"]').click()
    await page.locator('.pickLevel').waitFor({ state: 'detached' })
    await page.keyboard.press('Escape')
    await send('who')
    await page.locator('.entry.assistant', { hasText: 'model claude-haiku-4-5-20251001' }).waitFor()
    await idle()

    // A team works in a terminal, and only once the person agreed.
    await box.fill('Look at the hours together')
    await id('add').click()
    await shot('add-all')
    await page.locator('.menu [data-id="team"]').click()
    await page.locator('.blankPane').waitFor()
    await shot('team')
    await page.locator('.blankPane .primary').click()
    const led = () =>
      fs.readFileSync(path.join(bin, 'log'), 'utf8').includes('"screen":["Look at the hours together"]')
    await until(async () => led())
    assert.equal(await box.inputValue(), '')
    await id('files').click()

    // Other agents bring modes and settings of their own.
    await page.locator('.rowBox', { hasText: 'With another' }).click()
    await until(async () => (await call('state')).t?.id === third)
    await page.locator('.userText').first().waitFor({ state: 'detached' })
    await send('go')
    await page.locator('.entry.assistant', { hasText: '"model"' }).waitFor()
    await idle()
    // Planning is the same switch for every agent, and a list of one way of working is none.
    assert.equal(await id('mode').count(), 0)
    await pick('planFirst')
    await id('planOff').waitFor()
    await send('go')
    await page.locator('.entry.assistant', { hasText: '"work":"plan"' }).waitFor()
    await idle()
    await box.fill('/in')
    await page.locator('.suggestions button', { hasText: 'init' }).waitFor()
    await shot('acp')
    await box.fill('')

    // Codex brings its own of both.
    await page.locator('.rowBox', { hasText: 'With Codex' }).click()
    await page.locator('.userText').first().waitFor({ state: 'detached' })
    await box.fill('/review')
    await box.press('Enter')
    await page.locator('.reviewKinds').waitFor()
    await id('reviewStart').click()
    await page.locator('.findings li').nth(1).waitFor()
    await idle()
    await shot('review-codex')
    await box.fill('/goal')
    await box.press('Enter')
    await id('goalBudget').selectOption('200000')
    await box.fill('impossible')
    await shot('goal-budget')
    await box.press('Enter')
    await page.locator('[data-id=goal][data-state=active]').waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 760))
    await shot('goal-narrow')
    await id('settings').click()
    await page.locator('[data-category="theme"]').click()
    await page.locator('[data-theme=dark]').click()
    await page.keyboard.press('Escape')
    await shot('goal-dark')
    await id('goalPause').click()
    await page.locator('[data-id=goal][data-state=paused]').waitFor()
    await id('goalClear').click()
    await page.locator('[data-id=goal]').waitFor({ state: 'detached' })
    console.log('Special OK')
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
