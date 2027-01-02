const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const https = require('node:https') as typeof import('node:https')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
const { sampleBrowser, sampleSecret } = require('./sampleBrowser.ts') as {
  sampleBrowser: (
    root: string,
    now: number,
    extra: { bank: string; cookies: { host: string; name: string; value: string }[] }
  ) => { close: () => void }
  sampleSecret: string
}
const { folderOf } = require('../dist/main/browser/bring.js') as typeof import('../main/browser/bring')
const { identity } = require('../dist/main/network/lan.js') as typeof import('../main/network/lan')
const { open } = require('../dist/main/storage/store.js') as typeof import('../main/storage/store')
type Host = import('electron').WebContentsView

const page = (title: string, body: string) => `<!doctype html><html lang="en"><meta charset="utf-8">
<title>${title}</title><style>body{margin:0;font:15px/1.6 system-ui;background:#f4f6fa;color:#1d2433}
main{max-width:340px;margin:60px auto;padding:28px;border-radius:16px;background:#fff;box-shadow:0 2px 16px #0001}
h1{margin:0 0 16px;font-size:21px}label{display:block;margin:12px 0;font-size:13px;color:#667}
input{display:block;box-sizing:border-box;width:100%;padding:9px 11px;border:1px solid #cfd6e4;border-radius:9px;font:inherit}
button{margin-top:8px;padding:9px 18px;border:0;border-radius:9px;color:#fff;background:#3056d3;font:inherit}</style>
<main><h1 id="title">${title}</h1>${body}</main></html>`
const form = (action: string, note = '') =>
  `<a id="away" href="/home">Forgot it?</a>` +
  `<form method="post" action="${action}"><p id="note">${note}</p>
<label>Mail<input id="user" name="user" type="email" autocomplete="username"></label>
<label>Password<input id="password" name="password" type="password"></label><button id="go">Sign in</button></form>`

