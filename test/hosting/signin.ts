// A local TLS terminator drives the installed desktop IPC and native loopback receiver.
// Only the system browser is replaced. Its redirects are handled by the issuer fixture.
const tlsFs = require('node:fs') as typeof import('node:fs')
const assertLogin = require('node:assert/strict')
type ReceiptRoute = { start: string; returnKey: string; port: number }

async function desktopLogin(
  dir: string,
  base: string,
  bootstrap: string,
  secret: string,
  authorize: (route: ReceiptRoute, callback: string) => Promise<string>,
  apply: (invite: string, callback: string) => Promise<void>
) {
  const { _electron } = require('playwright') as typeof import('playwright')
  const home = dir + '/desktop'
  tlsFs.mkdirSync(home)
  const key = dir + '/tls.key',
    cert = dir + '/tls.pem'
  require('node:child_process').execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-nodes',
      '-newkey',
      'rsa:2048',
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      key,
      '-out',
      cert
    ],
    { stdio: 'ignore' }
  )
  let listener: ReceiptRoute
  const server = (require('node:https') as typeof import('node:https')).createServer(
    {
      key: tlsFs.readFileSync(key),
      cert: tlsFs.readFileSync(cert)
    },
    async (req, res) => {
      if (req.url !== '/rpc' || req.method !== 'POST') {
        res.writeHead(404).end()
        return
      }
      let body = ''
      for await (const chunk of req) body += chunk
      const { action, p } = JSON.parse(body)
      const r = await fetch(base + '/rpc', {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json' }
      })
      const text = await r.text()
      if (!r.ok) console.error('Desktop request failed', action, r.status)
      if (r.ok && ['loginTest', 'startLogin'].includes(action))
        listener = { port: p.port, ...JSON.parse(text) }
      res.writeHead(r.status, { 'content-type': 'application/json' }).end(text)
    }
  )
  server.on('tlsClientError', (error) => console.error('TLS handshake', error.message))
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const url = 'https://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port
  const project = home + '/sample'
  tlsFs.mkdirSync(project)
  let app: import('playwright').ElectronApplication | undefined
  try {
    app = await _electron.launch({
      args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
      env: {
        ...process.env,
        HOME: home,
        SHIKAKI_HOME: home,
        SHIKAKI_TEST_AI: '1',
        SHIKAKI_CLI_PATH: home,
        NODE_EXTRA_CA_CERTS: cert
      }
    })
    const reachable = await app.evaluate(async (_, url) => {
      try {
        return (
          await fetch(url + '/rpc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'check', p: {} })
          })
        ).status
      } catch (error) {
        return String((error as Error).cause)
      }
    }, url)
    assertLogin.equal(reachable, 200)
    await require('../fixtures.ts').memoryVault(app)
    await app.evaluate(({ shell, dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      Object.defineProperty(shell, 'openExternal', {
        value: async (value: string) => {
          Object.assign(globalThis, { opened: value })
        }
      })
    }, project)
    const page = await app.firstWindow()
    page.setDefaultTimeout(12000)
    const item = (id: string) => page.locator('[data-id=' + id + ']')
    const field = (name: string) => page.locator('[name=' + name + ']')
    const approve = async () => {
      let opened = ''
      for (let i = 0; i < 80 && !opened; i++) {
        opened = await app!.evaluate(() => Reflect.get(globalThis, 'opened'))
        if (!opened) await new Promise((resolve) => setTimeout(resolve, 100))
      }
      assertLogin.ok(opened, 'Browser did not open')
      assertLogin.equal(opened, url + '/signin?state=' + listener.start)
      await app!.evaluate(() => Reflect.deleteProperty(globalThis, 'opened'))
      const ticket = await authorize(listener, url + '/signed-in')
      const received = await fetch('http://127.0.0.1:' + listener.port + '/grant/' + listener.returnKey, {
        method: 'POST',
        body: new URLSearchParams({ ticket })
      })
      assertLogin.equal(received.status, 200)
    }
    await item('join').click()
    await item('adminGuide').click()
    await field('bootstrap').waitFor()
    await field('url').fill(url)
    await field('bootstrap').fill(bootstrap)
    await field('name').fill('Orbit')
    await field('person').fill('Owner')
    assertLogin.equal(await field('url').inputValue(), url)
    await page.locator('[value=register]').click()
    await item('guideOpen')
      .click()
      .catch(async (error) => {
        console.error('Registration failed', await page.locator('[role=alert]').allTextContents())
        throw error
      })
    await item('trustFolder').click()
    await item('teamStep').click()
    await item('setupLogin').click()
    await item('loginSettings')
      .getByText(url + '/signed-in', { exact: true })
      .waitFor()
    const invitation = await page.evaluate(() =>
      window.shikaki.call('invite', { team: '', person: 'Fern', access: 'member' })
    )
    const redeem = async (invite: string) =>
      fetch(base + '/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'register', p: { device: crypto.randomUUID(), invite } })
      })
    const initial = await redeem(invitation)
    assertLogin.equal(initial.status, 200)
    const account = (await initial.json()).self
    await item('refreshLogin').click()
    const memberRow = page.locator('.memberDevices').filter({ hasText: 'Fern' })
    await memberRow.waitFor()
    await memberRow.locator('button[aria-haspopup=menu]').click()
    await page.locator('.menu [data-id=suspend]').click()
    await item('acceptDecision').click()
    await memberRow.locator('button[aria-haspopup=menu]').click()
    await page.locator('.menu [data-id=restore]').click()
    await item('acceptDecision').click()
    const code = await item('restorationCode').innerText()
    const restored = await redeem(code)
    assertLogin.equal((await restored.json()).self, account)
    assertLogin.equal((await redeem(code)).status, 403)
    await item('refreshLogin').click()
    // Ownership can only move to somebody whose device is connected again.
    await memberRow.locator('.settingText:enabled').waitFor()
    await memberRow.locator('button[aria-haspopup=menu]').click()
    await page.locator('.menu [data-id=transfer]').click()
    await item('cancelDecision').click()
    await field('domain').fill('example.org')
    await field('clientId').fill('demo')
    await field('secret').fill(secret)
    await item('testLogin').click()
    await approve()
    await page.locator('[data-id=enableLogin]:enabled').waitFor()
    assertLogin.equal(await field('secret').inputValue(), '')
    await item('enableLogin').click()
    await item('signIn').waitFor()
    const before = await page.evaluate(() => window.shikaki.call('state'))
    assertLogin.equal(before.org?.login?.required, true)
    assertLogin.ok(!JSON.stringify(before).includes(secret))
    const invitationForReview = await page.evaluate(() =>
      window.shikaki.call('invite', { team: '', person: 'Sage', access: 'member' })
    )
    await apply(invitationForReview, url + '/signed-in')
    await item('refreshLogin').click()
    const row = page.locator('.orgBody .setting').filter({ hasText: 'Sage' })
    await row.locator('small bdi').getByText('Sage', { exact: true }).waitFor()
    assertLogin.match(await row.innerText(), /member@example\.org/)
    await item('orgMenu').click()
    await page.locator('.menu [data-id=disconnect]').click()
    await item('acceptDecision').click()
    await item('withoutLink').click()
    await field('url').fill(url)
    await field('invite').fill(before.org!.org)
    await item('signIn').click()
    await page.locator('[data-id=signIn]').filter({ hasText: 'Google' }).click()
    await approve()
    await item('orgMenu').waitFor()
    const after = await page.evaluate(() => window.shikaki.call('state'))
    assertLogin.equal(before.org!.self, after.org!.self)
    console.log('Desktop HTTPS enrollment, activation, sign-out and sign-in OK')
  } finally {
    await app?.close()
    server.closeAllConnections()
    server.close()
  }
}
module.exports = { desktopLogin }
