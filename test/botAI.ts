const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { bridge, program } = require('./fixtures.ts') as {
  program: (file: string, text: string) => string
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
/** Gives bots other AIs than Claude Code and Codex, and looks at what the person is told about them. */
async function main() {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'botAI-'))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project, { recursive: true })
  fs.mkdirSync(bin)
  // Every one of them is the same stand-in. Some only work in a terminal, and some cannot take the tools.
  const programs =
    'claude codex opencode gemini copilot cursor-agent qwen kimi goose cline droid grok aider amp crush vibe'
  for (const name of programs.split(' ')) {
    const file = path.join(bin, name)
    // On Windows a program is a wrapper, the way npm writes it.
    if (process.platform === 'win32')
      program(
        file,
        `if (process.argv[2] === 'models') console.log('big/pickle\\nsmall/pickle')
else { process.argv.splice(2); require(${JSON.stringify(path.resolve('test/acpDouble.ts'))}) }`
      )
    else
      fs.writeFileSync(
        file,
        `#!/bin/sh\n[ "$1" = models ] && { printf 'big/pickle\\nsmall/pickle\\n'; exit; }\nexec '${process.execPath}' '${path.resolve('test/acpDouble.ts')}'\n`,
        { mode: 0o755 }
      )
  }
  const service = http.createServer(async (req, res) => {
    let data = ''
    for await (const c of req) data += c
    const { messages } = JSON.parse(data)
    const first = messages.length === 1
    const message = first
      ? {
          tool_calls: [
            { id: 'a', function: { name: 'remember', arguments: '{"text":"Hours are rounded to the half"}' } }
          ]
        }
      : { content: '覚えました。' }
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ choices: [{ message }] }))
  })
  await new Promise<void>((ok) => service.listen(0, '127.0.0.1', ok))
  const { port } = service.address() as import('node:net').AddressInfo
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(fs.realpathSync(project)))
  store.run("update threads set provider='Ollama' where id=?", sid)
  require('./fixtureTrust.ts')(store, fs.realpathSync(project))
  store.set('active', sid)
  store.set('Ollama', { url: `http://127.0.0.1:${port}/v1/chat/completions` })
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
    page.setDefaultTimeout(20000)
    page.on('pageerror', (error) => {
      throw error
    })
    const call = bridge(page)
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const ai = (name: string) => page.locator('.aiGrid button[data-provider="' + name + '"]')
    const fits = () =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('dialog[open], .aiGrid')].every((x) => x.scrollWidth <= x.clientWidth)
      )
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await fits(), name)
    }
    const size = (width: number) =>
      app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 860), width)
    const look = async (dark: boolean) => {
      await id('settings').click()
      await page.locator('[data-category="theme"]').click()
      await page.locator(`[data-theme=${dark ? 'dark' : 'light'}]`).click()
      await page.keyboard.press('Escape')
    }
    /** Brings it to where nothing covers it. */
    const middle = (value: string) => id(value).evaluate((x) => x.scrollIntoView({ block: 'center' }))
    const bots = async () => (await call('state')).bots
    const tab = (name: string) => page.locator(`.botTabs [data-tab=${name}]`).click()
    await id('modelPicker').waitFor()
    await size(1440)

    // All that can work for a bot is there, and what cannot says why.
    const form = page.locator('dialog[data-id=createBot]')
    // What is missing is said at once, and where it can be added is open already.
    await id('firstBot').click()
    await id('createWhy').waitFor()
    await id('botModelId').waitFor()
    await id('botName').fill('Mio')
    assert.ok(await id('createBotNow').isDisabled())
    await shot('create-nameless-ja-light-1440')
    await ai('claude').click()
    await id('createWhy').waitFor({ state: 'detached' })
    assert.ok(await id('createBotNow').isEnabled())
    const offered = await page
      .locator('.aiGrid button')
      .evaluateAll((all) => all.map((x) => (x as HTMLElement).dataset.provider))
    for (const x of ['claude', 'codex', 'opencode', 'gemini', 'copilot', 'cursor', 'Ollama'])
      assert.ok(offered.includes(x), x)
    for (const x of ['aider', 'amp', 'crush', 'mistral-vibe', 'OpenAI']) assert.ok(!offered.includes(x), x)
    assert.equal(await page.locator('[data-id=aiOthers] [data-reason=aiNoTools]').count(), 1)
    assert.equal(await page.locator('[data-id=aiOthers] [data-reason=aiInTerminal]').count(), 1)
    assert.equal(await id('aiLimit').count(), 0)
    // With the keys only the look moves. Nothing is chosen on the way.
    await ai('claude').focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.locator('.aiGrid [aria-checked=true]').getAttribute('data-provider'), 'claude')
    await ai('copilot').click()
    await page.locator('[data-limit=aiNotAlone]').waitFor()
    await ai('opencode').click()
    await page.locator('[data-limit=aiReadsAlone]').waitFor()
    await page.locator('[data-id=botModel] option[value="big/pickle"]').waitFor({ state: 'attached' })
    await shot('create-ja-light-1440')
    await size(900)
    await middle('botModel')
    await shot('create-ja-light-900')
    // A service needs to be told its model.
    await ai('Ollama').click()
    await page.locator('[data-limit=aiWordsOnly]').waitFor()
    assert.ok(!(await id('botAccess').isVisible()))
    assert.ok(await id('createBotNow').isDisabled())
    await id('createWhy').waitFor()
    await id('botModelId').fill('tiny')
    await id('botModelId').press('Enter')
    await id('createWhy').waitFor({ state: 'detached' })
    assert.ok(await id('botModel').isVisible())
    await middle('botModel')
    await shot('create-service-ja-light-900')
    await id('createBotNow').click()
    await form.waitFor({ state: 'detached' })
    const [mio] = await bots()
    assert.deepEqual([mio.provider, mio.model], ['Ollama', 'tiny'])
    const box = writing(page)
    await box.fill('覚えておいて')
    await box.press('Enter')
    await page.locator('.entry.assistant', { hasText: '覚えました' }).waitFor()
    await size(1440)
    await shot('talk-service-ja-light-1440')
    await tab('about')
    await page.locator('.memoryRow', { hasText: 'rounded to the half' }).waitFor()
    await ai('copilot').scrollIntoViewIfNeeded()
    await shot('about-service-ja-light-1440')

    // What it did at certain hours waits when the next AI cannot be held to reading.
    await call('bots', {
      command: {
        do: 'routine',
        id: mio.id,
        name: 'Hours',
        body: 'Look at the hours',
        when: { kind: 'cron', expr: '0 9 * * 1-5', zone: 'UTC', catchup: false, act: false }
      }
    })
    await ai('copilot').click()
    await page.locator('[data-limit=aiNotAlone]').waitFor()
    await shot('about-copilot-ja-light-1440')
    // The access it had comes back with an AI that can use it.
    assert.equal((await bots())[0].access, 'edit')
    assert.ok(await id('botAccess').isVisible())
    // This one did not take the tools, and says so. That is over once another AI answers.
    await tab('chat')
    await box.fill('hello')
    await box.press('Enter')
    await id('unlinked').waitFor()
    await tab('about')
    await ai('Ollama').click()
    await id('aiDraft').waitFor()
    assert.equal((await bots())[0].provider, 'copilot')
    await middle('botModelId')
    await shot('about-draft-ja-light-1440')
    await id('botModelId').fill('tiny')
    await id('botModelId').press('Enter')
    await id('aiDraft').waitFor({ state: 'detached' })
    assert.deepEqual(
      (await bots()).map((x) => [x.provider, x.model, x.access]),
      [['Ollama', 'tiny', 'read']]
    )
    await tab('chat')
    await box.waitFor()
    assert.equal(await id('unlinked').count(), 0)
    await tab('about')
    await ai('copilot').click()
    await page.locator('[data-limit=aiNotAlone]').waitFor()
    await tab('routines')
    await id('routineUnheld').waitFor()
    assert.ok(await id('newRoutine').isDisabled())
    await shot('routines-held-ja-light-1440')
    await size(900)
    await shot('routines-held-ja-light-900')
    await tab('items')
    await shot('rounds-held-ja-light-900')
    // With one that can be, it may only read, and the form says so.
    await tab('about')
    await ai('opencode').click()
    await page.locator('[data-limit=aiReadsAlone]').waitFor()
    await look(true)
    await tab('about')
    await middle('botModel')
    await shot('about-opencode-ja-dark-900')
    await tab('routines')
    await id('newRoutine').click()
    assert.ok(await id('routineAct').isDisabled())
    await id('routineAct').scrollIntoViewIfNeeded()
    await shot('routine-form-ja-dark-900')
    await page.keyboard.press('Escape')
    await size(1440)
    await tab('about')
    await middle('botModel')
    await shot('about-opencode-ja-dark-1440')

    // The same in English, where the words are longer.
    await page.evaluate(() => (localStorage.lang = 'en'))
    await page.reload()
    await id('newBot').click()
    await id('botName').fill('Nao')
    await form.locator('.wayFold summary').click()
    await ai('copilot').click()
    await shot('create-en-dark-1440')
    await size(900)
    await middle('botModel')
    await shot('create-en-dark-900')
    await form.getByRole('button', { name: 'Cancel' }).click()
    await form.waitFor({ state: 'detached' })
    await look(false)
    await page.locator('.botRow', { hasText: 'Mio' }).click()
    await tab('about')
    await ai('gemini').click()
    await page.locator('[data-limit=aiNotAlone]').waitFor()
    await middle('botModel')
    await shot('about-gemini-en-light-900')
    await tab('routines')
    await id('routineUnheld').waitFor()
    await shot('routines-held-en-light-900')
    await size(1440)
    await tab('about')
    await middle('botModel')
    await shot('about-gemini-en-light-1440')
    assert.equal((await bots())[0].provider, 'gemini')
  } finally {
    await app.close()
    service.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
  console.log('Bots with other AIs checked')
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
