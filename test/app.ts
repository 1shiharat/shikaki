const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const until = require('../test/until.ts')
const { _electron } = require('playwright') as typeof import('playwright'),
  fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http') as typeof import('node:http'),
  assert = require('node:assert/strict')
const tmp = fs.mkdtempSync(path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'shikaki-')),
  root = path.join(tmp, 'Studio'),
  home = path.join(tmp, 'profile')
fs.mkdirSync(root)
require('node:child_process').execFileSync('git', ['init', '-q'], { cwd: tmp })
fs.writeFileSync(path.join(root, 'hello.txt'), 'Hello')
const cli = process.env.TEST_CODEX === '1'
const server = http.createServer((req, res) => {
  req.resume()
  const message = {
    type: 'message',
    id: 'msg_1',
    role: 'assistant',
    status: 'completed',
    content: [{ type: 'output_text', text: 'Hello Studio', annotations: [] }]
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const obj of [
    { type: 'response.created', response: { id: 'resp_1' } },
    { type: 'response.output_item.added', output_index: 0, item: { ...message, content: [] } },
    { type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: 'Hello Studio' },
    { type: 'response.output_item.done', output_index: 0, item: message },
    {
      type: 'response.completed',
      response: {
        id: 'resp_1',
        output: [message],
        status: 'completed',
        usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 }
      }
    }
  ])
    res.write('event: ' + obj.type + '\ndata: ' + JSON.stringify(obj) + '\n\n')
  res.end()
})
async function main() {
  let app!: import('playwright').ElectronApplication, w!: import('playwright').Page
  const port = await new Promise<number>((ok) =>
    server!.listen(0, '127.0.0.1', () => ok((server.address() as import('node:net').AddressInfo).port))
  )
  const codex = path.join(tmp, 'codex')
  fs.mkdirSync(codex)
  fs.writeFileSync(
    path.join(codex, 'config.toml'),
    'model_provider="localtest"\nmodel="gpt-5"\ncheck_for_update_on_startup=false\n[model_providers.localtest]\nname="Test"\nwire_api="responses"\nbase_url="http://127.0.0.1:' +
      port +
      '/v1"\n'
  )
  async function launch() {
    app = await _electron.launch({
      args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
      env: {
        ...process.env,
        SHIKAKI_CLI_PATH: '',
        SHIKAKI_TEST_AI: '1',
        SHIKAKI_HOME: home,
        CODEX_HOME: codex,
        OPENAI_API_KEY: '',
        HOME: tmp,
        LANG: 'ja_JP.UTF-8'
      }
    })
    await app.evaluate(({ dialog }, root) => {
      dialog.showOpenDialog = async () => ({ filePaths: [root], canceled: false })
    }, root)
    w = await app.firstWindow()
    w.setDefaultTimeout(12000)
    w.on('pageerror', console.error)
  }
  const send = async (body: string) => {
    await writing(w).fill(body)
    await writing(w).press('Enter')
  }
  try {
    await launch()
    await w.locator('[data-id=hideGuide]').click()
    await w.locator('[data-id=guideOpen]').click()
    await w.locator('[data-id=trustFolder]').waitFor()
    assert.equal(await w.locator('[data-id=parentGit]').first().innerText(), fs.realpathSync(tmp))
    await assert.rejects(
      w.evaluate(() => window.shikaki.call('changes', { sid: 1 })),
      /trust/i
    )
    await assert.rejects(
      w.evaluate(() => window.shikaki.call('terminal', { sid: 1, pane: 0 })),
      /trust/i
    )
    await w.locator('[data-id=trustFolder]').click()
    const choice = cli ? 'codex' : 'local'
    await w.locator('[data-id=modelPicker]').click()
    await w.locator('[data-route=' + choice + ']').click()
    await w
      .locator('[data-owner=' + choice + ']')
      .first()
      .click()
    await w.locator('.modelPicker').press('Escape')
    await send(cli ? 'Say Hello Studio.' : '*')
    await w.locator('.assistant').first().waitFor()
    const text = cli ? 'Hello Studio' : 'hello.txt'
    assert.ok((await w.locator('.assistant').first().textContent())?.includes(text))
    const summary = await w.evaluate(async () => (await window.shikaki.call('state')).threads[0])
    assert.deepEqual(Object.keys(summary).sort(), [
      'archived',
      'away',
      'beside',
      'bot',
      'created',
      'id',
      'last',
      'line',
      'model',
      'origin',
      'pinned',
      'project',
      'provider',
      'since',
      'title',
      'unread',
      'updated'
    ])
    await until(w, async () => !(await window.shikaki.call('state')).running.length)
    await picture(w, path.join(tmp, 'chat.png'))
    await w.locator('[data-id=chatMenu]').click()
    await w.locator('.menu [data-id=work]').click()
    await w.locator('.workPanel').waitFor()
    if (!(await w.locator('[data-id=workRequest]').isVisible()))
      await w.locator('.workPanel section header button').first().click()
    await w.locator('[data-id=workRequest]').fill('Check local changes')
    await w.locator('.workPanel .workForm button.primary').first().click()
    await w.locator('.workPanel .workGoal').filter({ hasText: 'Check local changes' }).waitFor()
    assert.ok(await w.locator('[data-id=submitWork]').isDisabled())
    await w.locator('[data-id=workText]').fill('Read hello.txt · OK')
    await w.locator('[data-id=addEvidence]').click()
    await w.locator('.workPanel article.proof').waitFor()
    await w.locator('[data-id=workResult]').fill('Local check passed')
    await w.locator('[data-id=submitWork]').click()
    await w.locator('[data-id=approveWork]').waitFor()
    console.log(tmp)
    await app.close()
    await launch()
    await w.locator('.assistant').waitFor()
    // The work comes back by itself, next to the conversation it belongs to.
    await w.locator('[data-id=approveWork]').click()
    await w.waitForFunction(async () => (await window.shikaki.call('workItem', { sid: 1 })).state === 'done')
    await w.locator('[data-id=closeArea]').click()
    await send(cli ? 'Repeat.' : 'hello')
    await w.locator('.assistant').nth(1).waitFor()
    assert.ok((await w.locator('.assistant').last().textContent())?.includes(text))
    console.log('Resume OK')
    if (!cli) {
      await w.locator('[data-id=files]').click()
      if (!(await w.locator('.explorer').isVisible())) await w.locator('[data-id=treeToggle]').click()
      await w.locator('.explorer button[title="hello.txt"]').first().click()
      await w.locator('.editorPane .cm-content').click()
      await w.locator('.editorPane .cm-content').press('ControlOrMeta+a')
      await w.locator('.editorPane .cm-content').pressSequentially('Edited')
      await w.locator('[data-id=saveFile]').click()
      await w.locator('[data-id=saveFile]').waitFor({ state: 'detached' })
      assert.equal(fs.readFileSync(root + '/hello.txt', 'utf8'), 'Edited')
      await w.locator('[data-id=terminal]').click()
      await w.locator('.xterm').waitFor()
      await w.waitForFunction(() => document.querySelector<HTMLInputElement>('.xterm.focus')!)
      await w.evaluate(() =>
        window.shikaki.call('input', { sid: 1, pane: 0, value: 'echo studio > terminal.txt\r' })
      )
      for (let i = 0; i < 200 && !fs.existsSync(root + '/terminal.txt'); i++)
        await new Promise((ok) => setTimeout(ok, 50))
      assert.ok(fs.existsSync(root + '/terminal.txt'))
      if (!(await w.locator('.explorer').isVisible())) await w.locator('[data-id=treeToggle]').click()
      await picture(w, path.join(tmp, 'work.png'))
      await w.locator('[data-id=settings]').click()
      if (process.platform === 'win32')
        // The frame is drawn by the system there, and has to know which side the theme is on.
        for (const look of ['light', 'dark', 'system']) {
          await w.locator(`[data-theme=${look}]`).click()
          for (let i = 0; i < 100; i++) {
            if ((await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)) === look) break
            await new Promise((ok) => setTimeout(ok, 50))
          }
          assert.equal(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource), look)
        }
      await w.locator('[data-theme=dark]').click()
      await w.locator('.pageMenu [data-id=schedule]').click()
      await w.locator('[data-id=frequency] [data-value=daily]').click()
      await w.locator('[data-id=clock]').fill('10:15')
      await w.locator('[name=body]').fill('*')
      await w.locator('.schedule-panel form .primary').click()
      await w.locator('.schedule-panel .jobItem').waitFor()
      assert.equal((await w.evaluate(() => window.shikaki.call('state'))).jobs[0].expr, '15 10 * * *')
      await picture(w, path.join(tmp, 'jobs.png'))
      if (process.env.TEST_DATABASE_URL) {
        await w.locator('.pageMenu [data-id=org]').click()
        await w.locator('[data-id=createOrg]').click()
        await w.locator('.wayChoice [role=radio]').filter({ hasText: 'PostgreSQL' }).click()
        await w.locator('[name=url]').fill(process.env.TEST_DATABASE_URL)
        await w.locator('[value=check]').click()
        await w.getByText(/v1/).waitFor()
        await require('./dashboard.ts').dashboard(app, w, tmp, home)
      }
      if (await w.locator('[data-id=backToWork]').isVisible()) await w.locator('[data-id=backToWork]').click()
      if (!(await w.locator('.explorer').isVisible())) {
        if (await w.locator('[data-id=treeToggle]').isVisible())
          await w.locator('[data-id=treeToggle]').click()
        else await w.locator('[data-id=files]').click()
      }
      await picture(w, path.join(tmp, 'layout.png'))
      await require('./desktop.ts').exercise(app, w, root, tmp)
      if (process.env.TEST_OFFLINE) {
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1220, 790))
        await w.evaluate(async () => {
          const s = await window.shikaki.call('state')
          await window.shikaki.call('create', { project: s.t!.project, provider: 'offline' })
        })
        await w.reload()
        await w.waitForFunction(() => !!document.querySelector('[data-model-provider=offline]'))
        await send('Write a short Python function that adds two numbers. Show only a fenced code block.')
        await w.locator('.assistant').first().waitFor({ timeout: 65000 })
        await until(w, async () => !(await window.shikaki.call('state')).running.length, undefined, {
          timeout: 65000
        })
        const generated = await w.locator('.assistant').first().textContent()
        assert.match(generated, /def /)
        const usage = await w.locator('.assistant time').first().getAttribute('title')
        assert.match(usage || '', /↑\s*[1-9][\d,]*\s*↓\s*[1-9]/)
        console.log('Offline inference OK')
        await w.locator('[data-id=files]').click()
        if (!(await w.locator('.explorer').isVisible())) await w.locator('[data-id=treeToggle]').click()
        await w.locator('.explorer .fileRow').first().waitFor()
        await picture(w, path.join(process.env.SCENE_DIR || tmp, 'offline.png'))
      }
    }
  } catch (e) {
    console.log(
      (
        await w
          ?.locator('body')
          .textContent()
          .catch(() => '')
      )?.slice(-1400)
    )
    throw e
  } finally {
    await app?.close()
    server.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
