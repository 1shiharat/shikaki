const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const until = require('./until.ts')
const { memoryVault, bridge } = require('./fixtures.ts') as {
  memoryVault: (app: import('playwright').ElectronApplication) => Promise<void>
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
const { supabase } = require('./supabaseDouble.ts')
const { supabasePages } =
  require('../dist/shared/organization/supabase.js') as typeof import('../shared/organization/supabase')

/** Loaded before the app. Everything its service asks of the network goes to the double, or nowhere. */
const detour = (base: string) => `
const threads = require('node:worker_threads')
const { Worker } = threads
threads.Worker = class extends Worker {
  constructor(file, options) {
    const code = 'const real = globalThis.fetch;' +
      'globalThis.fetch = (url, init) => real(${JSON.stringify(base)} + encodeURIComponent(String(url)), init);' +
      'require(' + JSON.stringify(String(file)) + ')'
    super(code, { ...options, eval: true })
  }
}`

async function main() {
  const source = process.env.TEST_DATABASE_URL
  if (!source) return console.log('Supabase: left out, because TEST_DATABASE_URL is not set')
  const it = await supabase(source)
  const net = await it.serve()
  const top = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'supa-')))
  const hook = path.join(top, 'detour.cjs')
  fs.writeFileSync(hook, detour(net.base))
  const running: import('playwright').ElectronApplication[] = []

  /** One computer with one person in front of it. */
  async function computer(name: string, { link = '', fresh = false } = {}) {
    const home = path.join(top, name)
    const project = path.join(home, 'Orbit')
    fs.mkdirSync(project, { recursive: true })
    fs.writeFileSync(path.join(project, 'notes.md'), 'Draft\n')
    const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
    if (!fresh) {
      const sid = Number(store.project(project))
      require('./fixtureTrust.ts')(store, project)
      store.run("update threads set provider='local' where id=" + sid)
      store.set('active', sid)
    }
    store.db.close()
    const app = await _electron.launch({
      args: [
        '-r',
        hook,
        '.',
        '--user-data-dir=' + home,
        '--disable-background-networking',
        ...(link ? [link] : [])
      ],
      env: {
        ...process.env,
        LANG: 'ja_JP.UTF-8',
        HOME: home,
        SHIKAKI_HOME: home,
        SHIKAKI_CLI_PATH: '',
        SHIKAKI_TEST_AI: '1',
        SHIKAKI_DISABLE_LOCAL_MODEL: '1',
        SHELL: '/bin/sh'
      }
    })
    running.push(app)
    await memoryVault(app)
    await app.evaluate(({ shell, clipboard }) => {
      Object.defineProperty(shell, 'openExternal', {
        value: async (url: string) => {
          globalThis.link = url
        }
      })
      Object.defineProperty(clipboard, 'writeText', {
        value: (text: string) => {
          globalThis.mockCopy = text
        }
      })
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    let follows = false
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const size = async (width: number) => {
      await app.evaluate(({ BrowserWindow }, width) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.setMinimumSize(320, 400)
        win.setContentSize(width, 860)
      }, width)
      await page.waitForFunction((width) => innerWidth === width, width)
    }
    /** One picture each way, and nothing may be wider than its place. */
    const shot = async (name: string) => {
      await page.waitForTimeout(300)
      const wide = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('.joinCard, .joinCard *, dialog[open]')]
          .filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflowX === 'visible')
          .filter((x) => x.clientWidth)
          .map((x) => x.outerHTML.slice(0, 120))
      )
      assert.deepEqual(wide, [], name)
      if (!process.env.SCENE_DIR) return
      for (const colorScheme of follows ? (['light', 'dark'] as const) : (['light'] as const)) {
        await page.emulateMedia({ colorScheme })
        await page.waitForFunction((x) => document.documentElement.dataset.scheme === x, colorScheme)
        await picture(page, path.join(process.env.SCENE_DIR, name + '-' + colorScheme + '.png'))
      }
      await page.emulateMedia({ colorScheme: 'light' })
    }
    /** Takes light and dark from the computer, which the pictures switch. */
    const follow = async () => {
      const menu = page.locator('.pageMenu [data-category=theme]')
      if (!(await menu.isVisible())) await id('settings').click()
      await menu.click()
      await page.locator('[data-theme=system]').click()
      follows = true
    }
    /** The same on the first screen, which has its own choice of them. */
    const followFirst = async () => {
      await page.locator('select:has(option[value=system])').first().selectOption('system')
      follows = true
    }
    /** Wide and narrow, for what is looked at closely. */
    const close = async (name: string) => {
      await shot('fix-' + name)
      await size(720)
      await shot('fix-' + name + '-720')
      await size(1320)
    }
    const organization = async () => {
      const menu = page.locator('.pageMenu [data-id=org]')
      await id('settings').or(menu).first().waitFor()
      if (!(await menu.isVisible())) await id('settings').click()
      await menu.click()
    }
    const focused = (value: string) =>
      page.waitForFunction((value) => (document.activeElement as HTMLElement)?.dataset.id === value, value)
    const files = () =>
      ['studio.db', 'studio.db-wal']
        .map((x) => path.join(home, x))
        .filter((x) => fs.existsSync(x))
        .map((x) => fs.readFileSync(x).toString('latin1'))
        .join('')
    return {
      app,
      page,
      id,
      size,
      follow,
      followFirst,
      shot,
      close,
      organization,
      focused,
      files,
      call: bridge(page)
    }
  }

  try {
    // The administrator, from nothing but a token.
    it.add('Shop')
    it.add('Old', 'INACTIVE')
    const one = await computer('one')
    const { page, id, shot } = one
    await one.follow()
    const problem = (name: string) => page.locator('[data-problem=' + name + ']')
    const supabaseWay = async () => {
      await one.organization()
      await id('createOrg').click()
      await page.locator('.wayChoice [role=radio]').filter({ hasText: 'Supabase' }).click()
      await id('supabaseSetup').waitFor()
    }
    await one.organization()
    await id('linkCard').waitFor()
    await shot('00-join')
    await id('createOrg').click()
    await shot('01-gateway')
    await supabaseWay()
    const field = page.locator('[name=token]')
    assert.equal(await id('supabaseSetup').locator('input').count(), 1, 'only the token is asked for')
    assert.equal(await field.getAttribute('type'), 'password')
    await shot('02-token')
    // The window is never narrower than 900. At 640 the card is about as wide as a phone.
    for (const width of [900, 640]) {
      await one.size(width)
      await shot('02-token-' + width)
    }
    await one.size(1320)
    await id('setupToken').locator('[data-url]').click()
    assert.equal(await one.app.evaluate(() => globalThis.link), supabasePages.tokens)
    await id('differences').press('Enter')
    await page.locator('.differences').waitFor()
    await page.waitForTimeout(400)
    await page.locator('.differences tr').last().scrollIntoViewIfNeeded()
    assert.equal(await page.locator('.differences tbody tr').count(), 10)
    await shot('03-differences')
    await id('differences').press('Enter')
    await id('detailedSetup').click()
    await page.locator('[name=admin]').scrollIntoViewIfNeeded()
    await shot('04-by-hand')
    await id('detailedSetup').click()

    // Whatever is wrong with the token says so, in words, with what to do.
    const send = async (token: string) => {
      await field.fill(token)
      await field.press('Enter')
    }
    const plain = async () => {
      const text = await page.locator('body').innerText()
      assert.doesNotMatch(text, /Error:|Bearer|sbp_\w|[{}]|undefined/)
      for (const secret of it.secrets()) assert.ok(!text.includes(secret))
    }
    await send('sbp_' + 'fc' + 'b'.repeat(32))
    await problem('token').waitFor()
    assert.equal(await field.inputValue(), '')
    await plain()
    await shot('05-token-wrong')
    type Asked = { method: string; url: string }
    const cases: [string, () => object][] = [
      ['permission', () => ({ status: 403, body: { message: 'no' } })],
      ['limit', () => ({ status: 429, headers: { 'x-ratelimit-reset': '42' }, body: {} })],
      [
        'network',
        () => {
          throw Error('cut')
        }
      ]
    ]
    for (const [name, answer] of cases) {
      it.world.special = answer
      await send(it.token)
      await problem(name).waitFor()
      await page.waitForFunction(
        (left) => !!document.querySelector<HTMLInputElement>('[name=token]')!.value === left,
        name !== 'permission'
      )
      await plain()
      await shot('05-' + name)
    }
    it.world.special = undefined

    await send(it.token)
    await id('setupChoose').waitFor()
    await id('cost').waitFor()
    await shot('06-choose-new')
    await id('takeProject').click()
    await page.locator('[name=ref]').selectOption({ label: 'Shop' })
    await id('adds').waitFor()
    await shot('07-choose-existing')
    await id('setupChoose').locator('[name=person]').fill('River')
    await id('setupChoose').locator('[name=company]').fill('Orbit')
    const before = it.asked.length
    await id('startSetup').click()
    await id('cancelDecision').waitFor()
    await shot('08-confirm-existing')
    await id('cancelDecision').click()
    assert.equal(it.asked.length, before, 'nothing is added before it was agreed to')
    await page.locator('[name=ref]').selectOption({ value: it.projects[1].ref })
    await problem('paused').waitFor()
    await shot('07-paused')
    await id('makeProject').click()
    await one.size(640)
    await shot('06-choose-new-640')
    await one.size(1320)
    await id('setupChoose').locator('[name=company]').fill('Orbit')
    await id('setupChoose').locator('[name=person]').fill('River')
    await id('setupChoose').locator('[name=team]').fill('Dev')

    // Full first. Then it is made, the tables fail once, and it goes on from there.
    it.world.special = (asked: Asked) =>
      asked.method === 'POST' && asked.url.endsWith('/v1/projects')
        ? { status: 400, body: { message: 'The maximum limit of 2 active free projects is reached' } }
        : undefined
    await id('setupChoose').locator('[name=team]').press('Enter')
    await id('acceptDecision').waitFor()
    await shot('08-confirm-new')
    await id('acceptDecision').click()
    await problem('full').waitFor()
    await plain()
    await shot('09-full')
    assert.equal(
      await id('setupChoose').locator('[name=company]').inputValue(),
      'Orbit',
      'nobody types it twice'
    )
    assert.equal(it.projects.length, 2)
    it.world.special = (asked: Asked) =>
      asked.url.endsWith('/database/query') ? { status: 400, body: { message: 'syntax {x}' } } : undefined
    it.world.slow = 3
    await id('startSetup').click()
    await id('acceptDecision').click()
    await page.locator('.setupSteps [data-state=now]').filter({ hasText: '待つ' }).waitFor()
    await shot('10-running')
    // Leaving the page does not stop it.
    await page.locator('.pageMenu [data-category=theme]').click()
    await supabaseWay()
    // Stopping leaves the project alone. With the token again it goes on from there.
    await id('stopSetup').click()
    await id('setupToken').locator('[data-id=setupBegun]').waitFor()
    await shot('10-stopped')
    await send(it.token)
    await id('setupResume').waitFor()
    await shot('10-go-on')
    await id('setupResume').click()
    await problem('sql').waitFor({ timeout: 40000 })
    await plain()
    await shot('11-sql')
    assert.match(await id('standing').innerText(), /途中までの状態にはなりません/)
    await one.close('stopped-tables')
    // The tables are in, and only the last step is refused. The words say exactly that.
    it.world.special = (asked: Asked & { body: string }) =>
      asked.body.includes('"register"') ? { status: 400, body: { message: 'Invalid invitation' } } : undefined
    await id('setupAgain').click()
    await problem('owner').waitFor({ timeout: 30000 })
    assert.match(await id('standing').innerText(), /表と公開鍵は用意できました/)
    await one.close('stopped-owner')
    it.world.special = undefined
    await id('setupAgain').click()
    await id('setupDone').waitFor({ timeout: 30000 })
    assert.equal(it.projects.length, 3, 'the project is made once')
    await one.focused('openOrganization')
    await plain()
    await shot('12-done')
    await id('setupDone').locator('[data-url]').click()
    await page.waitForFunction(() => true)
    assert.equal(await one.app.evaluate(() => globalThis.link), supabasePages.tokens)
    // Offline right now. The key stays, and giving it up is a question of its own.
    it.world.special = (asked: Asked) => {
      if (asked.url.includes('/rpc/')) throw Error('offline')
    }
    await id('openOrganization').click()
    await problem('network').waitFor()
    assert.equal(await id('setupDrop').count(), 0)
    assert.equal(await id('openOrganization').innerText(), 'もう一度開く')
    await one.close('open-again')
    await id('setupForget').click()
    await id('cancelDecision').waitFor()
    await one.close('open-forget')
    await id('cancelDecision').click()
    it.world.special = undefined
    await id('openOrganization').focus()
    await page.keyboard.press('Enter')
    await page.locator('[data-org=team]').waitFor()
    await shot('13-organization')

    await page.locator('[data-org=team]').click()
    await page.locator('[name=person]').fill('Mika')
    await page.locator('[name=team]').fill('Design')
    await page.locator('[name=team]').press('Enter')
    await id('inviteCode').waitFor()
    await shot('14-invite')
    await id('inviteCode').locator('button').click()
    await until(page, () => !!document.querySelector('[data-id=inviteCode]'))
    const link: string = await one.app.evaluate(() => globalThis.mockCopy)
    assert.match(link, /^shikaki:\/\/join\/supabase\?ref=[a-z]{20}&key=sb_publishable_\w+&code=[a-f0-9]{64}$/)

    // One more goes to the wrong person, is seen in the list and taken back.
    await page.locator('[name=person]').fill('Wrong')
    await page.locator('[name=access]').selectOption('admin')
    await page.locator('[name=person]').press('Enter')
    const waiting = id('openInvites').locator('li')
    await waiting.filter({ hasText: 'Wrong' }).waitFor()
    assert.equal(await waiting.count(), 2)
    await one.close('invites')
    // Another one for the same name. Only its own link goes, and only once it is really taken back.
    const first = await id('inviteCode').innerText()
    await page.locator('[name=person]').fill('Wrong')
    await page.locator('[name=person]').press('Enter')
    await waiting.nth(2).waitFor()
    const copied = await id('inviteCode').innerText()
    assert.notEqual(copied, first)
    const withdraw = async (role: string) => {
      const row = waiting.filter({ hasText: 'Wrong' }).filter({ hasText: role })
      await row.locator('[data-id=withdraw]').click()
      await id('acceptDecision').waitFor()
      return row
    }
    const older = await withdraw('管理者')
    await one.close('invites-withdraw')
    await id('acceptDecision').click()
    await older.waitFor({ state: 'detached' })
    assert.equal(await id('inviteCode').innerText(), copied)
    it.world.special = (asked: Asked & { body: string }) => {
      if (asked.body.includes('"withdraw"')) throw Error('offline')
    }
    await withdraw('メンバー')
    await id('acceptDecision').click()
    await page.locator('.toasts [data-kind=error]').first().waitFor()
    assert.equal(await id('inviteCode').innerText(), copied)
    it.world.special = undefined
    await withdraw('メンバー')
    await id('acceptDecision').click()
    await waiting.filter({ hasText: 'Wrong' }).waitFor({ state: 'detached' })
    await id('inviteCode').waitFor({ state: 'detached' })
    assert.equal(await waiting.count(), 1)

    // The second person. First the ways it can go wrong, then the link alone.
    const two = await computer('two')
    await two.follow()
    await two.organization()
    const paste = (text: string) =>
      two.page.locator('[name=link]').evaluate((field, text) => {
        const clipboardData = new DataTransfer()
        clipboardData.setData('text', text)
        field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
      }, text)
    await paste(link.slice(0, -8))
    await two.page.locator('[data-problem=link]').waitFor()
    await two.shot('20-link-cut')
    await paste(link.slice(0, -8) + '00000000')
    await two.page.locator('[data-problem=used]').waitFor()
    await two.shot('20-link-used')
    // The same field takes the link of a Gateway, which goes on with its address and code filled in.
    const other = 'a1'.repeat(32)
    await paste('shikaki://join/gateway?url=https%3A%2F%2Fexample.org%2Fteam&code=' + other)
    await two.page.locator('.byHand [name=url]').waitFor()
    assert.equal(await two.page.locator('.byHand [name=url]').inputValue(), 'https://example.org/team')
    assert.equal(await two.page.locator('.byHand [name=invite]').inputValue(), other)
    await two.shot('20-link-gateway')
    await two.id('withoutLink').click()
    await paste('Orbit への招待です ' + link)
    await two.id('invited').waitFor()
    assert.match(await two.id('linkCard').innerText(), /Mika[^]*Orbit[^]*\.supabase\.co/)
    assert.equal((await two.call('state')).org, null, 'looking joins nothing')
    await two.shot('21-invited')
    await two.size(640)
    await two.shot('21-invited-640')
    await two.size(1320)
    await two.id('otherLink').click()
    // The same link opened outside the app, while another page is in front.
    await two.page.locator('.pageMenu [data-category=theme]').click()
    await two.app.evaluate(({ app }, link) => {
      app.emit('open-url', { preventDefault: () => undefined }, link)
    }, link)
    await two.id('invited').waitFor()
    // Who joins what is read first, and pressing Enter again does not agree to it.
    await two.focused('invitedName')
    await two.page.keyboard.press('Enter')
    await two.page.waitForTimeout(500)
    assert.equal((await two.call('state')).org, null)
    await two.close('join')
    // The answer to an earlier link comes after this one was shown.
    const opens = (text: string) =>
      two.app.evaluate(({ app }, text) => {
        app.emit('open-url', { preventDefault: () => undefined }, text)
      }, text)
    const earlier = 'b2'.repeat(32)
    let answered = false
    it.world.special = async (asked: Asked & { body: string }) => {
      if (!asked.body.includes(earlier)) return
      await new Promise((ok) => setTimeout(ok, 1500))
      answered = true
      const invitation = {
        org: crypto.randomUUID(),
        name: 'Trusted',
        person: 'Mika',
        team: '',
        access: 'member'
      }
      return {
        status: 200,
        body: { invitation: { ...invitation, expires: new Date(Date.now() + 1e8).toISOString() } }
      }
    }
    await opens(link.slice(0, -64) + earlier)
    await two.page.locator('[data-id=linkCard] .spinner').waitFor()
    await opens(link)
    await two.id('invited').waitFor()
    for (let i = 0; i < 50 && !answered; i++) await two.page.waitForTimeout(100)
    await two.page.waitForTimeout(400)
    assert.ok(answered)
    assert.match(await two.id('invited').innerText(), /Orbit/)
    it.world.special = undefined
    // Turning back at the question about unsent words keeps the link for later.
    await two.id('otherLink').click()
    await two.page.locator('.pageMenu [data-category=theme]').click()
    await two.organization()
    await two.id('withoutLink').click()
    await two.page.locator('.byHand [name=url]').fill('https://unsent.example')
    await opens(link)
    await two.id('cancelDecision').click()
    await two.page.locator('.toasts button').filter({ hasText: '開く' }).first().waitFor()
    assert.equal(await two.page.locator('.byHand [name=url]').inputValue(), 'https://unsent.example')
    assert.equal(await two.id('invited').count(), 0)
    await two.page.locator('.toasts button').filter({ hasText: '開く' }).first().click()
    await two.id('acceptDecision').click()
    await two.id('invited').waitFor()
    await two.id('joinLink').focus()
    await two.page.keyboard.press('Enter')
    await until(two.page, async () => !!(await window.shikaki.call('state')).org)
    const joined = (await two.call('state')).org!
    assert.deepEqual([joined.name, joined.person, joined.access], ['Orbit', 'Mika', 'member'])
    await two.page.locator('[data-org=overview]').waitFor()
    await two.shot('22-joined')
    await two.id('backToWork').click()
    const box = writing(two.page)
    await box.fill('*')
    await box.press('Enter')
    await two.page.locator('.assistant').first().waitFor()
    await until(two.page, async () => {
      const state = await window.shikaki.call('state')
      return !state.running.length && state.org?.pending === 0
    })

    // What the second person used is on the page of the administrator.
    await page.locator('[data-org=usage]').click()
    await page.locator('button[aria-pressed]').filter({ hasText: 'メンバー' }).click()
    await page.getByText('Mika').first().waitFor()
    const report = (await one.call('report')) as unknown as { rows: { person: string; calls: number }[] }
    assert.deepEqual(
      report.rows.map((x) => [x.person, x.calls]),
      [['Mika', 1]]
    )
    await shot('23-usage')
    await page.locator('[data-org=team]').click()
    await page.locator('.people li').nth(1).waitFor()
    await shot('24-people')

    // A third computer is started by the link. It was used already, and says so.
    const three = await computer('three', { link })
    await three.page.locator('[data-problem=used]').waitFor()
    await three.shot('25-started-by-link')
    await three.follow()
    await three.organization()
    const invite = async (person: string) =>
      (await one.call('invite', { person, team: 'Design', access: 'member' })) as unknown as string
    const show = async (who: typeof one, text: string) => {
      await who.page.locator('[name=link]').fill(text)
      await who.page.locator('[name=link]').press('Enter')
    }
    const late = await invite('Sky')
    await it.pool.query("update shikaki.invites set expires = now() - interval '1 minute'")
    await show(three, late)
    await three.page.locator('[data-problem=late]').waitFor()
    await three.shot('26-link-late')
    it.projects[2].status = 'INACTIVE'
    await show(three, late)
    await three.page.locator('[data-problem=paused]').waitFor()
    await three.shot('26-link-paused')
    it.projects[2].status = 'ACTIVE_HEALTHY'

    // A computer where nothing was ever done, started by a link that is still good.
    const four = await computer('four', { link: await invite('Sky'), fresh: true })
    await four.page.locator('.welcome [data-id=invited]').waitFor()
    assert.match(await four.id('linkCard').innerText(), /Sky[^]*Orbit/)
    await four.focused('invitedName')
    await four.followFirst()
    await four.shot('27-first-start')
    await four.id('joinLink').focus()
    await four.page.keyboard.press('Enter')
    await four.id('guideOpen').waitFor()
    assert.equal((await four.call('state')).org!.person, 'Sky')
    await four.shot('27-first-start-joined')
    // And one where the link is pasted into the first screen.
    const five = await computer('five', { fresh: true })
    await five.followFirst()
    await five.id('join').click()
    await five.id('linkCard').waitFor()
    await five.shot('28-first-paste')
    await show(five, await invite('Rain'))
    await five.id('invited').waitFor()
    await five.id('joinLink').click()
    await five.id('guideOpen').waitFor()
    assert.equal((await five.call('state')).org!.person, 'Rain')

    // A project that holds an organization already. Who is in it renews the tables, and who is not
    // becomes an owner of it.
    const existing = async (who: typeof one) => {
      await who.id('createOrg').click()
      await who.page.locator('.wayChoice [role=radio]').filter({ hasText: 'Supabase' }).click()
      await who.page.locator('[name=token]').fill(it.token)
      await who.page.locator('[name=token]').press('Enter')
      await who.id('takeProject').click()
      await who.page.locator('[name=ref]').selectOption({ value: it.projects[2].ref })
      await who.page.locator('[role=radio]').filter({ hasText: 'Orbit' }).waitFor()
    }
    await four.organization()
    await four.id('orgMenu').click()
    await four.page.locator('[role=menuitem]').filter({ hasText: '別の組織に参加' }).click()
    await existing(four)
    await four.shot('40-renew')
    await four.id('startSetup').click()
    await four.id('setupDone').waitFor({ timeout: 30000 })
    await four.shot('41-renewed')
    await four.id('openOrganization').click()
    await four.id('setupToken').waitFor()
    await existing(three)
    await three.shot('42-become-owner')
    await three.page.locator('[role=radio]').filter({ hasText: '別の組織を新しく作る' }).click()
    await three.page.locator('[name=company]').waitFor()
    await three.shot('43-another-there')
    await three.id('leaveSetup').click()
    await three.id('setupToken').waitFor()

    // The administrator lost the first computer. Another one becomes an owner, and revokes it.
    await five.app.close()
    const six = await computer('six')
    await six.follow()
    await six.organization()
    await six.id('createOrg').click()
    await six.page.locator('.wayChoice [role=radio]').filter({ hasText: 'Supabase' }).click()
    it.world.special = async (asked: Asked) => {
      if (asked.url.endsWith('/organizations/orbit')) await new Promise((ok) => setTimeout(ok, 2500))
    }
    await six.page.locator('[name=token]').fill(it.token)
    await six.page.locator('[name=token]').press('Enter')
    // The costs are still being read when something else is chosen already.
    await six.id('takeProject').click()
    await six.page.locator('[name=ref]').selectOption({ value: it.projects[2].ref })
    await six.page.locator('[role=radio]').filter({ hasText: 'Orbit' }).waitFor({ timeout: 2000 })
    await six.page.waitForTimeout(3000)
    it.world.special = undefined
    await six.id('setupChoose').locator('[name=person]').fill('River 2')
    await six.id('startSetup').click()
    await six.id('acceptDecision').click()
    await six.id('setupDone').waitFor({ timeout: 30000 })
    await six.id('openOrganization').click()
    await six.page.locator('[data-org=team]').click()
    const devices = six.page.locator('[data-id=devices] li')
    const old = devices.filter({ hasText: '所有者' }).filter({ hasNotText: 'この PC' })
    await old.waitFor()
    assert.equal(await devices.filter({ hasText: 'この PC' }).locator('button').count(), 0)
    await six.close('owners')
    await old.locator('button').click()
    await six.id('acceptDecision').waitFor()
    await six.close('owners-revoke')
    await six.id('acceptDecision').click()
    await devices.filter({ hasText: '禁止' }).waitFor()
    await one.call('report').then(
      () => assert.fail('the lost computer still reads'),
      () => undefined
    )
    for (const language of ['de', 'fr', 'pt-BR', 'ko', 'zh-TW']) {
      await three.page.evaluate((language) => localStorage.setItem('lang', language), language)
      await three.page.reload()
      await three.organization()
      await three.id('linkCard').waitFor()
      await three.size(900)
      await three.shot('30-join-' + language + '-900')
      await three.size(1320)
      await three.id('createOrg').click()
      await three.page.locator('.wayChoice [role=radio]').filter({ hasText: 'Supabase' }).click()
      await three.id('supabaseSetup').waitFor()
      await three.id('differences').click()
      await three.size(900)
      await three.page.waitForTimeout(400)
      await three.page.locator('.differences tr').last().scrollIntoViewIfNeeded()
      await three.shot('31-token-' + language + '-900')
      await three.size(1320)
    }

    for (const who of [one, two, three, four, six]) {
      const all = who.files() + JSON.stringify(await who.call('state'))
      for (const secret of it.secrets()) assert.ok(!all.includes(secret))
    }
    const code = new URL(link).searchParams.get('code')!
    assert.ok(!two.files().includes(code))
    assert.ok(!it.asked.some((x: Asked) => x.method === 'DELETE' || x.method === 'PATCH'))
    console.log('Supabase: a token makes the organization, a link alone joins it, and the usage arrives')
  } catch (error) {
    if (process.env.SCENE_DIR)
      for (const [i, app] of running.entries())
        await picture(await app.firstWindow(), path.join(process.env.SCENE_DIR, 'failed-' + i + '.png'))
    throw error
  } finally {
    for (const app of running) await app.close().catch(() => undefined)
    net.close()
    await it.close()
    fs.rmSync(top, { recursive: true, force: true })
  }
}
void main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
