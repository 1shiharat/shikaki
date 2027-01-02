const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { memoryVault, bridge } = require('./fixtures.ts') as {
  memoryVault: (app: import('playwright').ElectronApplication) => Promise<void>
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
const { connection } =
  require('../dist/shared/integrations/catalog.js') as typeof import('../shared/integrations/catalog')
type Answer = { status?: number; body: object }

/** Loaded before the app. Everything its service asks of the network goes to the double, or nowhere. */
const detour = (base: string, hurry: string) => `
const threads = require('node:worker_threads')
const { Worker } = threads
threads.Worker = class extends Worker {
  constructor(file, options) {
    const code = 'const real = globalThis.fetch, wait = globalThis.setTimeout;' +
      'globalThis.setTimeout = (act, ms, ...rest) => wait(act, ms === 300000 && ' +
      'require("node:fs").existsSync(' + JSON.stringify(${JSON.stringify(hurry)}) + ') ? 200 : ms, ...rest);' +
      'globalThis.fetch = (url, init) => real(${JSON.stringify(base)} + encodeURIComponent(String(url)), init);' +
      'require(' + JSON.stringify(String(file)) + ')'
    super(code, { ...options, eval: true })
  }
}`

async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'google-')))
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  const asked: { url: string; body: string }[] = []
  const now = Date.now()
  const letter = (id: string) => ({
    id,
    internalDate: String(now),
    snippet: 'The draft is ready.',
    labelIds: ['UNREAD'],
    payload: {
      headers: [
        { name: 'From', value: 'River <river@example.org>' },
        { name: 'Subject', value: 'Draft' }
      ]
    }
  })
  const event = {
    id: 'e1',
    summary: 'Review',
    organizer: { email: 'river@example.org' },
    updated: new Date(now)
  }
  let special: ((url: string) => Answer | undefined) | undefined
  let address = 'river@example.org'
  const usual = (url: string): Answer => {
    if (url.endsWith('/profile')) return { body: { emailAddress: address } }
    if (url.includes('fields=summary')) return { body: {} }
    if (url.endsWith('/token'))
      return { body: { access_token: crypto.randomUUID(), refresh_token: 'again', expires_in: 3600 } }
    if (/\/messages\/\w+\?/.test(url)) return { body: letter(/\/messages\/(\w+)/.exec(url)![1]) }
    if (url.includes('/messages?')) return { body: { messages: [{ id: 'a' }, { id: 'b' }] } }
    return { body: { items: [event] } }
  }
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (part) => (body += part))
    req.on('end', () => {
      const url = decodeURIComponent(req.url!.slice(1))
      asked.push({ url, body })
      const answer = special?.(url) ?? usual(url)
      res.writeHead(answer.status ?? 200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(answer.body))
    })
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const base = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port + '/'
  const hook = path.join(home, 'detour.cjs')
  // While this file exists, the long wait for the browser is over at once.
  const hurry = path.join(home, 'hurry')
  fs.writeFileSync(hook, detour(base, hurry))
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  require('./fixtureTrust.ts')(store, project)
  store.set('active', sid)
  store.db.close()
  const made = {
    clientId: '1234567890-' + 'q'.repeat(28) + 'wxyz.apps.googleusercontent.com',
    secret: String(crypto.randomUUID())
  }
  const save = (kind: string) => {
    const file = path.join(home, 'client_' + 'secret_' + kind + '.json')
    const content = { client_id: made.clientId, ['client_' + 'secret']: made.secret }
    fs.writeFileSync(file, JSON.stringify({ [kind]: content }))
    return file
  }
  const app = await _electron.launch({
    args: ['-r', hook, '.', '--user-data-dir=' + home, '--disable-background-networking'],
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
  try {
    await memoryVault(app)
    await app.evaluate(({ app, shell }) => {
      // Nothing of a test may come before what the person at this computer is doing.
      Object.defineProperty(app, 'focus', {
        value: () => (globalThis.fronted = true)
      })
      Object.defineProperty(shell, 'openExternal', {
        value: async (url: string) => {
          globalThis.link = url
        }
      })
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    const call = bridge(page)
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const dialog = id('connectDialog')
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      const wide = await page.evaluate(() => [
        document.documentElement.scrollWidth - innerWidth,
        ...[...document.querySelectorAll('dialog[open], dialog[open] .modalBox > *')].map(
          (x) => x.scrollWidth - x.clientWidth
        )
      ])
      assert.ok(
        wide.every((x) => x <= 0),
        name + ' ' + wide
      )
    }
    /** The address the browser would show. It is taken, so that every one is new. */
    const opened = async () => {
      for (let i = 0; i < 100; i++) {
        const url = await app.evaluate(() => {
          const url = globalThis.link
          globalThis.link = ''
          return url
        })
        if (url) return url
        await page.waitForTimeout(50)
      }
      throw Error('Nothing opened')
    }
    const comeBack = async (reply = 'code=mock') => {
      const params = new URL(await opened()).searchParams
      await fetch(params.get('redirect_uri') + '?' + reply + '&state=' + params.get('state'))
      return params
    }
    const size = (width: number) =>
      app.evaluate(({ BrowserWindow }, width) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.setMinimumSize(320, 400)
        win.setContentSize(width, 860)
      }, width)
    const sign = id('saveConnection')
    const problem = (name: string) => dialog.locator('[data-problem=' + name + ']')
    /** Text for people, in which nothing of a raw answer may appear. */
    const plain = async () => {
      const text = await dialog.innerText()
      assert.doesNotMatch(text, /Authorization|Error:|invalid_|accessNot|SERVICE_|[{}]/)
      assert.ok(!text.includes(made.secret) && !text.includes(made.clientId))
    }
    await page.locator('button[data-mode=inbox]').click()
    await id('inboxMenu').click()
    await page.locator('.menu [data-id=connectors]').click()

    // The first Google service, before anything is registered.
    await page.locator('[data-service=gmail]').click()
    await id('googleSteps').waitFor()
    assert.ok(await sign.isDisabled())
    for (const api of ['gmail', 'calendar-json', 'drive'])
      assert.equal(await dialog.locator('[data-url$="apiid=' + api + '.googleapis.com"]').count(), 1)
    // What was typed by hand is not lost to a click beside the box.
    await id('typeClient').click()
    await dialog.locator('[name=googleId]').fill('demo')
    await page.mouse.click(5, 5)
    await id('acceptDecision').waitFor()
    await page.keyboard.press('Escape')
    await id('acceptDecision').waitFor({ state: 'detached' })
    assert.equal(await dialog.locator('[name=googleId]').inputValue(), 'demo')
    await dialog.locator('[name=googleId]').fill('')
    await id('typeClient').click()
    assert.equal(await dialog.locator('[name=target], [name=name], [name=days]').count(), 0)
    assert.equal(await dialog.locator('[name=allowWrite]').isChecked(), false)
    await shot('1-none-light')
    for (const width of [360, 400]) {
      await size(width)
      await page.waitForFunction((width) => innerWidth === width, width)
      await shot('1-none-' + width)
    }
    await size(1320)
    for (const link of await dialog.locator('[data-url]').all()) {
      await link.click()
      const url = new URL(await opened())
      assert.equal(url.origin, 'https://console.cloud.google.com')
      assert.equal(url.href, await link.getAttribute('data-url'))
    }
    const file = dialog.locator('input[type=file]')
    // Dropping gives the same file as choosing it, so it is taken from a field of the test.
    await page.evaluate(() => {
      const field = document.createElement('input')
      field.type = 'file'
      field.id = 'dropped'
      document.body.append(field)
    })
    await page.locator('#dropped').setInputFiles(save('web'))
    await page.evaluate(() => {
      const field = document.querySelector<HTMLInputElement>('#dropped')!
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(field.files![0])
      field.remove()
      const target = document.querySelector('.dropFile')!
      for (const type of ['dragover', 'drop'])
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }))
    })
    await dialog.locator('[data-unfit=web]').waitFor()
    await shot('2-web-client')
    await file.setInputFiles(save('installed'))
    await id('googleSteps').waitFor({ state: 'detached' })
    await page.waitForFunction(() => (document.activeElement as HTMLElement).dataset.id === 'saveConnection')
    await shot('3-registered')
    await dialog.locator('.unfoldLine').click()
    await dialog.locator('[name=target]').waitFor()
    assert.equal(await dialog.locator('[name=target]').inputValue(), 'INBOX')
    assert.match(await id('googleClient').innerText(), /1234567890-…wxyz/)
    await page.waitForTimeout(350)
    await shot('3-registered-more')
    await dialog.locator('.unfoldLine').click()

    // Waiting for the browser, and giving up on it with the keyboard alone.
    await sign.press('Enter')
    await id('googleWaiting').waitFor()
    const first = new URL(await opened()).searchParams
    await page.mouse.click(5, 5)
    await page.waitForTimeout(200)
    assert.ok(await id('googleWaiting').isVisible())
    await shot('4-waiting')
    await page.waitForFunction(() => (document.activeElement as HTMLElement).dataset.id === 'stopSignIn')
    await page.keyboard.press('Enter')
    await sign.waitFor()
    assert.equal(await dialog.locator('[role=alert]').count(), 0)
    await sign.press('Enter')
    await opened()
    await page.keyboard.press('Escape')
    await sign.waitFor()
    assert.equal(asked.length, 0)

    // Every way it can fail says what to do, and the next try starts from there.
    await sign.click()
    const second = await comeBack('error=access_denied')
    assert.notEqual(first.get('state'), second.get('state'))
    await problem('denied').waitFor()
    await plain()
    await shot('5-denied')
    for (const [error, name] of [
      ['invalid_grant', 'expired'],
      ['invalid_client', 'client']
    ]) {
      special = (url) => (url.endsWith('/token') ? { status: 400, body: { error } } : undefined)
      await sign.click()
      await comeBack()
      await problem(name).waitFor()
      await plain()
      await shot('5-' + name)
    }
    await id('googleSteps').waitFor()
    await id('keepClient').click()
    special = (url) => (url.endsWith('/token') ? { body: { access_token: 'x', scope: 'openid' } } : undefined)
    await sign.click()
    await comeBack()
    await problem('scope').waitFor()
    await shot('5-scope')
    const other = http.createServer()
    await new Promise<void>((ok) => other.listen(48137, '127.0.0.1', ok))
    await sign.click()
    await problem('busy').waitFor()
    await shot('5-busy')
    await new Promise((ok) => other.close(ok))
    fs.writeFileSync(hurry, '')
    await sign.click()
    await problem('late').waitFor()
    await plain()
    await shot('5-late')
    fs.rmSync(hurry)
    await opened()
    await id('redoClient').click()
    await id('googleSteps').waitFor()
    await id('keepClient').click()
    special = (url) =>
      url.includes('/messages?')
        ? { status: 403, body: { error: { code: 403, errors: [{ reason: 'accessNotConfigured' }] } } }
        : undefined
    await sign.click()
    const agreed = await comeBack()
    assert.match(agreed.get('scope')!, /gmail\.readonly$/)
    await id('googleLinked').waitFor()
    await problem('disabled').waitFor()
    await plain()
    await shot('6-disabled')
    await dialog.locator('[data-url]').click()
    assert.equal(
      await opened(),
      'https://console.cloud.google.com/apis/enableflow;apiid=gmail.googleapis.com'
    )
    special = undefined
    await id('readAgain').click()
    await id('linkNext').waitFor()
    assert.match(await dialog.innerText(), /river@example.org につながりました[^]*2 件/)
    assert.ok(await app.evaluate(() => globalThis.fronted))
    await page.waitForFunction(() => (document.activeElement as HTMLElement).dataset.id === 'linkNext')
    await shot('7-linked')

    // The second service: one press here, and agreeing in the browser.
    await page.keyboard.press('Enter')
    await id('googleWaiting').waitFor()
    const next = await comeBack()
    assert.equal(next.get('client_id'), made.clientId)
    assert.match(next.get('scope')!, /calendar\.events\.readonly$/)
    await dialog.getByText('Google カレンダー につながりました').waitFor()
    await dialog.getByText('1 件').waitFor()
    assert.equal(await id('linkNext').count(), 0)
    // This one did not say whose it is, so it can be named here.
    await shot('8-second-linked')
    await dialog.locator('[name=name]').fill('Team')
    await dialog.locator('[name=name]').press('Enter')
    await dialog.getByText('Team につながりました').waitFor()
    assert.equal(await dialog.locator('[name=name]').count(), 0)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    const list = await call('connectors', { command: { action: 'list' } })
    assert.deepEqual(
      list.map((x) => x.config.allowWrite),
      [false, false]
    )
    for (const secret of [made.secret, made.clientId, 'again'])
      assert.ok(!JSON.stringify([list, await call('state')]).includes(secret))

    // A permission that ran out is named in the list and repaired from there.
    special = (url) => (url.includes('/messages?') ? { status: 401, body: {} } : undefined)
    const mail = page.locator('[data-account="' + list.find((x) => x.config.service === 'gmail')!.id + '"]')
    await mail.locator('[aria-haspopup=menu]').click()
    await page.locator('.menu [data-id=readNow]').click()
    await page.locator('[data-problem=expired]').waitFor()
    await shot('9-expired-list')
    await page.locator('[data-problem=expired] button').click()
    await sign.waitFor()
    await shot('9-expired-again')
    // The first reading after signing in may fail the same way, and the way out must work then too.
    await sign.click()
    await comeBack()
    await id('signAgain').click()
    await sign.waitFor()
    special = undefined
    address = 'lake@example.org'
    // Another account was chosen and does not say whose it is. The address of the one before must be gone.
    special = (url) => (url.endsWith('/profile') ? { status: 500, body: {} } : undefined)
    await sign.click()
    await comeBack()
    await dialog.getByText('Gmail につながりました').waitFor()
    await dialog.locator('[name=name]').waitFor()
    await dialog.getByText('2 件').waitFor()
    assert.equal(await page.getByText('river@example.org').count(), 0)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    special = undefined
    await mail.locator('[aria-haspopup=menu]').click()
    await page.locator('.menu [data-id=readNow]').click()
    await mail.getByText('lake@example.org').waitFor()
    assert.equal(await page.locator('[data-problem]').count(), 0)

    // Files need a choice of their own, in a narrow window too.
    await page.locator('[data-service=drive]').click()
    await dialog.locator('[name=target]').waitFor()
    await page.waitForFunction(() => (document.activeElement as HTMLInputElement).name === 'target')
    await size(360)
    await shot('10-drive-360')
    await size(1320)
    await dialog.locator('.unfoldLine').click()
    await id('removeClient').click()
    await id('acceptDecision').click()
    // Nothing is stored for the computer any more, but what Gmail was connected with can be taken over.
    await id('googleOffer').waitFor()
    await shot('11-offer')
    await id('adoptClient').click()
    await id('googleOffer').waitFor({ state: 'detached' })
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })

    // A connection made with a registration that was replaced since needs the new one, not another.
    const row = page.locator('[data-account="' + list.find((x) => x.config.service === 'gmail')!.id + '"]')
    const replaced = { clientId: made.clientId.replace('1234567890', '9876543210'), secret: made.secret }
    special = (url) =>
      url.endsWith('/token') ? { body: { access_token: 'x', refresh_token: 'y', expires_in: 1 } } : undefined
    await row.locator('[aria-haspopup=menu]').click()
    await page.locator('.menu [data-id=relink]').click()
    await sign.click()
    await comeBack()
    await id('googleLinked').waitFor()
    await page.waitForTimeout(300)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    await call('googleClient', { command: { do: 'paste', ...replaced } })
    special = (url) =>
      url.endsWith('/token') ? { status: 401, body: { error: 'deleted_client' } } : undefined
    await row.locator('[aria-haspopup=menu]').click()
    await page.locator('.menu [data-id=readNow]').click()
    await page.locator('[data-problem=client] button').click()
    await id('clientMoved').waitFor()
    assert.equal(await id('googleSteps').count(), 0)
    assert.ok(await sign.isEnabled())
    await shot('15-moved')
    special = undefined
    await sign.click()
    assert.equal((await comeBack()).get('client_id'), replaced.clientId)
    await dialog.getByText('2 件').waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })

    // The steps once more in the dark, by hand, and with the longest words in the smallest window.
    await call('googleClient', { command: { do: 'forget' } })
    for (const entry of list) await call('connectors', { command: { action: 'remove', id: entry.id } })
    await page.locator('.pageMenu [data-category=theme]').click()
    await page.locator('[data-theme=dark]').click()
    await page.locator('.pageMenu [data-id=connectors]').click()
    await page.locator('[data-service=gmail]').click()
    await id('googleSteps').waitFor()
    await shot('1-none-dark')
    await id('typeClient').press('Enter')
    await dialog.locator('[name=googleId]').fill('demo')
    await dialog.locator('[name=googleSecret]').fill(made.secret)
    await dialog.locator('[name=googleSecret]').press('Enter')
    await dialog.locator('[data-unfit=mistyped]').waitFor()
    await shot('12-by-hand-dark')
    await dialog.locator('[name=googleId]').fill(made.clientId)
    await dialog.locator('[name=googleId]').press('Enter')
    await id('googleSteps').waitFor({ state: 'detached' })
    await call('googleClient', { command: { do: 'forget' } })
    for (const language of ['de', 'fr', 'pt-BR']) {
      await page.evaluate((language) => localStorage.setItem('lang', language), language)
      await page.reload()
      await page.locator('button[data-mode=inbox]').click()
      await id('inboxMenu').click()
      await page.locator('.menu [data-id=connectors]').click()
      await page.locator('[data-service=gmail]').click()
      await id('googleSteps').waitFor()
      await size(360)
      await page.waitForFunction(() => innerWidth === 360)
      await shot('13-' + language + '-360')
      await size(1320)
    }

    // Another service that refuses its client is not explained with the pages of Google.
    special = (url) =>
      url.endsWith('/token') ? { body: { access_token: 'x', refresh_token: 'y', expires_in: 1 } } : undefined
    const office = call('connectors', {
      command: {
        action: 'save',
        organization: false,
        credentials: { key: '', secret: '' },
        config: connection.parse({ name: 'Work', service: 'office', target: 'inbox', clientId: 'demo' })
      }
    })
    await comeBack()
    await office
    special = (url) =>
      url.endsWith('/token') ? { status: 400, body: { error: 'invalid_client' } } : undefined
    await page.evaluate(() => localStorage.setItem('lang', 'ja'))
    await page.reload()
    await page.locator('button[data-mode=inbox]').click()
    await id('inboxMenu').click()
    await page.locator('.menu [data-id=connectors]').click()
    await page.locator('[data-account] [aria-haspopup=menu]').click()
    await page.locator('.menu [data-id=readNow]').click()
    await page.getByText('Work を読めませんでした').waitFor()
    assert.equal(await page.locator('[data-problem]').count(), 0)
    assert.equal(await page.getByText('Google がこの登録').count(), 0)
    await shot('14-other-service')
    const files = ['studio.db', 'studio.db-wal']
      .map((x) => path.join(home, x))
      .filter((x) => fs.existsSync(x))
    for (const name of files) assert.ok(!fs.readFileSync(name).includes(made.secret), name)
    console.log('Google: register once, wait, cancel, failures, second service and repair OK')
  } catch (error) {
    if (process.env.SCENE_DIR)
      await picture(await app.firstWindow(), path.join(process.env.SCENE_DIR, 'failed.png')).catch(() => {})
    throw error
  } finally {
    await app.close()
    server.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
