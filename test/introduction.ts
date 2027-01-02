const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert = require('node:assert/strict')
const { double, pages } = require('./aiDouble.ts')
const { memoryVault, bridge } = require('./fixtures.ts') as {
  memoryVault: (app: import('playwright').ElectronApplication) => Promise<void>
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'first-'))
const realModel = process.env.TEST_OFFLINE === '1'
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}
async function visit(scene: string) {
  const home = path.join(tmp, scene),
    bin = path.join(home, 'bin'),
    project = path.join(home, 'Orbit')
  fs.mkdirSync(project, { recursive: true })
  fs.writeFileSync(path.join(project, 'README.md'), '# Orbit\n\nLocal development notes.\n')
  fs.writeFileSync(path.join(project, 'hours.js'), 'export const hours = minutes => minutes / 60\n')
  if (!['none', 'offline'].includes(scene)) double(bin, 'claude', scene)
  if (scene === 'multiple' || scene === 'login') double(bin, 'codex', scene === 'login' ? 'old' : 'ready')
  const start = Date.now()
  const launch = async () => {
    const app = await _electron.launch({
      args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
      env: {
        ...process.env,
        LANG: 'ja_JP.UTF-8',
        HOME: home,
        SHIKAKI_HOME: home,
        SHIKAKI_CLI_PATH: bin,
        SHIKAKI_DISABLE_LOCAL_MODEL: scene === 'offline' ? '0' : '1',
        SHELL: '/bin/sh'
      }
    })
    await memoryVault(app)
    await app.evaluate(({ dialog, shell, clipboard }, folder) => {
      dialog.showOpenDialog = async () => ({ filePaths: [folder], canceled: false })
      // A test never opens the real browser.
      Object.defineProperty(shell, 'openExternal', {
        value: async (url: string) => {
          globalThis.link = url
        }
      })
      Object.defineProperty(clipboard, 'writeText', {
        value: (text: string) => {
          globalThis.text = text
        }
      })
    }, project)
    const page = await app.firstWindow()
    page.setDefaultTimeout(18000)
    page.on('pageerror', (error) => {
      throw error
    })
    if (scene === 'offline') await page.context().setOffline(true)
    return { app, page }
  }
  let { app, page } = await launch()
  const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const state = () => bridge(page)('state')
  /** Tells the official program how to behave. */
  const flag = (name: string, text: string | null = '') =>
    text === null
      ? fs.rmSync(path.join(bin, name), { force: true })
      : fs.writeFileSync(path.join(bin, name), text)
  const pids = () =>
    fs.existsSync(path.join(bin, 'pids'))
      ? fs.readFileSync(path.join(bin, 'pids'), 'utf8').trim().split('\n').map(Number)
      : []
  const has = (selector: string) =>
    page.waitForFunction((x) => !!document.activeElement?.matches(x), selector)
  const looks: Record<string, string> = {}
  /** Both looks of the same moment. */
  const both = async (name: string) => {
    if (!process.env.SCENE_DIR) return
    for (const look of ['light', 'dark']) {
      await page.evaluate((value) => {
        localStorage.setItem('options', value)
        dispatchEvent(new StorageEvent('storage', { key: 'options' }))
      }, looks[look])
      await page.locator('html[data-scheme=' + look + ']').waitFor()
      // Colours glide from one look to the other.
      await page.waitForTimeout(400)
      await shot(name + '-' + look)
    }
  }
  try {
    await id('solo').waitFor()
    if (scene === 'none') {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(810, 670))
      const labels = new Set<string>()
      for (const language of ['en', 'zh-CN', 'zh-TW', 'ko', 'es', 'fr', 'de', 'pt-BR', 'ja']) {
        await id('locale').selectOption(language)
        labels.add(await id('solo').innerText())
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      assert.equal(labels.size, 9)
    }
    const launched = Date.now()
    for (const look of ['dark', 'light']) {
      await id('appearance').selectOption(look)
      looks[look] = await page.evaluate(() => localStorage.getItem('options')!)
    }
    if (scene === 'multiple') await id('appearance').selectOption('dark')
    await id('solo').press('Enter')
    const status = (p: string) => page.locator('[data-ai=' + p + '] [role=status]')
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('[data-ai] [role=status]')).length === 2
    )
    const result = async (p: 'claude' | 'codex') => bridge(page)('checkAI', { provider: p, id: 'default' })
    const expected =
      scene === 'login' ? 'loginAI' : ['none', 'offline'].includes(scene) ? 'missingAI' : 'readyAI'
    assert.equal(await result('claude'), expected)
    if (scene === 'none') {
      assert.ok(!(await state()).offlineModel)
      await page.locator('[data-ai=claude] button').first().waitFor()
      await shot('no-ai')
    }
    if (scene === 'login') {
      assert.equal(await result('codex'), 'oldAI')
      const row = page.locator('[data-ai=claude]')
      const enter = row.locator('button.primary')
      const signedOut = row.locator('.readiness[data-state=loginAI]')
      // Neither a second press nor a held key may reach the button that appears.
      flag('browser')
      const pressed = (await enter.boundingBox())!
      await enter.dblclick()
      await row.locator('[data-id=openLogin]').waitFor()
      const stop = (await id('stopLogin').boundingBox())!
      assert.ok(stop.x + stop.width <= pressed.x || stop.y >= pressed.y + pressed.height)
      assert.equal(pids().length, 1)
      assert.match(await row.innerText(), /開いたブラウザで/)
      await has('[data-id=stopLogin]')
      await both('welcome-waiting')
      // Every other screen knows of it too.
      await id('aiAccounts').click()
      const card = page.locator('.accountCard').first()
      await card.locator('[data-id=stopLogin]').waitFor()
      await id('accountProvider').locator('button[data-provider=codex]').click()
      await card.locator('code').waitFor()
      await id('accountProvider').locator('button[data-provider=claude]').click()
      await card.locator('.readiness').filter({ hasText: 'ログインを待っています' }).waitFor()
      await card.locator('[data-id=stopLogin]').press('Enter')
      await card.locator('[data-id=loginAccount]').waitFor()
      await has('[data-id=loginAccount]')
      await page.keyboard.press('Escape')
      await signedOut.waitFor()
      await enter.focus()
      for (let i = 0; i < 12; i++) {
        await page.keyboard.down('Enter')
        await page.waitForTimeout(80)
      }
      await page.keyboard.up('Enter')
      await row.locator('[data-id=openLogin]').waitFor()
      assert.equal(pids().length, 2)
      await has('[data-id=stopLogin]')
      await page.keyboard.press('Enter')
      await signedOut.waitFor()
      await has('[data-ai=claude] .iconButton')
      // The page can be opened by hand, and its code goes back to the program.
      await enter.click()
      await id('openLogin').click()
      await id('copyLogin').click()
      await page.locator('.toast').filter({ hasText: 'コピーしました' }).waitFor()
      assert.deepEqual(await app.evaluate(() => [globalThis.link, globalThis.text]), [
        pages.claude,
        pages.claude
      ])
      await id('loginCode').locator('input').fill('good#code')
      await id('loginCode').locator('input').press('Enter')
      await page.locator('.toast').filter({ hasText: 'ログインしました · Claude' }).waitFor()
      await row.locator('.readiness[data-state=readyAI]').waitFor()
      assert.equal(await row.locator('button').count(), 1)
      await has('[data-ai=claude] .iconButton')
      flag('browser', null)
      assert.equal(await result('claude'), 'readyAI')
    }
    if (scene === 'multiple') {
      assert.equal(await result('codex'), 'readyAI')
      await status('codex').filter({ hasText: '利用できます' }).waitFor()
      await page.locator('.progressLine[data-on=true]').waitFor({ state: 'detached' })
      await shot('detect')
    }
    if (scene === 'resume') {
      await app.close()
      ;({ app, page } = await launch())
      await id('guideOpen').waitFor()
      assert.equal(await id('solo').count(), 0)
    }
    if (scene === 'none') await id('sample').press('Enter')
    else await id('guideOpen').press('Enter')
    await id('trustFolder').press('Enter')
    if (scene === 'none') {
      // Nothing stands in for an AI: the screens say that one is needed and lead to the settings.
      await id('guideConnect').waitFor()
      await id('gateConnect').waitFor()
      assert.equal(await id('guideProvider').count(), 0)
      assert.equal(await id('send').isEnabled(), false)
      assert.ok(!(await state()).providers.includes('local'))
      await shot('connect')
      await id('modelPicker').click()
      await page.locator('.modelPicker').waitFor()
      assert.equal(await page.locator('.modelPicker [data-provider=local]').count(), 0)
      await shot('pick-ai')
      await page.keyboard.press('Escape')
      // One that is installed meanwhile is found by the settings, and takes over the open conversation.
      double(bin, 'claude')
      await id('guideConnect').press('Enter')
      await page.locator('.readiness[data-state=readyAI]').first().waitFor()
      await shot('connected')
      await page.keyboard.press('Escape')
      assert.equal((await state()).t!.provider, 'claude')
    }
    await id('guideProvider').waitFor()
    if (scene === 'offline')
      assert.equal(
        await id('guideProvider').locator('[data-provider]').getAttribute('data-provider'),
        'offline'
      )
    const kind = scene === 'none' ? 'read' : scene === 'single' ? 'research' : 'change'
    if (scene === 'single') {
      // The folder loses its lock once the list has read the new permission.
      await page.locator('aside .lucide-lock').waitFor({ state: 'detached' })
      await shot('first-task')
    }
    const sent = Date.now()
    await page.locator('[data-trial=' + kind + ']').press('Enter')
    await id('acceptGuide').waitFor({ timeout: 120000 })
    const received = Date.now()
    const before = await state(),
      trial = before.guide!.trial!
    assert.ok(trial.answer?.trim())
    assert.equal(before.focus?.state, 'review')
    if (kind !== 'read') assert.ok(!fs.existsSync(path.join(project, trial.file)))
    if (scene === 'resume') {
      await app.close()
      ;({ app, page } = await launch())
      await id('acceptGuide').waitFor()
      assert.deepEqual((await state()).guide?.trial, trial)
    }
    if (scene === 'single') {
      const file = path.join(project, trial.file)
      fs.writeFileSync(file, 'existing')
      await assert.rejects(bridge(page)('acceptGuide', { sid: trial.sid, revision: trial.revision! }))
      assert.equal(fs.readFileSync(file, 'utf8'), 'existing')
      fs.unlinkSync(file)
    }
    if (scene === 'offline') await shot('accept')
    await id('acceptGuide').press('Enter')
    await id('acceptGuide').waitFor({ state: 'detached' })
    const accepted = Date.now()
    const after = await state()
    assert.equal(after.focus?.state, 'done')
    if (kind !== 'read')
      assert.equal(fs.readFileSync(path.join(project, trial.file), 'utf8'), trial.answer + '\n')
    if (scene === 'none') {
      const folder = after.t!.root
      assert.equal(path.dirname(folder), fs.realpathSync(require('node:os').tmpdir()))
      assert.match(path.basename(folder), /^Shikaki-/)
      fs.rmSync(folder, { recursive: true, force: true })
    }
    console.log(scene, {
      actions: 5,
      launch: launched - start,
      wait: received - sent,
      elapsed: accepted - start
    })
    if (scene === 'offline') assert.ok(accepted - start < 180000)
    if (scene === 'multiple') {
      flag('usage', 'low')
      const pickProvider = async (name: string) => {
        const chip = id('accountProvider').locator('button[role=radio][data-provider="' + name + '"]')
        if (await chip.count()) await chip.click()
        else {
          await id('accountProvider').locator('[aria-haspopup="menu"]').click()
          await page
            .locator('.menu [role=menuitem]')
            .filter({ hasText: new RegExp('^' + name + '$') })
            .click()
        }
      }
      await id('aiAccounts').click()
      await pickProvider('claude')
      // Somebody who is signed in already may still want another account.
      const own = page.locator('.accountCard').first()
      const relogin = async () => {
        await own.locator('.readiness[data-state=readyAI]').waitFor()
        await own.locator('[aria-haspopup=menu]').click()
        await page.locator('.menu [role=menuitem]').filter({ hasText: 'ログインし直す' }).click()
        await page.locator('dialog.verify').waitFor()
        assert.ok(!(await page.locator('dialog.verify').innerText()).includes('{'))
        assert.deepEqual(
          await page.evaluate(() => {
            const dialog = document.querySelector('dialog.verify')!
            const body = document.getElementById(dialog.getAttribute('aria-describedby') ?? '')
            return [dialog.ariaLabel, !!body && body === dialog.querySelector('p')]
          }),
          ['ログインし直しますか？', true]
        )
        await shot('login-again')
        await page.locator('dialog.verify button').filter({ hasText: 'ログインし直す' }).click()
      }
      const more = '.accountCard [aria-haspopup=menu]'
      await own.locator('.readiness[data-state=readyAI]').waitFor()
      await own.locator('[aria-haspopup=menu]').click()
      await page.locator('.menu [role=menuitem]').filter({ hasText: 'ログインし直す' }).click()
      await page.locator('dialog.verify [data-id=cancelDecision]').click()
      await has(more)
      // Nothing claims that a browser is open before the program has said so.
      flag('browser')
      flag('quiet')
      await relogin()
      await id('stopLogin').waitFor()
      await has('[data-id=stopLogin]')
      assert.match(await own.innerText(), /ログイン画面を開いています/)
      assert.equal(await id('openLogin').count(), 0)
      await id('stopLogin').click()
      await id('stopLogin').waitFor({ state: 'detached' })
      await has(more)
      flag('quiet', null)
      await relogin()
      await id('openLogin').waitFor()
      await both('login-waiting')
      await id('stopLogin').click()
      await id('stopLogin').waitFor({ state: 'detached' })
      flag('browser', null)
      // A program that does not answer is not a dead end.
      await own.locator('.readiness[data-state=readyAI]').waitFor()
      flag('unknown')
      await own.locator('[aria-haspopup=menu]').click()
      await page.locator('.menu [role=menuitem]').filter({ hasText: 'ログインし直す' }).click()
      await id('checkAgain').waitFor()
      await has('[data-id=checkAgain]')
      await both('login-unknown')
      await id('copyCommand').click()
      assert.equal(await app.evaluate(() => globalThis.text), 'claude auth login')
      flag('unknown', null)
      await id('checkAgain').click()
      await own.locator('.readiness[data-state=readyAI]').waitFor()
      await has(more)
      assert.ok(!fs.existsSync(path.join(bin, 'login')))
      await relogin()
      await page.locator('.toast').filter({ hasText: 'ログインしました' }).waitFor()
      assert.ok(fs.existsSync(path.join(bin, 'login')))
      for (const name of ['Orbit', 'Garden']) {
        await id('addAccount').click()
        const form = id('registerAI')
        await form.locator('[name=label]').fill(name)
        await form
          .locator('label:has([name=color])')
          .nth(name === 'Orbit' ? 0 : 1)
          .click()
        await form.locator('button.primary').click()

        await page.locator('.accountCard b', { hasText: name }).waitFor()
      }
      const list = (await state()).ai!.list.filter((a) => a.name)
      assert.equal(list.length, 2)
      await page.locator('[data-scope=folder]').selectOption(list[0].id)
      await page.locator('.accountCard').last().scrollIntoViewIfNeeded()
      const placeholder = (await page.locator('.accountCard').allInnerTexts()).some((text) =>
        text.includes('{n}')
      )
      await shot('ai-accounts')
      await page.keyboard.press('Escape')
      await id('modelPicker').click()
      await id('pickAccounts').click()
      await id('currentAccount').selectOption(list[1].id)
      await writing(page).focus()
      const t = (await state()).t!
      const terminal = () => bridge(page)('terminal', { sid: t.id, pane: 0 })
      await terminal()
      await bridge(page)('input', { sid: t.id, pane: 0, value: 'echo "PROFILE=$CLAUDE_CONFIG_DIR"\r' })
      for (let i = 0; i < 60 && !(await terminal()).includes(list[1].id); i++) await page.waitForTimeout(60)
      const output = await terminal()
      assert.ok(output.includes(list[1].id) && !output.includes(list[0].id))
      await bridge(page)('kill', { sid: t.id, pane: 0 })
      await writing(page).fill('Second review')
      await writing(page).press('Enter')
      await page.locator('.ai-alert').waitFor()
      await shot('ai-switch')
      assert.deepEqual(
        { placeholder, suggestions: await page.locator('.ai-alert button').count() },
        { placeholder: false, suggestions: 0 }
      )
      // The next request after another login neither knows its limits nor runs with the one before.
      const answers = () =>
        fs
          .readFileSync(path.join(bin, 'events'), 'utf8')
          .trim()
          .split('\n')
          .map((x) => JSON.parse(x) as { prompt: string; pid: number })
      const say = async (body: string) => {
        await writing(page).fill(body)
        await writing(page).press('Enter')
        for (let i = 0; i < 200 && !answers().some((x) => x.prompt.includes(body)); i++)
          await page.waitForTimeout(40)
        return answers().find((x) => x.prompt.includes(body))!.pid
      }
      const quiet = async () => {
        for (let i = 0; i < 200 && (await state()).running.length; i++) await page.waitForTimeout(40)
        assert.equal((await state()).running.length, 0)
      }
      const mine = async () => (await state()).ai!.list.find((x) => x.id === list[1].id)!
      const change = (action: 'login' | 'stopLogin') =>
        bridge(page)('aiAccount', {
          change: {
            ...(action === 'login' ? { action, again: true } : { action }),
            provider: 'claude',
            id: list[1].id
          }
        })
      await quiet()
      const before = await say('Third review')
      await quiet()
      assert.equal(await say('Fourth review'), before)
      await quiet()
      assert.ok((await mine()).limits.length > 0)
      assert.equal(await change('login'), true)
      assert.equal((await mine()).limits.length, 0)
      await page.locator('.ai-alert').waitFor({ state: 'detached' })
      const next = await say('Fifth review')
      assert.notEqual(next, before)
      await quiet()
      // An answer at work is finished first, by the process that began it.
      flag('browser')
      const going = change('login')
      for (let i = 0; i < 200 && !(await mine()).login?.code; i++) await page.waitForTimeout(40)
      flag('slow')
      assert.equal(await say('Sixth review'), next)
      await bridge(page)('aiAccount', {
        change: { action: 'loginCode', provider: 'claude', id: list[1].id, code: 'good#code' }
      })
      assert.equal(await going, true)
      assert.equal((await state()).running.length, 1)
      flag('slow', null)
      await quiet()
      assert.match((await state()).messages.at(-1)!.body, /Check the README/)
      flag('browser', null)
      assert.notEqual(await say('Seventh review'), next)
      await quiet()
      await id('aiAccounts').click()
      await pickProvider('OpenAI')
      await id('addAccount').click()
      const api = id('registerAI')
      const value = crypto.randomUUID()
      await api.locator('[name=label]').fill('Garden API')
      await api.locator('[name=key]').fill(value)
      await api.locator('button.primary').click()
      await page.locator('.accountCard b', { hasText: 'Garden API' }).waitFor()
      assert.ok(!JSON.stringify(await state()).includes(value))
      assert.ok(!fs.readFileSync(path.join(home, 'studio.db')).includes(value))
      // Nothing waits for a browser once the app is closed.
      flag('browser', 'deaf')
      const begun = pids().length
      void change('login').catch(() => undefined)
      for (let i = 0; i < 200 && pids().length === begun; i++) await page.waitForTimeout(40)
      const last = pids().slice(begun)
      assert.equal(last.length, 1)
      await app.close()
      for (let i = 0; i < 50 && last.some(alive); i++) await new Promise((ok) => setTimeout(ok, 40))
      assert.ok(!last.some(alive))
      for (const file of fs.readdirSync(home).filter((x) => x.startsWith('studio.db')))
        for (const kept of ['made-up', 'good#code'])
          assert.ok(!fs.readFileSync(path.join(home, file)).includes(kept), file)
    }
  } catch (error) {
    if (!page.isClosed()) console.error(scene, (await page.locator('main').innerText()).slice(-360))
    throw error
  } finally {
    await app.close()
  }
}
async function main() {
  try {
    for (const scene of process.argv.length > 2
      ? process.argv.slice(2)
      : ['none', 'login', 'single', 'multiple', 'resume', ...(realModel ? ['offline'] : [])])
      await visit(scene)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
if (process.platform !== 'win32')
  main().catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
