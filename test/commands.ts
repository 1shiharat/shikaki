const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
/** Sets the commands of a repository, runs them, and starts a worktree that waits for its setup. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'commands-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  const scripts = { dev: 'node serve.js', test: 'node check.js' }
  fs.writeFileSync(project + '/package.json', JSON.stringify({ name: 'orbit', scripts }))
  fs.writeFileSync(project + '/.gitignore', '.env\nready\nbroken\n')
  fs.writeFileSync(project + '/check.js', "console.log('two hours expected'); process.exit(3)\n")
  fs.writeFileSync(
    project + '/serve.js',
    `const http = require('http')
const server = http.createServer((q, r) => r.end('<title>Orbit</title><h1>Orbit is running</h1>'))
server.listen(0, '127.0.0.1', () => console.log('  Local: http://localhost:' + server.address().port + '/'))
`
  )
  fs.writeFileSync(project + '/.env', 'ORBIT=1\n')
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Mika', '-c', 'user.email=mika@example.org', ...args], {
      cwd: project
    })
  git('init', '-qb', 'main')
  git('add', '.')
  git('commit', '-qm', 'Begin')
  claudeDouble(bin)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  store.run("update threads set provider='claude',title='Hours' where id=?", sid)
  require('./fixtureTrust.ts')(store, project)
  const other = Number(store.create(store.thread(sid).project, 'claude', 'Another talk'))
  store.set('active', sid)
  store.db.close()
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
    const until = async (ready: () => Promise<boolean>) => {
      const end = Date.now() + 15000
      while (!(await ready())) {
        assert.ok(Date.now() < end, 'Timed out waiting for ' + ready)
        await new Promise((ok) => setTimeout(ok, 40))
      }
    }
    const state = (value: string) => page.locator(`.taskState[data-state="${value}"]`).waitFor()

    // Nothing is set yet, so the button leads straight to the window.
    await id('commands').click()
    const form = id('commandsDialog')
    await form.locator('[data-suggest=setup]').waitFor()
    await shot('commands-empty')
    await form.locator('[data-suggest=start]').click()
    await form.locator('[data-suggest=test]').click()
    assert.equal(await form.locator('[name=test]').inputValue(), 'npm run test')
    // The setup leaves a trace only when the settings came along, and fails when told to.
    await form
      .locator('[name=setup]')
      .fill(
        `node -e "const f=require('fs');const x=f.existsSync('.env')&&f.existsSync('broken')===false;setTimeout(()=>x?f.writeFileSync('ready','ok\\n'):process.exit(1),1500)"`
      )
    await form.getByRole('button', { name: '.env', exact: true }).click()
    await form.locator('[name=extraFile]').fill('../outside')
    await form.locator('.fieldError').waitFor()
    assert.ok(await id('saveCommands').isDisabled())
    await form.locator('[name=extraFile]').fill('broken')
    await shot('commands-form')
    await id('saveCommands').click()
    await form.waitFor({ state: 'detached' })
    const kept = (await call('commands', { project: 1 })).commands
    assert.deepEqual([kept.start, kept.copy], ['npm run dev', ['.env', 'broken']])

    // A failing test is handed to the AI in words the person can still change.
    await id('commands').click()
    await id('run-test').waitFor()
    await shot('commands-menu')
    await id('run-test').click()
    await state('failed')
    await shot('commands-failed')
    await id('tellFailure').click()
    const box = writing(page)
    await until(async () => /two hours expected/.test(await box.inputValue()))
    assert.match(await box.inputValue(), /`npm run test` が失敗しました（終了コード 3）/)
    await box.fill('')
    fs.writeFileSync(project + '/check.js', "console.log('all good')\n")
    await id('reconnect').click()
    await state('done')
    assert.equal(await page.locator('.workArea [role=tab]', { hasText: 'テスト' }).count(), 1)

    // The page of a server opens beside the conversation. A second start shows the same terminal.
    await page.keyboard.press('ControlOrMeta+Shift+k')
    await page.locator('.palette input').fill('起動のコマンド')
    await page.locator('.palette [role=option]', { hasText: '起動のコマンドを実行' }).waitFor()
    await page.keyboard.press('Enter')
    await id('openServer').click()
    await until(async () => (await call('browse', { sid })).state.title === 'Orbit')
    await page.locator('[data-id=commands][data-running=true]').waitFor()
    await id('commands').click()
    await id('stop-start').waitFor()
    await shot('commands-running')
    await id('run-start').click()
    await state('running')
    assert.equal((await call('terminals')).length, 1)
    // Beside the terminal nothing of the browser is left, and stopping ends the server itself.
    assert.equal(await page.locator('.browserPane:visible').count(), 0)
    const [port] = await call('ports', { sid })
    await id('stopCommand').click()
    await state('idle')
    await until(() =>
      fetch('http://127.0.0.1:' + port).then(
        () => false,
        () => true
      )
    )
    await page.locator('[data-id=commands][data-running=false]').waitFor()

    // News of a command elsewhere names its conversation and leads there.
    fs.writeFileSync(project + '/check.js', 'setTimeout(() => process.exit(1), 1200)\n')
    await call('runCommand', { sid, task: 'test' })
    await page.locator('aside').getByText('Another talk').click()
    await page.locator(`main[data-session="${other}"]`).waitFor()
    const news = page.locator('.toast', { hasText: 'Hours · テストが失敗しました' })
    await news.locator('.toastAction').click()
    await page.locator(`main[data-session="${sid}"]`).waitFor()
    await until(async () => /npm run test/.test(await box.inputValue()))
    await box.fill('')

    // The first request of a new worktree waits for the setup.
    const begin = async (text: string) => {
      await page.locator('aside [data-row] .rowMain').first().hover()
      await id('newWorktree').click()
      const dialog = id('newTreeDialog')
      await dialog.locator('textarea').fill(text)
      assert.ok(await id('prepareTree').isChecked())
      await shot('commands-tree')
      await id('startTree').click()
      await dialog.waitFor({ state: 'detached' })
      return (await call('state')).t!
    }
    const first = await begin('work on hours')
    await page.locator('[data-id=preparing][data-state=running]').waitFor()
    await shot('commands-preparing')
    assert.equal((await call('state')).messages.length, 0)
    await until(async () => (await call('state')).messages.some((m) => m.role === 'assistant'))
    assert.equal(fs.readFileSync(first.root + '/ready', 'utf8'), 'ok\n')
    assert.equal(await id('preparing').count(), 0)

    // A setup that fails keeps the request until the person decides.
    fs.writeFileSync(project + '/broken', '')
    const second = await begin('look at totals')
    await page.locator('[data-id=preparing][data-state=failed]').waitFor()
    await shot('commands-held')
    assert.equal((await call('state')).messages.length, 0)
    await id('prepareShow').click()
    await state('failed')
    fs.rmSync(second.root + '/broken')
    await id('prepareAgain').click()
    await state('running')
    await until(async () => (await call('state')).messages.some((m) => m.role === 'assistant'))
    assert.equal(fs.readFileSync(second.root + '/ready', 'utf8'), 'ok\n')
    console.log('COMMANDS_OK')
  } catch (error) {
    const page = await app.firstWindow()
    if (process.env.SCENE_DIR)
      await page.screenshot({ path: path.join(process.env.SCENE_DIR, 'commands-error.png') })
    throw error
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