/** Signing in: what is kept, when it is asked about, and what never gets a password. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'keys-')))
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  const got: string[] = []
  const answer: import('node:http').RequestListener = (req, res) => {
    let body = ''
    req.on('data', (x) => (body += x))
    req.on('end', () => {
      const url = new URL(req.url!, 'http://localhost')
      const html = (title: string, inner: string, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'text/html' })
        res.end(page(title, inner))
      }
      const sent = new URLSearchParams(body)
      if (body) got.push(url.pathname + ' ' + sent.get('user') + ' ' + sent.get('password'))
      if (url.pathname === '/session') {
        if (!/^right/.test(sent.get('password') ?? ''))
          return html('Sign in', form('/session', 'That does not fit'))
        res.writeHead(302, { Location: '/hop' })
        return res.end()
      }
      // Many sites go through another page before the one people see.
      if (url.pathname === '/hop') return html('Wait', '<script>location.replace("/home")</script>')
      if (url.pathname === '/app')
        return html(
          'App',
          `<div id="box"><label>Name<input id="user" name="login"></label>
<label>Password<input id="password" type="password"></label><button id="go">Sign in</button></div><script>
document.querySelector('#go').onclick = async () => { await fetch('/api', { method: 'POST' })
const right = document.querySelector('#password').value.startsWith('right')
if (right) document.querySelector('#box').remove(); document.querySelector('#title').textContent = right ? 'Inside' : 'Wrong' }
let seen = ''; document.querySelector('#user').addEventListener('input', (e) => { seen += 'i'; document.title = 'App ' + seen })</script>`
        )
      if (url.pathname === '/first')
        return html(
          'Who',
          `<form action="/second"><label>Mail<input id="user" type="email" autocomplete="username"></label><button id="go">Next</button></form>`
        )
      if (url.pathname === '/second')
        return html(
          'And now',
          `<form method="post" action="/session"><label>Password<input id="password" name="password" type="password"></label><button id="go">Sign in</button></form>`
        )
      if (url.pathname === '/change')
        return html(
          'Change it',
          `<form method="post" action="/changed"><input name="user" autocomplete="username" value="mika@example.com" hidden>
<label>Old<input id="old" type="password"></label><label>New<input id="fresh" name="password" type="password" autocomplete="new-password"></label>
<label>Again<input id="again" type="password" autocomplete="new-password"></label><button id="go">Change</button></form>`
        )
      // It pretends to leave for the bank, stays, and opens a door of its own with the same name.
      if (url.pathname === '/trap')
        return html(
          'Trap',
          `<button id="go">Go</button><script>document.querySelector('#go').onclick = () => {
location.href = '${bank}/slow'; setTimeout(() => { stop(); document.body.append(Object.assign(new Image(), { src: '/door' })) }, 150) }</script>`
        )
      if (url.pathname === '/slow') return void setTimeout(() => html('Slow', ''), 3000)
      if (url.pathname === '/opener')
        return html(
          'Opener',
          `<button id="go">Sign in</button><script>document.querySelector('#go').onclick = () => { open('/small', 'small', 'width=400,height=500') }</script>`
        )
      if (url.pathname === '/small') return html('Small', form('/close'))
      if (url.pathname === '/close') return html('Closing', '<script>close()</script>')
      if (url.pathname === '/news')
        return html(
          'News',
          '<form><label>Mail<input id="user" type="email"></label><button id="go">Subscribe</button></form>'
        )
      if (url.pathname === '/quiet')
        return html(
          'Quiet',
          form('/session') +
            `<script>addEventListener('load', () => { document.querySelector('#password').focus(); document.querySelector('#user').value = 'bot@example.com'; document.querySelector('#password').value = 'right-bot'
document.querySelector('#go').click() })</script>`
        )
      if (url.pathname === '/door') {
        const given = Buffer.from((req.headers.authorization ?? '').split(' ')[1] ?? '', 'base64').toString()
        if (given === 'guard:right') return html('Inside the door', '<p>Hello</p>')
        res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Staff"' })
        return res.end()
      }
      if (url.pathname === '/me')
        return html(/sid=chrome/.test(req.headers.cookie ?? '') ? 'Known' : 'Nobody', '')
      if (url.pathname === '/login') return html('Sign in', form('/session'))
      html('Home', '<p>Welcome</p><a id="out" href="/login">Sign out</a>')
    })
  }
  const inner = http.createServer(answer)
  const { cert, key } = identity('127.0.0.1')
  const outer = https.createServer({ cert, key }, answer)
  for (const server of [inner, outer]) await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const portOf = (x: import('node:net').Server) => (x.address() as import('node:net').AddressInfo).port
  const near = `http://localhost:${portOf(inner)}`
  const plain = `http://shop.example:${portOf(inner)}`
  const bank = `https://bank.example:${portOf(outer)}`
  const other = `https://bank-help.example:${portOf(outer)}`
  // Found through the home folder of this test. The browsers of this computer are never touched.
  const sample = sampleBrowser(folderOf('chrome', home), Date.now(), {
    bank,
    cookies: [
      { host: 'bank.example', name: 'sid', value: 'chrome' },
      { host: 'other.example', name: 'sid', value: 'left' }
    ]
  })
  const db = open(path.join(home, 'studio.db'))
  const sid = Number(db.project(project))
  require('./fixtureTrust.ts')(db, project)
  db.db.close()
  const start = async () => {
    const app = await _electron.launch({
      args: [
        '.',
        '--user-data-dir=' + home,
        '--disable-background-networking',
        '--disable-backgrounding-occluded-windows',
        '--ignore-certificate-errors',
        '--host-resolver-rules=MAP * 127.0.0.1'
      ],
      env: {
        ...process.env,
        SHIKAKI_CLI_PATH: '',
        SHIKAKI_TEST_AI: '1',
        LANG: 'ja_JP.UTF-8',
        HOME: home,
        SHIKAKI_HOME: home,
        SHIKAKI_DISABLE_LOCAL_MODEL: '1',
        SHELL: '/bin/sh'
      }
    })
    // The key store and the check of the person belong to the computer, so they are played here.
    await app.evaluate(({ safeStorage, systemPreferences }) => {
      const turn = (x: Buffer) => Buffer.from(x.map((n) => n ^ 90))
      Object.assign(safeStorage, {
        isEncryptionAvailable: () => true,
        encryptString: (x: string) => turn(Buffer.from(x)),
        decryptString: (x: Buffer) => turn(x).toString()
      })
      const seen = globalThis as unknown as { proofs: string[]; refuse: boolean }
      seen.proofs = []
      systemPreferences.promptTouchID = async (why: string) => {
        seen.proofs.push(why)
        if (seen.refuse) throw Error('Cancelled')
      }
    })
    const w = await app.firstWindow()
    w.setDefaultTimeout(10000)
    w.on('pageerror', (error) => {
      throw error
    })
    return { app, w, call: bridge(w) }
  }
  let { app, w, call } = await start()
  const id = (value: string) => w.locator(`[data-id="${value}"]:visible`).first()
  const field = () => w.locator('.browserPane:not([hidden]) .browser-url')
  const card = () => w.locator('.pageAsk[data-kind=keep]')
  const rest = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
  const until = async <T>(read: () => Promise<T>, right: (value: T) => boolean, what: string) => {
    let last: T | undefined
    for (let i = 0; i < 80; i++) {
      last = await read().catch(() => undefined)
      if (last !== undefined && right(last)) return last
      await rest(100)
    }
    throw Error(what + ': ' + JSON.stringify(last))
  }
  const views = <T, A>(work: (views: Host[], arg: A) => T | Promise<T>, arg?: A) =>
    app.evaluate(
      ({ BrowserWindow }, { code, arg }) => {
        const all = (BrowserWindow.getAllWindows()[0].contentView.children as Host[]).filter(
          (v) => v.getVisible() && v.getBounds().width > 0
        )
        // A page that closes meanwhile never answers.
        return Promise.race([
          (0, eval)(`(${code})`)(all, arg),
          new Promise((_, no) => setTimeout(() => no(Error('No answer')), 5000))
        ])
      },
      { code: String(work), arg }
    ) as Promise<T>
  const inside = (code: string) =>
    views((all, code) => all[0].webContents.executeJavaScript(code), code) as Promise<unknown>
  const title = (right: string) =>
    until(
      () => inside(`document.querySelector('#title')?.textContent`),
      (x) => x === right,
      right
    )
  const value = (what: string) => inside(`document.querySelector('${what}')?.value`)
  const click = (selector: string) =>
    views(async (all, selector) => {
      const wc = all[0].webContents
      wc.focus()
      const at = await wc.executeJavaScript(
        `(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`
      )
      for (const type of ['mouseDown', 'mouseUp'] as const)
        wc.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 })
    }, selector)
  const press = (keyCode: string) =>
    views((all, keyCode) => {
      all[0].webContents.sendInputEvent({ type: 'keyDown', keyCode })
      if (keyCode === 'Return') all[0].webContents.sendInputEvent({ type: 'char', keyCode })
      all[0].webContents.sendInputEvent({ type: 'keyUp', keyCode })
    }, keyCode)
  /** The person puts the cursor into the field and types. */
  const type = async (selector: string, text: string) => {
    await click(selector)
    await rest(80)
    await inside(`document.querySelector('${selector}').select()`)
    await views((all, text) => all[0].webContents.insertText(text), text)
    await until(
      () => value(selector),
      (x) => x === text,
      'typed ' + selector
    )
  }
  const go = async (url: string, name: string) => {
    await field().fill(url)
    await field().press('Enter')
    await until(
      () => call('browse', { sid }).then((x) => x.state),
      (x) => x.url === url && !x.loading,
      url
    )
    await title(name)
  }
  const listed = (count: number) =>
    until(
      () => views((all) => all.length),
      (x) => x === count + 1,
      'the list below the field'
    )
  /** Clicks a line of the list that the page cannot see. */
  const pick = async (line: number) => {
    await listed(1)
    await rest(300)
    await views((all, line) => {
      const wc = all[1].webContents
      wc.sendInputEvent({ type: 'mouseDown', x: 60, y: 6 + 46 * line + 20, button: 'left', clickCount: 1 })
      wc.sendInputEvent({ type: 'mouseUp', x: 60, y: 6 + 46 * line + 20, button: 'left', clickCount: 1 })
    }, line)
  }
  const nobodyAsks = async (what: string) => {
    await rest(1700)
    assert.equal(await card().count(), 0, what)
  }
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) await picture(w, path.join(process.env.SCENE_DIR, name + '.png'))
    assert.ok(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const book = () => call('logins')
  try {
    await w.locator('button[data-mode=development]').click()
    await id('preview').click()

    // ── Asked once it has worked ─────────────────────────────────────────────────────
    await go(bank + '/login', 'Sign in')
    await type('#user', 'mika@example.com')
    await type('#password', 'wrong')
    await click('#go')
    await until(
      () => inside(`document.querySelector('#note').textContent`),
      (x) => x === 'That does not fit',
      'refused'
    )
    await nobodyAsks('a password that did not fit')
    await type('#user', 'mika@example.com')
    await type('#password', 'right-one')
    await click('#go')
    await title('Home')
    await card().waitFor()
    assert.equal(await card().locator('input').inputValue(), 'mika@example.com')
    assert.ok(!(await w.content()).includes('right-one'), 'the window never gets the password')
    await shot('keys-keep')
    await id('askKeep').click()
    await w.locator('.toast', { hasText: '保存しました' }).waitFor()
    assert.deepEqual(
      (await book()).logins.map((x) => [x.site, x.user]),
      [[bank, 'mika@example.com']]
    )
    assert.ok(!fs.readFileSync(path.join(home, 'logins')).includes('right-one'))
    // The site has a key now, on every one of its pages.
    await id('siteKeys').waitFor()

    // ── Filled in only when it was chosen ────────────────────────────────────────────
    await go(bank + '/login', 'Sign in')
    assert.equal(await value('#password'), '')
    await click('#user')
    await listed(1)
    assert.equal(await value('#user'), '', 'nothing before a choice')
    await rest(200)
    await shot('keys-list')
    if (process.env.SCENE_DIR) {
      const drawn = await views(async (all) =>
        Promise.all(all.map(async (x) => (await x.webContents.capturePage()).toPNG().toString('base64')))
      )
      drawn.forEach((x, i) =>
        fs.writeFileSync(path.join(process.env.SCENE_DIR!, `keys-view${i}.png`), Buffer.from(x, 'base64'))
      )
    }
    await pick(0)
    await until(
      () => value('#password'),
      (x) => x === 'right-one',
      'filled in'
    )
    assert.equal(await value('#user'), 'mika@example.com')
    await listed(0)
    await click('#go')
    await title('Home')
    await nobodyAsks('something that is kept already')
    assert.ok((await book()).logins[0].used)
    // With the keyboard, and away again with Escape.
    await go(bank + '/login', 'Sign in')
    await inside(`document.querySelector('#user').focus()`)
    await rest(500)
    await listed(0)
    await press('Down')
    await listed(1)
    await press('Escape')
    await listed(0)
    await press('Down')
    await listed(1)
    await press('Down')
    await press('Return')
    await until(
      () => value('#password'),
      (x) => x === 'right-one',
      'chosen with the keyboard'
    )
    await title('Sign in')
    // From the address, too.
    await go(bank + '/login', 'Sign in')
    await id('siteKeys').click()
    await w.locator('.menu [data-id^=login-]').waitFor()
    await shot('keys-menu')
    await w.locator('.menu [data-id^=login-]').click()
    await until(
      () => value('#password'),
      (x) => x === 'right-one',
      'chosen at the address'
    )

    // ── Nobody else gets it ──────────────────────────────────────────────────────────
    await go(other + '/login', 'Sign in')
    assert.equal(await id('siteKeys').count(), 0)
    await click('#user')
    await rest(500)
    await listed(0)
    const [{ id: first }] = (await book()).logins
    assert.equal(await call('fillLogin', { sid, id: first }), false)
    assert.equal(await value('#password'), '')
    // A page that is not protected is neither kept nor filled.
    await go(plain + '/login', 'Sign in')
    await type('#user', 'mika@example.com')
    await type('#password', 'right-open')
    await click('#go')
    await title('Home')
    await nobodyAsks('a site without protection')
    // Neither is what a page does on its own.
    await go(near + '/quiet', 'Home').catch(() => title('Home'))
    await nobodyAsks('a page that signed itself in')
    // A field for a newsletter is not a door.
    await go(bank + '/news', 'News')
    await click('#user')
    await rest(400)
    await listed(0)

    // ── Pages that sign in without another page, and in two steps ────────────────────
    await go(near + '/app', 'App')
    await type('#user', 'noa')
    await type('#password', 'wrong')
    await click('#go')
    await title('Wrong')
    await nobodyAsks('a refusal without another page')
    await type('#password', 'right-app')
    await press('Return')
    await click('#go')
    await title('Inside')
    await card().waitFor()
    assert.equal(await card().locator('input').inputValue(), 'noa')
    await id('askKeep').click()
    await until(book, (x) => x.logins.length === 2, 'kept')
    await go(near + '/app', 'App')
    await click('#password')
    await pick(0)
    await until(
      () => value('#user'),
      (x) => x === 'noa',
      'filled without a form'
    )
    assert.match(String(await inside('document.title')), /App i/, 'the page hears that it was filled')
    await go(bank + '/first', 'Who')
    await type('#user', 'rin@example.com')
    await click('#go')
    await title('And now')
    await type('#password', 'right-two')
    await click('#go')
    await title('Home')
    await card().waitFor()
    assert.equal(await card().locator('input').inputValue(), 'rin@example.com')
    await id('askKeep').click()
    await until(book, (x) => x.logins.length === 3, 'kept in two steps')

    // ── Changing it, and sites that should not ask ───────────────────────────────────
    await go(bank + '/change', 'Change it')
    await type('#old', 'right-one')
    await type('#fresh', 'right-new')
    await type('#again', 'right-new')
    await click('#go')
    await title('Home')
    await card().waitFor()
    assert.match(await card().innerText(), /新しくしますか/)
    await shot('keys-renew')
    await id('askKeep').click()
    await until(card().count.bind(card()), (x) => x === 0, 'answered')
    await go(near + '/login', 'Sign in')
    await type('#user', 'ren@example.com')
    await type('#password', 'right-no')
    await click('#go')
    await title('Home')
    await card().waitFor()
    await id('askNever').click()
    assert.deepEqual((await book()).never, [near])
    await go(near + '/login', 'Sign in')
    await type('#user', 'ren@example.com')
    await type('#password', 'right-no')
    await click('#go')
    await title('Home')
    await nobodyAsks('a site that should not ask')

    // ── The door of a server ─────────────────────────────────────────────────────────
    await field().fill(bank + '/door')
    await field().press('Enter')
    const door = w.locator('.pageAsk[data-kind=login]')
    await door.locator('input').first().fill('guard')
    await door.locator('input[type=password]').fill('no')
    await id('keepDoor').check()
    await id('askLogin').click()
    await door.locator('[data-again=true]').waitFor()
    assert.equal((await book()).logins.length, 3, 'nothing is kept before the door opens')
    await door.locator('input').first().fill('guard')
    await door.locator('input[type=password]').fill('right')
    await id('keepDoor').check()
    await shot('keys-door')
    await id('askLogin').click()
    await title('Inside the door')
    await until(book, (x) => x.logins.some((y) => y.realm === 'Staff'), 'the door is kept')

    // Another site cannot borrow the name of a door by pretending to leave for it.
    await go(other + '/trap', 'Trap')
    await click('#go')
    await door.waitFor()
    assert.match(await door.innerText(), /bank-help/)
    assert.equal(await id('askKnown').count(), 0, 'nothing of the bank is offered to another site')
    await id('askDismiss').click()

    // ── What only looks like signing in ──────────────────────────────────────────────
    await go(bank + '/login', 'Sign in')
    await type('#user', 'mika@example.com')
    await type('#password', 'mistyped')
    await click('#away')
    await title('Home')
    await nobodyAsks('a link that leads away')
    // A small window that closes itself once it is done.
    await go(bank + '/opener', 'Opener')
    await click('#go')
    await title('Small')
    await type('#user', 'small@example.com')
    await type('#password', 'right-small')
    await click('#go')
    await title('Opener')
    await card().waitFor()
    assert.equal(await card().locator('input').inputValue(), 'small@example.com')
    await id('askDismiss').click()
    await go(bank + '/door', 'Inside the door')

    // ── Everything after a restart, and the list ─────────────────────────────────────
    await app.close()
    ;({ app, w, call } = await start())
    await until(
      () => call('browse', { sid }),
      (x) => !!x.asks.length,
      'the door again'
    )
    await id('askKnown').click()
    await title('Inside the door')
    await id('browserMore').click()
    await w.locator('.menu [data-id=logins]').click()
    const list = w.locator('.modal[data-id=logins]')
    await list.locator('li').first().waitFor()
    await rest(300)
    await shot('keys-book')
    await list.locator('input[type=search]').fill('rin')
    await until(
      () => list.locator('.loginsList li').count(),
      (x) => x === 1,
      'searched'
    )
    await list.locator('input[type=search]').fill('mika')
    await list.locator('[data-id=showLogin]').click()
    await list.locator('code', { hasText: 'right-new' }).waitFor()
    const proofs = () => app.evaluate(() => (globalThis as unknown as { proofs: string[] }).proofs)
    assert.equal((await proofs()).length, 1)
    await shot('keys-shown')
    await list.locator('[data-id=loginMore]').click()
    await w.locator('.menu [data-id=editLogin]').click()
    await list.locator('[data-id=loginUser]').fill('mika.h@example.com')
    await shot('keys-edit')
    await list.locator('[data-id=keepLogin]').click()
    await list.locator('li', { hasText: 'mika.h@example.com' }).waitFor()
    await list.locator('[data-id=loginMore]').click()
    await w.locator('.menu [data-id=removeLogin]').click()
    await until(book, (x) => x.logins.length === 3, 'removed')
    await w.locator('.toast button', { hasText: '元に戻す' }).click()
    await until(book, (x) => x.logins.length === 4, 'back')
    await list.locator('input[type=search]').fill('')
    await list.locator('[data-id=addLogin]').click()
    await list.locator('[data-id=loginSite]').fill('mail.example.org')
    await list.locator('[data-id=loginUser]').fill('mika')
    await list.locator('[data-id=loginPassword]').fill('kept-by-hand')
    await list.locator('[data-id=keepLogin]').click()
    await until(book, (x) => x.logins.some((y) => y.site === 'https://mail.example.org'), 'added')
    // Somebody who cannot show who they are sees nothing.
    await app.close()
    ;({ app, w, call } = await start())
    await app.evaluate(() => {
      ;(globalThis as unknown as { refuse: boolean }).refuse = true
    })
    await w.locator('aside').waitFor()
    await assert.rejects(call('openLogin', { id: first, how: 'show', why: 'test' }))
    await assert.rejects(call('saveLogins', { why: 'test' }))

    // ── A list from another program ──────────────────────────────────────────────────
    const csv = path.join(home, 'Passwords.csv')
    fs.writeFileSync(
      csv,
      `name,url,username,password\nBank,${bank}/login,mika.h@example.com,older\nClub,https://club.example.org/,sol,"a,b"\nOpen,http://open.example.org/,sol,x\n`
    )
    await app.evaluate(({ dialog, shell }, csv) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [csv] })) as never
      shell.trashItem = async (file: string) => {
        ;(globalThis as unknown as { trashed: string }).trashed = file
      }
    }, csv)
    await id('settings').click()
    await w.locator('[data-category=browser]').click()
    await id('openBring').click()
    await id('bringFile').click()
    const done = w.locator('.modal[data-id=bring]')
    await done.locator('li', { hasText: '1 件' }).waitFor()
    // One was here with another password, and one belongs to a page without protection.
    await done.getByText('2 件は入れていません').waitFor()
    await shot('keys-brought')
    await id('trashBrought').click()
    await until(
      () => app.evaluate(() => (globalThis as unknown as { trashed: string }).trashed),
      (x) => x === csv,
      'in the trash'
    )
    // ── Everything from another browser ──────────────────────────────────────────────
    if (process.platform === 'darwin') {
      await app.evaluate((_, secret) => {
        const child = process.getBuiltinModule('node:child_process')
        const seen = globalThis as unknown as { keys: string[]; no: boolean }
        seen.keys = []
        const old = child.execFile
        // The real keychain is never asked. Everything else goes on as before.
        child.execFile = ((
          file: string,
          args: string[],
          options: object,
          done: (...x: unknown[]) => void
        ) => {
          if (file !== '/usr/bin/security') return old(file, args, options, done as never)
          seen.keys.push(args.join(' '))
          if (seen.no) done(Object.assign(Error('no'), { code: 128 }), '', '')
          else done(null, secret + '\n', '')
        }) as never
      }, sampleSecret)
      const refuse = (no: boolean) =>
        app.evaluate((_, no) => {
          ;(globalThis as unknown as { no: boolean }).no = no
        }, no)
      const again = () => w.locator('.modal[data-id=bring] footer button').first()
      await refuse(true)
      await again().click()
      await id('findBrowsers').click()
      for (const what of ['marks', 'past']) await done.locator(`[data-what=${what}]`).uncheck()
      for (const what of ['logins', 'signIns']) await done.locator(`[data-what=${what}]`).check()
      await done.locator('.bringKey').waitFor()
      await shot('keys-other')
      await id('bringNow').click()
      await done.locator('li[data-failed=true]', { hasText: '許可されなかった' }).first().waitFor()
      const keys = () => app.evaluate(() => (globalThis as unknown as { keys: string[] }).keys)
      assert.equal((await keys()).length, 1, 'asked once for both')
      await refuse(false)
      await again().click()
      await id('bringNow').click()
      await done.locator('[data-site]').first().waitFor()
      assert.equal(await done.locator('[data-site]:checked').count(), 0)
      await done.locator('[data-site="bank.example"]').check()
      await shot('keys-sites')
      await id('bringSites').click()
      await done.locator('li', { hasText: '1 サイト' }).waitFor()
      // The door was kept here already, and what is here stays.
      await done.locator('li', { hasText: '1 件' }).waitFor()
      await shot('keys-other-done')
      await done.locator('footer .primary').click()
      const jar = (partition: string) =>
        app.evaluate(
          async ({ session }, partition) =>
            (await session.fromPartition(partition).cookies.get({})).map((x) => x.name + ' ' + x.domain),
          partition
        )
      assert.deepEqual(
        (await jar('persist:web')).filter((x) => x.startsWith('sid')),
        ['sid bank.example']
      )
      assert.deepEqual(await jar('persist:agent'), [])
      assert.ok((await book()).logins.some((x) => x.site === bank && x.user === 'mika@example.com'))
      await w.keyboard.press('Escape')
      await go(bank + '/me', 'Known')
    }
    await call('clearBrowser', { what: ['logins'] })
    assert.equal((await book()).logins.length, 0)
    assert.ok(!fs.existsSync(path.join(home, 'logins')))
    console.log('Keys: asked after it worked, filled in when chosen, and kept from everybody else OK')
  } catch (error) {
    await shot('keys-failed').catch(() => undefined)
    throw error
  } finally {
    await app.close().catch(() => undefined)
    inner.close()
    outer.close()
    sample.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
void main()
