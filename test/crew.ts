const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { codexDouble } = require('./codexDouble.ts') as { codexDouble: (dir: string) => string }
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
/** What the person does with several bots over time: their memory, what waits, and what they are given. */
async function main() {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'crew-'))
  const bin = path.join(home, 'bin')
  const root = path.join(home, 'Orbit')
  fs.mkdirSync(root, { recursive: true })
  fs.writeFileSync(path.join(root, 'hours.js'), 'export const hours = minutes => minutes / 60\n')
  claudeDouble(bin)
  codexDouble(bin)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const first: number = Number(store.project(fs.realpathSync(root)))
  store.run("update threads set provider='claude' where id=?", first)
  require('./fixtureTrust.ts')(store, fs.realpathSync(root))
  store.set('active', first)
  const { project } = store.thread(first)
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
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    const bots = async () => (await call('state')).bots
    const make = async (
      name: string,
      hue: import('../core/bots/bot').Hue,
      provider: 'claude' | 'codex',
      role: string
    ) =>
      (
        await call('bots', {
          command: {
            ...{ do: 'create', name, hue, seed: name.length * 7919, picture: '', provider, model: '' },
            ...{ effort: '', access: 'edit', project, role }
          } as import('../shared/bots').BotCommand
        })
      ).id!
    const toast = (text: string) => page.locator('.toasts', { hasText: text }).waitFor()
    const row = (name: string) => page.locator('.botRow', { hasText: name }).first()
    const tab = (name: string) => page.locator('.botTabs [data-tab=' + name + ']')

    await id('access').waitFor()
    const nao = await make(
      'Nao',
      'iris',
      'claude',
      '時間の計算を見守ります。\nファイルを変える前に確かめます。'
    )
    const ann = await make('Ann', 'clay', 'codex', '記録の形式を調べます。')
    // Nobody told the window what was done behind its back.
    await page.reload()
    await row('Nao').waitFor()
    const keep = (bot: number, body: string) =>
      call('place', { bot, command: { do: 'add', kind: 'fact', body } })
    /** As if the bot itself had kept it. */
    const own = async (bot: number, ...bodies: string[]) => {
      const db = new (require('node:sqlite').DatabaseSync)(path.join(home, 'studio.db'))
      for (const body of bodies) {
        const { memories } = await keep(bot, body)
        db.prepare("update memories set source='auto' where id=?").run(
          memories.find((x) => x.body === body)!.id
        )
      }
      db.close()
    }

    // A bot puts its memory in order when it is asked to, and every step can be taken back.
    for (const [name, bot] of [
      ['Nao', nao],
      ['Ann', ann]
    ] as const) {
      await row(name).click()
      await tab('about').click()
      await id('tidyMemory').waitFor()
      assert.ok(await id('tidyNow').isDisabled())
      await keep(bot, '送る前に必ず確かめる')
      await own(bot, '時間は 30 分単位に丸める', '書き出しでも 30 分単位に丸める', '古い表は 11 月に消した')
      await tab('chat').click()
      await tab('about').click()
      const lines = page.locator('.memoryList .memoryRow')
      await until(async () => (await lines.count()) === 4)
      await id('tidyNow').click()
      await page.locator('[data-id=tidyLast]', { hasText: '3 件を整理しました' }).waitFor()
      await until(async () => (await lines.count()) === 2)
      await lines.filter({ hasText: '送る前に必ず確かめる' }).waitFor()
      if (name === 'Nao') await shot('crew-tidy')
      await id('showChanges').click()
      const history = page.locator('dialog[data-id=memoryChanges]')
      const steps = history.locator('.memoryChanges > li')
      assert.equal(await steps.count(), 5)
      assert.equal(await steps.first().locator('li').count(), 3)
      if (name === 'Nao') await shot('crew-changes')
      await steps.first().locator('[data-id=undoChange]').click()
      await until(async () => (await lines.count()) === 4)
      await steps.first().locator('small', { hasText: '元に戻しました' }).waitFor()
      // One of them was corrected since, so an older step no longer fits.
      await call('place', {
        bot,
        command: {
          do: 'keep',
          id: (await call('place', { bot, command: { do: 'get' } })).memories.find((x) =>
            x.body.startsWith('古い表')
          )!.id,
          body: '古い表は 12 月に消した'
        }
      })
      await history
        .locator('.memoryChanges > li', { hasText: '古い表は 11 月' })
        .nth(1)
        .locator('[data-id=undoChange]')
        .click()
      await toast('戻していません')
      await page.keyboard.press('Escape')
      await history.waitFor({ state: 'detached' })
      await page.locator('[data-id=tidyLast]', { hasText: '元に戻しました' }).waitFor()
    }
    // It can happen by itself, at an hour of the person, and is no routine beside the others.
    await id('tidyRhythm').selectOption('1')
    await id('tidyClock').fill('07:30')
    await id('tidyClock').press('Enter')
    await until(async () => {
      const when = (await bots()).find((x) => x.id === ann)!.tidy!.when
      return when.kind === 'cron' && when.expr === '30 7 * * 1'
    })
    await page.locator('.tidyLast .routineNext', { hasText: '7:30' }).waitFor()
    assert.deepEqual((await bots()).find((x) => x.id === ann)!.routines, [])
    await shot('crew-tidy-weekly')
    await id('tidyRhythm').selectOption('')
    await id('tidyClock').waitFor({ state: 'detached' })
    assert.equal((await bots()).find((x) => x.id === ann)!.tidy!.on, false)

    // What waits can be put off. It leaves the page and the counts, and stands under its own heading.
    await row('Nao').click()
    await tab('chat').click()
    const box = writing(page)
    await box.fill('時間の丸め方を決めて pose')
    await box.press('Enter')
    await tab('items').locator('.countBadge').waitFor()
    await tab('items').click()
    const need = page.locator('.itemCard[data-kind=needs]')
    await need.locator('[data-id=itemOff]').click()
    await page.locator('.menu [data-id=off-tomorrow]').waitFor()
    await shot('crew-off-menu')
    await page.locator('.menu [data-id=off-tomorrow]').click()
    await need.waitFor({ state: 'detached' })
    await toast('明日 9:00 に戻ってきます')
    await tab('items').locator('.countBadge').waitFor({ state: 'detached' })
    const waits = page.locator('.itemSection[data-section=off] .itemRow')
    await waits.locator('time', { hasText: '明日 9:00' }).waitFor()
    await shot('crew-off')
    await id('today').click()
    await page.locator('.todayQuiet').waitFor()
    await row('Nao').click()
    await tab('items').click()
    // Another moment, chosen freely, and one that has passed is refused.
    await waits.locator('[data-id=itemMenu]').click()
    await page.locator('.menu [data-id=itemLater]').click()
    await page.locator('.menu [data-id=off-pick]').click()
    await id('offTime').fill('2020-01-01T09:00')
    await page.locator('dialog[data-id=offPick] [data-bad=true]').waitFor()
    assert.ok(await id('offSave').isDisabled())
    const later = new Date(Date.now() + 40 * 86400000).toLocaleDateString('sv')
    await id('offTime').fill(later + 'T14:15')
    await shot('crew-off-pick')
    await id('offSave').click()
    await waits.locator('time', { hasText: '14:15' }).waitFor()
    // Its time comes: it is there again with its question and says so.
    const db = new (require('node:sqlite').DatabaseSync)(path.join(home, 'studio.db'))
    db.exec('update bot_items set until=1')
    db.close()
    await toast('Round to the half or to the quarter?')
    await need.locator('.itemChoices button').first().waitFor()
    await tab('items').locator('.countBadge').waitFor()

    // It is given skills by name. What its own program brings appears once they have talked.
    await tab('about').click()
    await id('pickSkills').click()
    const picker = page.locator('dialog[data-id=skillPicker]')
    await picker.locator('[data-skill=review]').click()
    await shot('crew-skills')
    await id('saveSkills').click()
    await picker.waitFor({ state: 'detached' })
    await page.locator('.skillChips li', { hasText: 'review' }).waitFor()
    assert.deepEqual((await bots()).find((x) => x.id === nao)!.skills, ['review'])

    // Its role and routines can be handed to somebody else, who reads them before anything is made.
    const paper = path.join(home, 'nao.json')
    await app.evaluate(async ({ dialog }, file) => {
      dialog.showSaveDialog = (async () => ({
        canceled: false,
        filePath: file
      })) as unknown as typeof dialog.showSaveDialog
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths: [file]
      })) as unknown as typeof dialog.showOpenDialog
    }, paper)
    await call('bots', {
      command: {
        do: 'routine',
        id: nao,
        name: '朝の見直し',
        body: '昨日から変わった所を読み、気になる所だけを教えて。\n特に、時間の計算と書き出しに関わる所は、前の値と今の値を並べて書いて。直した方がよい時は、直さずに、どこをどう直すかを 1 行で添えて。最後の行まで読めるようにする。',
        when: { kind: 'cron', expr: '0 9 * * 1-5', zone: 'Asia/Tokyo', catchup: true, act: true }
      }
    })
    await row('Nao').click({ button: 'right' })
    await page.locator('.menu [data-id=botGive]').click()
    await toast('書き出しました')
    assert.doesNotMatch(fs.readFileSync(paper, 'utf8'), /Tokyo|30 分単位|claude/)
    await id('newBot').click()
    const form = page.locator('dialog[data-id=createBot]')
    await id('takeBot').click()
    await form.locator('.takenParts li', { hasText: '朝の見直し' }).waitFor()
    // The whole of what somebody else wrote can be read before it is taken.
    assert.ok(
      await form
        .locator('.takenParts li p')
        .evaluate(
          (x) =>
            x.scrollWidth <= x.clientWidth &&
            getComputedStyle(x).textOverflow !== 'ellipsis' &&
            x.clientHeight > 30
        )
    )
    assert.match(await id('botRole').inputValue(), /ファイルを変える前に確かめます/)
    assert.equal(await form.locator('[data-id=botAccess]').inputValue(), 'read')
    await shot('crew-take')
    await id('botName').fill('Ren')
    await id('createBotNow').click()
    await form.waitFor({ state: 'detached' })
    await row('Ren').waitFor()
    const ren = (await bots()).find((x) => x.name === 'Ren')!
    assert.deepEqual([ren.routines[0].on, ren.skills, ren.access], [false, ['review'], 'read'])
    fs.writeFileSync(paper, '{"shikaki":"bot"}')
    await id('newBot').click()
    await id('takeBot').click()
    await toast('読めませんでした')
    await page.keyboard.press('Escape')
    await form.waitFor({ state: 'detached' })

    // Bots that rest can leave the list. The one on screen, and one that waits for the person, stay.
    for (const bot of [ann, ren.id]) await call('bots', { command: { do: 'pause', id: bot, on: true } })
    await row('Nao').click()
    await id('restingBots').click()
    await row('Ann').waitFor({ state: 'detached' })
    await page.locator('[data-id=restingBots]', { hasText: '休み中 2' }).waitFor()
    await shot('crew-resting')
    const find = page.locator('.sideSearch input')
    await find.fill('ann')
    await row('Ann').click()
    await find.fill('')
    await row('Ann').waitFor()
    await page.locator('[data-id=restingBots]', { hasText: '休み中 1' }).waitFor()
    await page.reload()
    await page.locator('[data-id=restingBots][aria-expanded=false]').click()
    await row('Ren').waitFor()
    if (process.env.SCENE_DIR) {
      await call('bots', { command: { do: 'pause', id: ren.id, on: false } })
      await id('settings').click()
      await page.locator('[data-category="theme"]').click()
      await page.locator('[data-theme=dark]').click()
      await page.keyboard.press('Escape')
      await row('Nao').click()
      await tab('about').click()
      await id('showChanges').click()
      await page.locator('.memoryChanges > li').first().waitFor()
      await shot('crew-dark-changes')
      await page.keyboard.press('Escape')
      await id('pickSkills').click()
      await picker.waitFor()
      await shot('crew-dark-skills')
      await page.keyboard.press('Escape')
      await tab('items').click()
      await page.locator('[data-id=itemOff]').click()
      await shot('crew-dark-off')
    }
  } catch (error) {
    app.process().kill('SIGKILL')
    throw error
  }
  await app.close()
  fs.rmSync(home, { recursive: true, force: true })
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
