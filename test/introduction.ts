const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert = require('node:assert/strict')
const { double } = require('./aiDouble.ts')
const { memoryVault, bridge } = require('./fixtures.ts') as {
  memoryVault: (app: import('playwright').ElectronApplication) => Promise<void>
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'first-'))
const realModel = process.env.TEST_OFFLINE === '1'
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
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ filePaths: [folder], canceled: false })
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
      await page.locator('[data-ai=claude] button').first().click()
      await page.waitForFunction(() => document.querySelectorAll('[data-ai=claude] button').length === 1)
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
    await id('guideProvider').waitFor()
    if (scene === 'offline')
      assert.equal(
        await id('guideProvider').locator('[data-provider]').getAttribute('data-provider'),
        'offline'
      )
    if (scene === 'none')
      assert.equal(
        await id('guideProvider').locator('[data-provider]').getAttribute('data-provider'),
        'local'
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
      await page.locator('.composer textarea').focus()
      const t = (await state()).t!
      const terminal = () => bridge(page)('terminal', { sid: t.id, pane: 0 })
      await terminal()
      await bridge(page)('input', { sid: t.id, pane: 0, value: 'echo "PROFILE=$CLAUDE_CONFIG_DIR"\r' })
      for (let i = 0; i < 60 && !(await terminal()).includes(list[1].id); i++) await page.waitForTimeout(60)
      const output = await terminal()
      assert.ok(output.includes(list[1].id) && !output.includes(list[0].id))
      await bridge(page)('kill', { sid: t.id, pane: 0 })
      await page.locator('.composer textarea').fill('Second review')
      await page.locator('.composer textarea').press('Enter')
      await page.locator('.ai-alert').waitFor()
      await shot('ai-switch')
      assert.deepEqual(
        { placeholder, suggestions: await page.locator('.ai-alert button').count() },
        { placeholder: false, suggestions: 0 }
      )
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
    }
  } catch (error) {
    console.error(scene, (await page.locator('main').innerText()).slice(-360))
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
