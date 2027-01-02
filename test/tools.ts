const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const http = require('node:http') as typeof import('node:http')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { bridge, memoryVault } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
  memoryVault: (app: import('playwright').ElectronApplication) => Promise<void>
}
/** Waits for what no locator can say. */
async function until(is: () => unknown) {
  const start = Date.now()
  while (!(await is())) {
    if (Date.now() - start > 12000) throw Error('Timed out waiting for ' + String(is))
    await new Promise((next) => setTimeout(next, 25))
  }
}
/** Connects servers of tools, sees what a conversation can reach, and updates the program of an agent. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tools-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  const kept = ['only', 'for', 'the', 'server'].join('-')
  const put = (file: string, body: unknown) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body))
  }
  put(path.join(project, 'hours.js'), 'export const hours = (m) => m / 60\n')
  // What the programs of the agents know. The test must leave these files as they are.
  const theirs = {
    [path.join(home, '.claude.json')]: JSON.stringify({
      mcpServers: { calendar: { command: 'calendar-server', env: { TOKEN: kept } } }
    }),
    [path.join(home, '.codex', 'config.toml')]:
      '[mcp_servers.tickets]\nurl = "https://example.org/tickets"\n\n[mcp_servers.calendar]\ncommand = "other"\n',
    [path.join(project, '.mcp.json')]: '{ not json'
  }
  for (const [file, body] of Object.entries(theirs)) put(file, body)
  claudeDouble(bin)
  put(path.join(bin, 'newest'), '2.2.0')
  const asked: string[] = []
  const registry = http.createServer((q, r) => {
    asked.push(String(q.url))
    r.setHeader('content-type', 'application/json')
    r.end(JSON.stringify({ version: '2.2.0' }))
  })
  await new Promise<void>((ok) => registry.listen(0, '127.0.0.1', ok))
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  store.run("update threads set provider='claude',title='Hours' where id=?", sid)
  require('./fixtureTrust.ts')(store, project)
  store.set('active', sid)
  // An update of the app stopped this one in the middle of its work.
  const stopped: number = Number(store.create(store.thread(sid).project))
  store.run("update threads set provider='claude',title='Stopped' where id=?", stopped)
  store.add(stopped, 'user', 'Build it')
  store.run("insert into tasks(sid,body,files,state) values(?,'Build it','[]','running')", stopped)
  store.set('parked', { version: '0.0.1', at: Date.now(), sids: [stopped], body: 'Please go on, who' })
  store.db.close()
  const env: Record<string, string | undefined> = { ...process.env }
  // These would lead to the settings of the person who runs the test.
  delete env.CLAUDE_CONFIG_DIR
  delete env.CODEX_HOME
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: {
      ...(env as Record<string, string>),
      LANG: 'ja_JP.UTF-8',
      HOME: home,
      PATH: bin + path.delimiter + process.env.PATH,
      SHIKAKI_HOME: home,
      SHIKAKI_TEST_AI: '1',
      SHIKAKI_CLI_PATH: bin,
      SHIKAKI_DISABLE_LOCAL_MODEL: '1',
      SHIKAKI_TEST_REGISTRY: `http://127.0.0.1:${(registry.address() as import('node:net').AddressInfo).port}`,
      SHELL: '/bin/sh'
    }
  })
  await memoryVault(app)
  const page = await app.firstWindow()
  try {
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const call = bridge(page)
    const state = () => call('state')
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    const group = id('toolServers')
    const menu = async (name: string, item: string) => {
      await group.locator(`[data-id=serverMenu][title$="${name}"]`).click()
      await id(item).click()
    }
    const send = async (text: string) => {
      const box = writing(page)
      await box.fill(text)
      await box.press('Enter')
      await until(async () => (await state()).messages.at(-1)?.role === 'assistant')
      await until(async () => !(await state()).running.length)
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    const spoken = () =>
      fs.existsSync(path.join(bin, 'log')) ? fs.readFileSync(path.join(bin, 'log'), 'utf8') : ''
    await until(() => spoken().includes('Please go on, who'))
    await until(async () => !(await state()).running.length)
    await page.locator('.session', { hasText: 'Stopped' }).first().click()
    await page.locator('.entry.assistant', { hasText: 'said 1' }).waitFor()
    await shot('tools-went-on')
    await page.locator('.session', { hasText: 'Hours' }).first().click()
    await until(async () => (await state()).t?.id === sid)
    await id('settings').click()
    await page.locator('.pageMenu [data-id=providers]').click()
    await group.waitFor()
    await group.scrollIntoViewIfNeeded()
    await shot('tools-none')

    // What the page of a server says is pasted. What cannot be read says why.
    await id('addServer').click()
    const dialog = page.locator('.modal').last()
    const area = dialog.locator('textarea')
    await area.fill('https://' + 'someone:word' + '@example.org/mcp')
    await dialog.locator('li[data-failed]').waitFor()
    assert.ok(await id('confirmServers').isDisabled())
    await area.fill(
      JSON.stringify({
        mcpServers: {
          notes: { command: 'notes-server', args: ['--fast'], env: { NOTES_KEY: kept } },
          broken: { command: 'nowhere' },
          maps: { type: 'sse', url: 'https://example.org/maps' }
        }
      })
    )
    await dialog.locator('li code', { hasText: 'notes-server --fast' }).waitFor()
    assert.equal(await dialog.locator('li').count(), 3)
    assert.ok(!(await dialog.locator('ul').innerText()).includes(kept))
    await shot('tools-paste')
    await id('confirmServers').click()
    await dialog.waitFor({ state: 'detached' })
    await group.locator('[role=switch]').nth(2).waitFor()
    assert.ok(!(await group.innerText()).includes(kept))
    // The same name is not taken twice.
    await id('addServer').click()
    await area.fill('claude mcp add notes -- npx other-server')
    await dialog.locator('li[data-known=true]').waitFor()
    assert.ok(await id('confirmServers').isDisabled())

    // By hand, with a key.
    await id('serverByHand').click()
    await dialog.locator('input[name=server]').fill('no spaces')
    assert.equal(await dialog.locator('input[name=server]').getAttribute('aria-invalid'), 'true')
    await dialog.locator('input[name=server]').fill('diary')
    await dialog.locator('input[name=command]').fill('diary-server')
    await dialog.locator('textarea[name=args]').fill('--folder\n/tmp/a diary')
    await id('addPair').click()
    await dialog.locator('fieldset input').first().fill('DIARY_KEY')
    await dialog.locator('fieldset input[type=password]').fill(kept)
    await shot('tools-form')
    await id('saveServer').click()
    await dialog.waitFor({ state: 'detached' })
    // The stored key is never shown again, and it stays when nothing is typed.
    await menu('diary', 'editServer')
    assert.equal(await dialog.locator('fieldset input[type=password]').inputValue(), '')
    await dialog.locator('input[name=server]').fill('journal')
    await id('saveServer').click()
    await dialog.waitFor({ state: 'detached' })
    await group.getByText('journal', { exact: true }).waitFor()
    await group.getByRole('switch', { name: 'maps' }).click()
    await until(async () => !(await call('servers')).find((x) => x.name === 'maps')!.on)

    // What Claude Code and Codex know is copied, and their files stay as they are.
    await id('takeServers').click()
    await dialog.locator('li').first().waitFor()
    assert.equal(await dialog.locator('li').count(), 3)
    await dialog.locator('p code', { hasText: '.mcp.json' }).waitFor()
    await dialog.locator('li', { hasText: 'calendar-server' }).locator('input').check()
    assert.ok(await dialog.locator('li', { hasText: 'other' }).locator('input').isDisabled())
    await dialog.locator('li', { hasText: 'tickets' }).locator('input').check()
    await shot('tools-take')
    await id('confirmServers').click()
    await dialog.waitFor({ state: 'detached' })
    await group.getByText('tickets', { exact: true }).waitFor()
    for (const [file, body] of Object.entries(theirs)) assert.equal(fs.readFileSync(file, 'utf8'), body)
    await menu('tickets', 'dropServer')
    await shot('tools-drop')
    await id('acceptDecision').click()
    await group.getByText('tickets', { exact: true }).waitFor({ state: 'detached' })
    await group.scrollIntoViewIfNeeded()
    await shot('tools-list')
    assert.ok(!fs.readFileSync(path.join(home, 'studio.db')).includes(kept))

    // A newer program is found, and it is replaced only after a yes.
    await id('checkVersions').click()
    await id('version').waitFor()
    assert.deepEqual(asked, ['/@anthropic-ai/claude-code/latest'])
    await id('updateProgram').scrollIntoViewIfNeeded()
    await shot('tools-version')
    await id('updateProgram').click()
    await page.getByText('claude update').first().waitFor()
    assert.ok(!fs.existsSync(path.join(bin, 'version')))
    await id('acceptDecision').click()
    await id('updateProgram').waitFor({ state: 'detached' })
    assert.equal(fs.readFileSync(path.join(bin, 'version'), 'utf8'), '2.2.0')
    await until(async () => (await id('version').innerText()).startsWith('2.2.0'))

    // A conversation says what it can reach, and what it cannot.
    await page.keyboard.press('Escape')
    await send('who')
    await id('unlinked').waitFor()
    assert.equal(await id('unlinked').getAttribute('title'), 'broken')
    await shot('tools-unlinked')
    await id('unlinked').click()
    const source = (name: string) => dialog.locator('li[data-state]', { hasText: name })
    await source('notes').waitFor()
    assert.equal(await source('notes').getAttribute('data-state'), 'on')
    assert.equal(await source('broken').getAttribute('data-state'), 'failed')
    assert.equal(await source('mine').getAttribute('data-state'), 'login')
    assert.equal(await source('maps').count(), 0)
    await source('notes').locator('.sourceTitle').click()
    await source('notes').locator('li code', { hasText: 'look_up' }).waitFor()
    await shot('tools-sources')
    await source('broken').locator('[data-id=relink]').click()
    await until(async () => source('broken').locator('[data-id=relink]').isEnabled())
    assert.equal(await source('broken').getAttribute('data-state'), 'failed')
    fs.writeFileSync(path.join(bin, 'mended'), '')
    await source('broken').locator('[data-id=relink]').click()
    await until(async () => (await source('broken').getAttribute('data-state')) === 'on')
    // A skill goes to the request.
    await dialog.locator('.sourceSkills button', { hasText: '/review' }).click()
    await dialog.waitFor({ state: 'detached' })
    assert.equal(await writing(page).inputValue(), '/review ')
    await id('unlinked').waitFor({ state: 'detached' })

    // Reading only means no tools from outside, and it says so.
    await call('access', { sid, access: 'read' })
    await until(async () => (await state()).access === 'read')
    await id('chatMenu').click()
    await id('tools').click()
    await dialog.locator('p.quiet').first().waitFor()
    assert.equal(await dialog.locator('li[data-state]').count(), 0)
    await shot('tools-read')
    await id('serverSettings').click()
    await group.waitFor()
    await page.setViewportSize({ width: 720, height: 800 })
    await group.scrollIntoViewIfNeeded()
    await shot('tools-narrow')
    process.stdout.write('Tools OK\n')
  } catch (error) {
    if (process.env.SCENE_DIR)
      await page
        .screenshot({ path: path.join(process.env.SCENE_DIR, 'tools-error.png') })
        .catch(() => undefined)
    throw error
  } finally {
    await app.close()
    registry.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
