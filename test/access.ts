const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
/** Drives the whole way from the choice of access to the answered card with a double of Claude Code. */
async function main() {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'reach-'))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project, { recursive: true })
  fs.writeFileSync(path.join(project, 'hours.js'), 'export const hours = minutes => minutes / 60\n')
  claudeDouble(bin)
  const log = () =>
    fs
      .readFileSync(path.join(bin, 'log'), 'utf8')
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x))
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(fs.realpathSync(project)))
  store.run("update threads set provider='claude' where id=?", sid)
  require('./fixtureTrust.ts')(store, fs.realpathSync(project))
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

    // A new conversation may edit its folder and checks commands.
    await id('access').waitFor()
    assert.equal(await id('access').getAttribute('data-access'), 'edit')
    await id('access').click()
    await id('access-full').waitFor()
    await shot('access-menu')
    await page.keyboard.press('Escape')

    await send('run')
    await page.locator('.question .askCommand').waitFor()
    assert.match(await page.locator('.question').innerText(), /npm test[\s\S]*Bash\(npm test:\*\)/)
    await shot('access-command')
    await id('allowInChat').click()
    await idle()
    assert.deepEqual((await call('state')).approved, ['Bash(npm test:*)'])
    await page.locator('.stepVerdict').first().waitFor()
    await shot('access-done')

    // The agent stays and remembers what was allowed, until the person takes it back.
    const starts = () => log().filter((x) => x.args)
    await send('hello')
    await idle()
    assert.equal(starts().length, 1)
    await id('access').click()
    await id('forgetApproved').click()
    await until(async () => !(await call('state')).approved.length)
    await send('hello')
    await idle()
    assert.equal(starts().length, 2)
    // The tools of the browser ask by themselves. What the person allowed is gone.
    assert.ok(!starts()[1].args.some((x: string) => x.includes('npm test')))

    await send('many')
    await page.locator('.question .plus').first().waitFor()
    await shot('access-edit')
    await id('allow').click()
    await until(async () => /find_events/.test(await page.locator('.question').innerText()))
    await shot('access-tool')
    await id('allow').click()
    await idle()

    await send('ask')
    await page.locator('.question fieldset').nth(1).waitFor()
    await shot('access-question')
    await page.getByLabel('Tea').check()
    await page.getByLabel('A', { exact: true }).check()
    await page.locator('.question .primary').click()
    await idle()
    assert.deepEqual(log().findLast((x) => x.answer).answer.updatedInput.answers, {
      'Which?': 'Tea',
      'Many?': ['A']
    })
    await send('plan')
    await id('approvePlan').waitFor()
    await shot('access-plan')
    await id('approvePlan').click()
    await idle()

    // Allowing everything while a command waits lets it go, and nothing asks from then on.
    await send('two')
    await page.locator('.question .askCommand').waitFor()
    await id('access').click()
    await id('access-full').click()
    await idle()
    assert.equal(await page.locator('.question').count(), 0)
    assert.equal(await id('access').getAttribute('data-access'), 'full')
    await shot('access-full')
    await send('run')
    await idle()
    assert.equal(log().findLast((x) => x.answer).answer.behavior, 'allow')
    assert.equal(starts().length, 2)

    // The agent's own commands stand next to those of the app.
    await writing(page).fill('/rev')
    await page.locator('.suggestions button').filter({ hasText: '/review' }).waitFor()
    await shot('access-slash')
    await writing(page).press('Enter')
    assert.equal(await writing(page).inputValue(), '/review ')
    await writing(page).fill('')

    // A rule of the folder wins over the choice, and the way out is one press away.
    fs.mkdirSync(path.join(project, '.shikaki'))
    fs.writeFileSync(path.join(project, '.shikaki', 'policy.json'), '{"version":1,"full":false}')
    await page.reload()
    await id('gateAsk').waitFor()
    await shot('access-blocked')
    await id('gateAsk').click()
    await until(async () => (await call('state')).access === 'edit')
    console.log('Access, command cards, questions, plans and rules OK')
  } catch (error) {
    if (process.env.SCENE_DIR)
      await picture(await app.firstWindow(), path.join(process.env.SCENE_DIR, 'access-failed.png'))
    throw error
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
