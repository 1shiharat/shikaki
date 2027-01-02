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
/** What a rebuild of the screens once lost without anybody noticing, and what no other test touches. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'regained-')))
  const project = path.join(home, 'Orbit')
  const tree = path.join(home, 'Orbit-night')
  const bin = path.join(home, 'bin')
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Mika', '-c', 'user.email=mika@example.org', ...args], {
      cwd: project,
      stdio: 'pipe'
    }).toString()
  fs.mkdirSync(project)
  fs.writeFileSync(
    path.join(project, 'hours.js'),
    'export const hours = (minutes) => minutes / 60\n' + '// unchanged\n'.repeat(20) + 'const last = 1\n'
  )
  git('init', '-qb', 'main')
  git('add', '.')
  git('commit', '-qm', 'Count hours')
  git('branch', 'rounding')
  git('worktree', 'add', '-q', '-b', 'night', tree)
  claudeDouble(bin)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const first = Number(store.project(project))
  const night = Number(store.project(tree))
  const place = store.thread(first).project
  const second = Number(store.create(place, 'claude', 'Second'))
  store.run("update threads set provider='claude',title='First' where id=?", first)
  store.run("update threads set provider='claude',title='Night' where id=?", night)
  const change = { path: 'hours.js', diff: '@@ -1 +1 @@\n-const last = 1\n+const last = 2' }
  store.add(night, 'diff', JSON.stringify(change), 'claude')
  for (const root of [project, tree]) require('./fixtureTrust.ts')(store, root)
  store.set('active', first)
  store.db.close()
  const until = async (ready: () => Promise<boolean> | boolean) => {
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
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    const call = bridge(page)
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const row = (title: string) => page.locator('.rowBox.session', { hasText: title })
    const item = (value: string) => page.locator('.menu [data-id="' + value + '"]')
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    const box = writing(page)
    const send = async (text: string) => {
      await box.fill(text)
      await box.press('Enter')
    }
    const at = async () => (await call('state')).t!.id
    const palette = async (name: string) => {
      await page.keyboard.press('ControlOrMeta+Shift+k')
      await page.locator('.palette input').fill(name)
      await page.locator('.palette [data-command]').first().waitFor()
      await page.keyboard.press('Enter')
    }
    await page.locator('button[data-mode=development]').click()
    await row('First').waitFor()

    // Two conversations change places, and change back.
    await row('Second').locator('.rowMain').click({ button: 'right' })
    await item('split').click()
    await page.locator('.sidechat', { hasText: 'Second' }).waitFor()
    await id('swapChat').click()
    await until(async () => (await at()) === second)
    await page.locator('.sidechat', { hasText: 'First' }).waitFor()
    await shot('regained-swapped')
    await id('swapChat').click()
    await until(async () => (await at()) === first)
    await page.locator('.sidechat', { hasText: 'Second' }).waitFor()
    await page.locator('.tabChip', { hasText: 'Second' }).locator('button').last().click()
    await page.locator('.sidechat').waitFor({ state: 'detached' })

    // The next worktree and the one before, also from the list of commands.
    await palette('次の作業ツリーへ')
    await until(async () => (await at()) === night)
    // What an agent changed is colored by what went and what came.
    await page.locator('.diffCard summary').click()
    const plus = page.locator('.diffCard .stepOutput .plus')
    const minus = page.locator('.diffCard .stepOutput .minus')
    assert.equal(await plus.textContent(), '+const last = 2')
    const look = (x: import('playwright').Locator) => x.evaluate((e) => getComputedStyle(e).backgroundColor)
    assert.notEqual(await look(plus), await look(minus))
    await palette('次の作業ツリーへ')
    await until(async () => (await call('state')).t!.project === place)
    await palette('前の作業ツリーへ')
    await until(async () => (await at()) === night)
    await row('First').locator('.rowMain').click()
    await until(async () => (await at()) === first)

    // What is typed at the very moment of the change stays with one of the two conversations.
    await box.fill('Typed on the way')
    const open = (title: string) => page.locator('.rowBox.session[data-active=true]', { hasText: title })
    await open('First').waitFor()
    await page.waitForTimeout(300)
    if ((await box.inputValue()) !== 'Typed on the way') {
      await palette('次の作業ツリーへ')
      await until(async () => (await at()) === night)
      await until(async () => (await box.inputValue()) === 'Typed on the way')
      await box.fill('')
      await row('First').locator('.rowMain').click()
      await open('First').waitFor()
    }
    // A file chosen with @ goes along with what it says.
    await box.fill('Look at @hours')
    await page.locator('.suggestions button', { hasText: 'hours.js' }).click()
    await box.press('End')
    await box.pressSequentially('and say hello')
    await box.press('Enter')
    await page.locator('.entry.assistant', { hasText: 'ok' }).first().waitFor()
    assert.match(fs.readFileSync(path.join(bin, 'log'), 'utf8'), /minutes \/ 60/)

    // What the whole conversation has used, beside how full it is.
    await until(async () => !(await call('state')).running.length)
    await send('hello again')
    await until(async () => (await call('state')).totals.i === 10)
    await id('room').click()
    await until(async () => (await id('totalUse').locator('dd').allTextContents()).join() === '10,14')
    await shot('regained-total')
    await page.keyboard.press('Escape')

    // Of three that wait, the last one goes first.
    await send('run')
    await page.locator('.question').waitFor()
    for (const text of ['one', 'two', 'three']) await send(text)
    const waiting = page.locator('.queued')
    await waiting.nth(2).waitFor()
    await waiting.nth(2).hover()
    await waiting.nth(2).locator('button[aria-haspopup=menu]').click()
    await page.locator('.menu [role=menuitem]').first().waitFor()
    await page.locator('.menu [role=menuitem]', { hasText: '先頭' }).click()
    await until(
      async () => (await call('state')).queue.map((x: { body: string }) => x.body).join() === 'three,one,two'
    )
    await id('stop').click()
    await until(async () => !(await call('state')).running.length)

    // A conversation goes on from a place found by searching.
    await palette('会話の中を検索')
    await page.locator('.searchPane input').fill('hello again')
    await page.locator('.searchPane input').press('Enter')
    await page.locator('.searchHit').last().hover()
    await page.locator('.searchHit button[title="ここから分岐"]').last().click()
    await until(async () => ![first, second, night].includes(await at()))
    const copy = await at()

    // Pinned and not pinned, and a new conversation from the button above the list.
    await row('Second').locator('.rowMain').click({ button: 'right' })
    await item('pinned').click()
    await until(async () => !!(await call('state')).threads.find((x) => x.id === second)!.pinned)
    await row('Second').locator('.rowMain').click({ button: 'right' })
    await item('pinned').click()
    await until(async () => !(await call('state')).threads.find((x) => x.id === second)!.pinned)
    await id('newChat').click()
    await until(async () => ![copy, first, second, night].includes(await at()))

    // Branches, a folder without changes, and what divides the parts of a change.
    await id('git').click()
    await page.locator('.blankPane', { hasText: '変更はありません' }).waitFor()
    await id('branchMenu').click()
    await page
      .locator('.menu [role=menuitemcheckbox], .menu [role=menuitem]', { hasText: 'rounding' })
      .click()
    await until(() => git('branch', '--show-current').trim() === 'rounding')
    await id('branchMenu').filter({ hasText: 'rounding' }).waitFor()
    await id('branchMenu').click()
    await page.locator('.menu [aria-checked=true]', { hasText: 'rounding' }).waitFor()
    await page.keyboard.press('Escape')
    const file = path.join(project, 'hours.js')
    fs.writeFileSync(
      file,
      fs.readFileSync(file, 'utf8').replace('minutes / 60', 'minutes / 30').replace('last = 1', 'last = 2')
    )
    await id('refreshChanges').click()
    await page.locator('.line.hunk').nth(1).waitFor()
    assert.match((await page.locator('.line.hunk').first().textContent())!, /@@/)
    await shot('regained-change')

    // In the list of commands the arrows choose, and Enter does it.
    await page.keyboard.press('ControlOrMeta+Shift+k')
    await page.locator('.palette input').fill('作業ツリー')
    const chosen = () => page.locator('.palette [aria-selected=true]').getAttribute('data-command')
    await page.locator('.palette [data-command]').nth(2).waitFor()
    const names = await page
      .locator('.palette [data-command]')
      .evaluateAll((all) => all.map((x) => (x as HTMLElement).dataset.command))
    assert.equal(await chosen(), names[0])
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    assert.equal(await chosen(), names[2])
    await page.keyboard.press('ArrowUp')
    assert.equal(await chosen(), names[1])
    await page.keyboard.press('Escape')
    await palette('会話の一覧へ移る')
    await until(() => page.evaluate(() => !!document.activeElement?.closest('.sideList [data-active=true]')))

    // The editor numbers its lines and colors the words of the language.
    await palette('hours.js')
    await page.locator('.cm-lineNumbers .cm-gutterElement', { hasText: /^2$/ }).waitFor()
    const colors = await page
      .locator('.editorPane .cm-line')
      .first()
      .locator('span')
      .evaluateAll((all) => new Set(all.map((x) => getComputedStyle(x).color)).size)
    assert.ok(colors >= 2, 'one color only')

    // Back through the tabs in the order of use, and through those of one kind.
    const front = () => page.locator('.tabChip [role=tab][aria-selected=true]').textContent()
    const adding = id('addTab')
    const add = async (what: string) => {
      await adding.click()
      await item(what).click()
    }
    await add('add-search')
    await add('add-terminal')
    await add('add-terminal')
    await until(async () => (await page.locator('.tabChip').count()) === 5)
    const last = await front()
    await palette('同じ種類の前のタブ')
    await until(async () => (await front()) !== last)
    await palette('直前のタブ')
    await until(async () => (await front()) === last)
    await palette('タブの履歴を戻る')
    await until(async () => (await front()) !== last)
    await palette('タブの履歴を進む')
    await until(async () => (await front()) === last)
    // An agent with a screen of its own begins in a tab, once the person agrees.
    await add('add-agent-claude')
    await page.locator('.blankPane .primary').click()
    await until(() => (fs.readFileSync(path.join(bin, 'log'), 'utf8').match(/"screen":\[/g) ?? []).length > 0)
    await shot('regained-tabs')

    // The address is one key away.
    await add('add-browser')
    await page.locator('.startPage').waitFor()
    await page.locator('.startPage h3 .iconButton').first().click()
    await page.keyboard.press('ControlOrMeta+l')
    await until(() => page.evaluate(() => document.activeElement?.closest('.addressBar, .address') !== null))

    // The list shows in which worktree the open conversation works.
    const here = page
      .locator('.rowBox[data-top], .rowBox[data-state=ready]')
      .and(page.locator('[data-active=true]'))
    assert.match((await here.textContent())!, /rounding/)

    await palette('組織')
    await id('createOrg').waitFor()
    await page.keyboard.press('Escape')
    await box.waitFor()
    // A plan says when it will run before it is kept, in the way of the chosen language.
    await palette('予定')
    await id('frequency').locator('[data-value=daily]').click()
    await id('clock').fill('10:15')
    const next = page.locator('.planNext span').first()
    await until(async () => /10:15$/.test((await next.textContent())!))
    assert.match((await next.textContent())!, /^\d{4}\/\d\d\/\d\d /)
    await page.locator('.pageMenu [data-category=theme], .pageMenu [data-id=settings]').first().click()
    await id('locale').selectOption('de')
    await page.locator('.pageMenu [data-id=schedule]').click()
    await id('frequency').locator('[data-value=daily]').click()
    await until(async () => /^\d\d\.\d\d\.\d\d, /.test((await next.textContent())!))
    console.log('Swapping, worktrees, totals and the rest OK')
  } catch (error) {
    app.process().kill('SIGKILL')
    throw error
  } finally {
    await app.close().catch(() => undefined)
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
