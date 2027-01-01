const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path')
const until = require('./until.ts')
async function main() {
  const home = fs.mkdtempSync(
      path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'shikaki-controls-')
    ),
    root = home + '/Studio'
  let app
  try {
    fs.mkdirSync(root)
    fs.writeFileSync(root + '/.hidden', 'sample')
    fs.writeFileSync(root + '/notes.md', 'First\nSecond\nThird\n')
    const s = require('../dist/main/storage/store.js').open(home + '/studio.db')
    s.project(fs.realpathSync(root))
    require('./fixtureTrust.ts')(s, fs.realpathSync(root))
    s.run("update threads set provider='local', title='Studio' where id=1")
    s.add(1, 'user', 'retry example')
    s.add(1, 'failed', 'Example')
    require('../dist/main/sessions/jobs.js').jobs(s)
    s.run(
      "insert into jobs(sid,body,kind,expr,zone,catchup,due,provider,model) values(1,'Finished','once','2020-01-01T12:00:00Z','UTC',0,null,'local','previous')"
    )
    s.run(
      "insert into tasks(sid,body,files,state,job,slot) values(1,'Finished','[]','done',1,?)",
      Date.parse('2020-01-01T12:00:00Z')
    )
    s.db.close()
    const bin = path.join(home, 'bin')
    fs.mkdirSync(bin)
    if (process.platform !== 'win32') {
      fs.writeFileSync(
        bin + '/opencode',
        '#!/bin/sh\ncase "$1" in\n--version) echo "Test 1.0";;\n--help) echo "login status";;\nlogin) echo "Logged in";;\nmodels) echo "sample/model";;\nesac\n',
        { mode: 0o700 }
      )
      fs.writeFileSync(bin + '/crush', '#!/bin/sh\necho TestShell\nread line\n', { mode: 0o700 })
    }
    app = await _electron.launch({
      args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
      env: {
        ...process.env,
        PATH: bin + path.delimiter + process.env.PATH,
        HOME: home,
        SHELL: '/bin/sh',
        SHIKAKI_HOME: home,
        CODEX_HOME: home + '/cli'
      }
    })
    const w = await app.firstWindow()
    w.setDefaultTimeout(20000)
    const errors: string[] = []
    w.on('pageerror', (e) => errors.push(e.message))
    const l = (selector: string) => w.locator(selector),
      click = (key: string) => l('[data-id="' + key + '"]').click()
    const call: import('../shared/ipc').Bridge['call'] = require('./fixtures.ts').bridge(w)
    await app.evaluate(({ shell, clipboard }) => {
      Object.defineProperty(clipboard, 'writeText', {
        value: (text: string) => {
          globalThis.text = text
        }
      })
      Object.defineProperty(shell, 'openExternal', {
        value: async (url: string) => {
          globalThis.link = url
        }
      })
      globalThis.fetch = async (url) => {
        if (String(url) !== 'https://example.org/update') throw Error('Unexpected request')
        return Response.json({ version: '8.0.0', url: 'https://example.org/next' })
      }
    })
    await click('settings')
    await l('[data-id=locale]').selectOption('en')
    await click('backToWork')
    if (process.platform !== 'win32') {
      assert.equal(await app.evaluate(() => process.env.PATH!.split(':')[0]), bin)
      assert.deepEqual(await call('probe', { provider: 'opencode' }), { version: 'Test 1.0', status: true })
      assert.deepEqual((await call('state')).models.opencode, ['sample/model'])
      await app.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
      }, bin + '/opencode')
      await call('rpc', { provider: 'MCP', args: ['demo'] })
      assert.equal((await call('state')).rpc[1], fs.realpathSync(bin + '/opencode'))
    }
    await l('[data-state=failed]').first().waitFor()
    await click('retry')
    const draft = l('main .composer textarea')
    assert.equal(await draft.inputValue(), 'retry example')
    const resize = l('aside [role=separator]')
    assert.equal(await resize.getAttribute('aria-valuenow'), '300')
    await resize.press('ArrowRight')
    await l('button[data-mode=chat]').click()
    await l('button[data-mode=chat][aria-checked=true]').waitFor()
    await l('button[data-mode=chat]').press('End')
    await l('.chatTab.on').filter({ hasText: 'Studio' }).waitFor()
    assert.equal(await resize.getAttribute('aria-valuenow'), '316')
    await l('button[data-mode=development]').press('ArrowLeft')
    await l('button[data-mode=inbox][aria-checked=true]').waitFor()
    await l('button[data-mode=inbox]').press('Home')
    await l('button[data-mode=chat][aria-checked=true]').waitFor()
    assert.equal(await draft.inputValue(), 'retry example')
    assert.ok(await l('.modelChip [data-provider=local] svg').isVisible())
    await click('modelPicker')
    if (process.platform !== 'win32') assert.equal(await l('[data-route=opencode] svg').count(), 1)
    await l('[data-route=Anthropic]').click()
    assert.equal((await call('state')).t!.provider, 'local')
    await l('.pickHead input').fill('Sonnet Anthropic')
    await l('.pickHead input').press('ArrowDown')
    await l('.pickList button:focus').press('Enter')
    await until(w, async () => (await window.shikaki.call('state')).t?.model === 'claude-sonnet-5-6')
    if (process.env.SCENE_DIR) await picture(w, process.env.SCENE_DIR + '/picker.png')
    await click('undoModel')
    await until(w, async () => (await window.shikaki.call('state')).t?.provider === 'local')
    await l('.modelPicker').press('Escape')
    await resize.press('ArrowLeft')
    console.log('Mode navigation, shared sidebar width, draft and provider marks OK')
    await click('chatMenu')
    await l('.menu [data-id=search]').click()
    await l('.searchPane input[type=search]').fill('retry')
    await l('.searchPane input[type=search]').press('Enter')
    await l('.searchPane .searchHit button').first().click()
    await l('[data-message].found').filter({ hasText: 'retry example' }).waitFor()
    if (!(await l('.explorer').isVisible())) await click('treeToggle')
    await click('fileMenu')
    await l('.menu [role=menuitemcheckbox]').filter({ hasText: 'Hidden files' }).click()
    await l('.explorer button[title=".hidden"]').waitFor()
    fs.writeFileSync(root + '/added.txt', 'Added')
    await click('fileMenu')
    await l('.menu [role=menuitem]').filter({ hasText: 'Refresh' }).click()
    await l('.explorer button[title="added.txt"]').click()
    if (!(await l('.explorer').isVisible())) await click('treeToggle')
    await click('fileMenu')
    await l('.menu [data-id=find-content]').click()
    await l('.explorer input[type=search]').fill('Third')
    await l('.explorer .fileRow').filter({ hasText: 'notes.md' }).click()
    await l('.cm-content').filter({ hasText: 'Third' }).waitFor()
    await until(w, () => document.querySelector<HTMLInputElement>('.cm-activeLine')?.textContent === 'Third')
    await l('.cm-content').press('Control+Shift+Tab')
    await l('[role=tab][aria-selected=true]').filter({ hasText: 'added.txt' }).waitFor()
    await l('.cm-content').press('Control+Tab')
    await l('[role=tab][aria-selected=true]').filter({ hasText: 'notes.md' }).waitFor()
    await l('.cm-content').press('Control+Shift+Tab')
    await l('[role=tab][aria-selected=true]').filter({ hasText: 'added.txt' }).waitFor()
    await l('.cm-content').press('Control+3')
    await l('[role=tab][aria-selected=true]').filter({ hasText: 'notes.md' }).waitFor()
    await l('.cm-content').press('Control+2')
    await l('[role=tab][aria-selected=true]').filter({ hasText: 'added.txt' }).waitFor()
    await l('[role=tab][aria-selected=true]').click({ button: 'right' })
    await l('.menu [role=menuitem]').filter({ hasText: 'Move right' }).click()
    await until(w, () => /added/.test([...document.querySelectorAll('.tabChip')].at(-1)?.textContent ?? ''))
    await l('[role=tab][aria-selected=true]').press('Alt+ArrowLeft')
    await until(w, () => /added/.test(document.querySelectorAll('.tabChip')[1]?.textContent ?? ''))
    await app.evaluate(({ shell }) => {
      Object.defineProperty(shell, 'trashItem', {
        value: async (path: string) => {
          if (!path.endsWith('/Studio/added.txt')) throw Error('Expected fixture')
          await process.getBuiltinModule('node:fs/promises').unlink(path)
        }
      })
    })

    await click('editorMenu')
    await l('.menu [data-id=trash]').click()
    await click('acceptDecision')
    await l('[role=tab]').filter({ hasText: 'added.txt' }).waitFor({ state: 'detached' })
    assert.ok(!fs.existsSync(root + '/added.txt'))
    if (!(await l('.explorer').isVisible())) await click('treeToggle')
    await click('fileMenu')
    await l('.menu [role=menuitem]').filter({ hasText: 'Undo file operation' }).click()
    await click('acceptDecision')
    await l('[role=tab][aria-selected=true]').filter({ hasText: 'added.txt' }).waitFor()
    assert.equal(fs.readFileSync(root + '/added.txt', 'utf8'), 'Added')
    await click('closeArea')
    await l('.workArea').waitFor({ state: 'hidden' })
    await click('palette')
    await l('[data-command=copySession]').click()
    assert.equal(await app.evaluate(() => globalThis.text), '1')
    await click('palette')
    await l('[data-command=new]').click()
    await until(w, async () => (await window.shikaki.call('state')).t?.id === 2)
    await l('[data-id=chatTitle]').filter({ hasText: 'New chat' }).waitFor()
    await l('.session').nth(1).waitFor()
    await draft.press('Control+2')
    await until(w, async () => (await window.shikaki.call('state')).t?.id === 1)
    await l('[data-id=chatTitle]').filter({ hasText: 'Studio' }).waitFor()
    console.log('failure, retry draft, search jump, tree refresh and editor navigation OK')
    await click('chatSchedule')
    await l('#chatJobs [data-id=lastRun]').waitFor()
    assert.equal(await l('#chatJobs .jobWarning').count(), 0)
    assert.equal(await l('#chatJobs [data-id=restoreModel]').count(), 0)
    await click('manageSchedule')
    const finished = l('.schedule-panel .jobItem').filter({ hasText: 'Finished' })
    const rerun = finished.locator('[data-id=now]')
    await rerun.waitFor()
    assert.ok(await rerun.isDisabled())
    assert.match(await finished.innerText(), /model changed.*run again/i)
    assert.equal(await finished.locator('[role=alert]').count(), 0)
    if (process.env.SCENE_DIR) await picture(w, process.env.SCENE_DIR + '/rerun.png')
    await finished.locator('[data-id=restoreModel]').click()
    await finished.locator('[data-id=now]:enabled').waitFor()
    assert.equal((await call('state')).t?.model, 'previous')
    assert.equal((await call('state')).runs.length, 1)
    assert.doesNotMatch(await finished.innerText(), /model changed/i)
    await click('backToWork')
    await click('chatSchedule')
    await call('unschedule', { id: 1 })
    await click('quickAdd')
    await w.keyboard.press('Escape')
    await Promise.all([w.waitForEvent('load'), draft.press('Control+r')])
    await l('.composer textarea').waitFor()
    await call('provider', { sid: 1, provider: 'local', model: '', effort: 'high' })
    const later = new Date(Date.now() + 7200000)
    await w.clock.setFixedTime(later)
    await click('chatSchedule')
    await click('quickAdd')
    const pop = l('#chatJobs')
    const scheduled = pop.locator('[type=datetime-local]')
    const expected = new Date(later.getTime() + 3600000)
    assert.equal(
      await scheduled.inputValue(),
      new Date(expected.getTime() - expected.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    )
    const advance = async (hours: number) => {
      const now = later.getTime() + hours * 3600000
      await w.clock.setFixedTime(new Date(now))
      const next = new Date(now + 3600000)
      return new Date(next.getTime() - next.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    }
    await w.keyboard.press('Escape')
    const reopened = await advance(2)
    await click('chatSchedule')
    assert.equal(await scheduled.inputValue(), reopened)
    await pop.locator('textarea').fill('Pending')
    await pop.locator('form .row').last().locator('button').first().click()
    const resumed = await advance(4)
    await click('quickAdd')
    assert.equal(await scheduled.inputValue(), resumed)
    assert.equal(await pop.locator('textarea').inputValue(), 'Pending')
    await scheduled.fill('2035-07-01T17:30')
    await pop.locator('form .row').last().locator('button').first().click()
    await click('quickAdd')
    assert.equal(await scheduled.inputValue(), '2035-07-01T17:30')
    await w.clock.setFixedTime(new Date())
    await pop.locator('[role=group] button').nth(1).click()
    await pop.locator('[type=time]').fill('11:20')
    await pop.locator('.quickWeek button').nth(4).click()
    await pop.locator('.quickWeek button').nth(2).click()
    await pop.locator('textarea').fill('Check releases')
    await click('manageSchedule')
    await l('[name=body]').fill('Longer plan')
    await l('[data-id=frequency] [data-value=once]').click()
    await l('[type=datetime-local]:visible').fill('2035-01-01T14:30')
    await w.evaluate(() =>
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true })
      )
    )
    await l('.schedule-panel').waitFor()
    await w.keyboard.press('Escape')
    await click('chatSchedule')
    assert.equal(await pop.locator('textarea').inputValue(), 'Check releases')
    assert.equal(await pop.locator('[type=time]').inputValue(), '11:20')
    await click('manageSchedule')
    assert.equal(await l('[name=body]').inputValue(), 'Longer plan')
    assert.equal(await l('[type=datetime-local]:visible').inputValue(), '2035-01-01T14:30')
    await l('[data-id=frequency] [data-value=weekday]').click()
    await click('backToWork')
    await click('chatSchedule')
    if (process.env.SCENE_DIR) await picture(w, process.env.SCENE_DIR + '/quick.png')
    await pop.locator('.primary').click()
    await pop.locator('li').filter({ hasText: 'Check releases' }).waitFor()
    assert.equal((await call('state')).jobs[0].expr, '20 11 * * 2,4')
    assert.equal(await l('.scheduleTrigger b').innerText(), '1')
    await w.keyboard.press('Escape')
    await call('provider', { sid: 1, provider: 'local', model: 'different', effort: '' })
    await w.reload()
    await l('.composer .jobWarning').waitFor()
    await click('chatSchedule')
    if (process.env.SCENE_DIR) await picture(w, process.env.SCENE_DIR + '/schedule-model.png')
    await click('restoreModel')
    await l('.composer .jobWarning').waitFor({ state: 'hidden' })
    assert.equal((await call('state')).t!.model, (await call('state')).jobs[0].model)
    assert.equal((await call('state')).t!.effort, 'high')
    await pop.locator('li button').click()
    await click('cancelDecision')
    assert.equal((await call('state')).jobs.length, 1)
    await click('chatSchedule')
    await click('quickAdd')
    await pop.locator('[role=group] button').last().click()
    await pop.locator('input[type=number]').fill('75')
    await pop.locator('textarea').fill('Interval')
    await pop.locator('.primary').click()
    await pop.locator('li').filter({ hasText: 'Interval' }).waitFor()
    assert.equal((await call('state')).jobs.find((job) => job.kind === 'interval')?.expr, '75')
    await pop.locator('li').filter({ hasText: 'Interval' }).locator('button').click()
    await click('acceptDecision')
    await until(w, async () => (await window.shikaki.call('state')).jobs.length === 1)
    await click('chatSchedule')
    await click('manageSchedule')
    await l('.schedule-panel .jobItem [data-id=cancelJob]').click()
    await click('acceptDecision')
    await until(w, async () => !(await window.shikaki.call('state')).jobs.length)
    await l('[name=body]').fill('check')
    await l('.schedule-panel form .primary').click()
    await l('.schedule-panel .jobItem [data-id=cancelJob]').click()
    await click('acceptDecision')
    await until(w, async () => !(await window.shikaki.call('state')).jobs.length)
    await l('.pageMenu [data-category=plugins]').click()
    for (const plugin of ['review', 'ocean', 'count']) {
      await app.evaluate(
        ({ dialog }, file) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
        },
        path.resolve('examples/' + plugin + '.json')
      )
      await click('importPlugin')
      await l('dialog.approval[open] .primary').click()
      const name = plugin[0].toUpperCase() + plugin.slice(1)
      await until(
        w,
        async (name: string) => (await window.shikaki.call('state')).plugins.some((p) => p.name === name),
        name
      )
      if (name === 'Review') {
        const item = l('.pluginItem').filter({ hasText: 'Review' })
        await item
          .getByText(/Review checklist/)
          .first()
          .waitFor()
        await item.getByRole('button', { name: 'Use in chat', exact: true }).click()
        await until(w, () =>
          document.querySelector<HTMLInputElement>('.composer textarea')!.value.startsWith('Review')
        )
        await click('settings')
        await l('.pageMenu [data-category=plugins]').click()
      }
      if (name === 'Count') {
        const original = await draft.inputValue()
        assert.ok(original.startsWith('Review'))
        await click('tryTool')
        const result = l('[data-id=toolResult]')
        await result.waitFor()
        if (process.env.SCENE_DIR) await picture(w, process.env.SCENE_DIR + '/plugin-result.png')
        assert.equal(await draft.inputValue(), original)
        await click('replaceTool')
        assert.equal(await draft.inputValue(), await result.innerText())
        await click('replaceTool')
        assert.equal(await draft.inputValue(), original)
        await l('[data-id=deletePlugin]').first().click()
        await click('cancelDecision')
        assert.equal((await call('state')).plugins.length, 3)
      }
      if (name === 'Ocean') {
        const item = l('.pluginItem').filter({ hasText: 'Ocean' })
        await item.getByRole('button', { name: 'Use theme', exact: true }).click()
        await until(w, () => document.documentElement.style.getPropertyValue('--bg') === '#102438')
      }
    }
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    }, path.resolve('examples/daily.json'))
    await click('importPlugin')
    await l('dialog.approval[open] .primary').click()
    await l('.pageMenu [data-id=schedule]').click()
    await click('template')
    assert.equal(await l('[name=body]').inputValue(), 'README')
    assert.equal((await call('state')).jobs.length, 0)
    await l('.pageMenu [data-category=about]').click()
    const about = await l('.settings-panel .sheet').innerText()
    assert.ok(about.includes(require('../dist/shared/identity').copyright))
    assert.ok(about.includes('SignPath Foundation'))
    if (process.env.ABOUT_SCREEN) await w.screenshot({ path: process.env.ABOUT_SCREEN })
    await l('.pageMenu [data-category=update]').click()
    await l('input[name=url]:visible').fill('https://example.org/update')
    await l('input[name=url]:visible').press('Enter')
    await l('.updateCard')
      .filter({ hasText: /8\.0\.0/ })
      .waitFor()
    await l('.updateCard .primary').click()
    assert.equal(await app.evaluate(() => globalThis.link), 'https://example.org/next')
    const fixture: typeof import('./updateFixture').fixture = require('./updateFixture.ts').fixture
    const { source, release, bytes } = fixture()
    const config = path.join(home, 'channel.json')
    fs.writeFileSync(config, JSON.stringify(source))
    await app.evaluate(
      ({ dialog }, { config, source, release, bytes }) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [config] })
        dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
        globalThis.fetch = async (url) => {
          if (String(url) === source.url) return Response.json(release)
          if (String(url) === release.url) return new Response(bytes)
          throw Error('Unexpected update URL')
        }
      },
      { config, source, release, bytes }
    )
    await l('.settings-panel .group button').filter({ hasText: 'Import' }).click()
    await click('autoUpdate')
    await l('[data-id=installUpdate]').waitFor()
    assert.equal((await call('update', { action: 'status' })).phase, 'ready')
    assert.ok((await l('.updateCard').innerText()).includes(release.notes))
    if (process.env.SCENE_DIR) {
      await w.locator('.toasts .toast').first().waitFor({ state: 'hidden' })
      await picture(w, path.join(process.env.SCENE_DIR, 'updates.png'))
    }
    await click('backToWork')
    await l('.updateBadge').click()
    await l('[data-id=installUpdate]').waitFor()
    await click('autoUpdate')
    await until(w, async () => !(await window.shikaki.call('update', { action: 'status' })).auto)
    console.log('Signed background update, badge and opt-out OK')
    await click('backToWork')
    await click('modelPicker')
    await l('[data-route="@Count"]').click()
    await l('[data-owner="@Count"]').click()
    await l('.modelPicker').press('Escape')
    await until(w, async () => (await window.shikaki.call('state')).t?.provider === '@Count')
    await draft.fill('abc')
    await draft.press('Enter')
    await until(w, async () => (await window.shikaki.call('state')).messages.at(-1)!.body === '3')
    console.log('schedule removal, plugin panel, command, theme, provider and mock update OK')
    await click('terminal')
    const pane = l('.terminalPane[data-pane="0"]')
    await pane.locator('.xterm.focus').waitFor()
    await until(
      w,
      () =>
        document.querySelector<HTMLElement>('.terminalPane[data-pane="0"] .xterm-screen')!.offsetWidth <=
        document.querySelector<HTMLElement>('.terminalPane[data-pane="0"] .terminalScreen')!.clientWidth
    )
    const startWidth = await pane.locator('.xterm-screen').evaluate((el) => (el as HTMLElement).offsetWidth)
    await click('addTab')
    await l('.menu [data-id=add-terminal]').click()
    await l('[role=tab][data-tab=terminal]').nth(1).click({ button: 'right' })
    await l('.menu [data-id=splitTab]').click()
    await until(
      w,
      (width: number) =>
        document.querySelector<HTMLElement>('.terminalPane[data-pane="0"] .xterm-screen')!.offsetWidth <
        width,
      startWidth
    )
    await l('.tabChip').filter({ hasText: 'Terminal 2' }).locator('.closeTab').click()
    await click('acceptDecision')
    await until(
      w,
      (width: number) =>
        document.querySelector<HTMLElement>('.terminalPane[data-pane="0"] .xterm-screen')!.offsetWidth >=
        width - 10,
      startWidth
    )
    const input = (value: string) => call('input', { sid: 1, pane: 0, value })
    await input("printf 'marker\\nmarker\\n'\r")
    await until(w, () =>
      document
        .querySelector<HTMLElement>('.terminalPane[data-pane="0"] .xterm-rows')
        ?.innerText.includes('marker')
    )
    await pane.locator('[data-id=terminalMenu]').click()
    await l('.menu [role=menuitem]').filter({ hasText: 'Copy session ID' }).click()
    assert.equal(await app.evaluate(() => globalThis.text), '1:0')
    await pane.locator('[data-id=terminalMenu]').click()
    await l('.menu [role=menuitem]').filter({ hasText: 'Search' }).click()
    const search = pane.locator('input[type=search]')
    await search.fill('marker')
    await search.press('Enter')
    await search.press('Shift+Enter')
    await pane.locator('.terminalBar button[title=Close]').click()
    await pane.locator('.xterm textarea').focus()
    const shortcut = process.platform === 'darwin' ? 'Meta+' : 'Control+Shift+'
    await pane.locator('.xterm textarea').press(shortcut + 'a')
    await pane.locator('.xterm textarea').press(shortcut + 'c')
    assert.match(await app.evaluate(() => globalThis.text), /marker/)
    await pane.locator('[data-id=terminalMenu]').click()
    await l('.menu [role=menuitem]').filter({ hasText: 'Clear terminal' }).click()
    await until(
      w,
      () =>
        !document
          .querySelector<HTMLElement>('.terminalPane[data-pane="0"] .xterm-rows')!
          .innerText.includes('marker')
    )
    await input('exit\r')
    await pane.locator('[data-id=reconnect]').waitFor()
    await pane.locator('[data-id=reconnect]').click()
    await pane.locator('.xterm.focus').waitFor()
    await pane.locator('.xterm textarea').evaluate((el) => {
      const data = new DataTransfer()
      data.setData('text/plain', 'echo restored')
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await pane.locator('.xterm textarea').press('Enter')
    await until(w, () =>
      document
        .querySelector<HTMLElement>('.terminalPane[data-pane="0"] .xterm-rows')!
        .innerText.includes('restored')
    )
    await input("printf '\\033c'; echo https://example.org/docs\r")
    const urlRow = pane
      .locator('.xterm-rows > div')
      .filter({ hasText: /^https:\/\/example.org\/docs/ })
      .first()
    await urlRow.waitFor()

    const target = await urlRow.boundingBox()
    assert.ok(target)
    if (!target) throw Error('missing link')
    await w.mouse.move(target.x + 24, target.y + 4)
    await w.waitForTimeout(280)
    await w.mouse.click(target.x + 24, target.y + 4)
    await click('cancelDecision')
    assert.equal(await app.evaluate(() => globalThis.link), 'https://example.org/next')

    await l('.verify').waitFor({ state: 'detached' })
    const nextLink = await urlRow.boundingBox()
    if (!nextLink) throw Error('missing link')
    await w.mouse.move(nextLink.x + 24, nextLink.y + 40)
    await w.waitForTimeout(100)
    await w.mouse.move(nextLink.x + 44, nextLink.y + 4, { steps: 4 })
    await w.waitForTimeout(300)
    await w.mouse.click(nextLink.x + 44, nextLink.y + 4)
    await click('acceptDecision')
    await l('.verify').waitFor({ state: 'detached' })
    assert.equal(await app.evaluate(() => globalThis.link), 'https://example.org/docs')
    await pane.locator('[data-id=terminalMenu]').click()
    await l('.menu [role=menuitem]').filter({ hasText: 'Stop' }).click()
    await pane.locator('[data-id=reconnect]').waitFor()
    if (process.platform !== 'win32') {
      await assert.rejects(call('terminal', { sid: 1, pane: 0, agent: 'crush' }), /write access/)
      await call('terminal', { sid: 1, pane: 0, agent: 'crush', accepted: true })
      await until(w, () =>
        document
          .querySelector<HTMLElement>('.terminalPane[data-pane="0"] .xterm-rows')!
          .innerText.includes('TestShell')
      )
      await input('done\r')
    }
    console.log('terminal copy, search, clear, exit and restart OK')
    await click('settings')
    await click('connectors')
    await l('[data-service=webhook]').click()
    const form = l('[data-id=connectDialog]')
    await form.locator('[name=target]').fill('support')
    await form.locator('[name=base]').fill('ftp://example.org')
    await click('saveConnection')
    const failure = l('.toast[data-kind=error]').first()
    await failure.locator('.iconButton').click()
    await failure.waitFor({ state: 'detached' })
    assert.ok(await form.isVisible(), 'closing a message must leave the window open')
    await w.keyboard.press('Escape')
    await click('acceptDecision')
    await form.waitFor({ state: 'detached' })
    console.log('messages above an open window OK')
    await l('.pageMenu [data-category=about]').click()
    await click('restartGuide')
    await l('.welcome').waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await app?.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
