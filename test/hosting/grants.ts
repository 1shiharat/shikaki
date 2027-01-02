// Both HTTP front ends, one private Unix-socket database and an in-process provider double.
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { spawn, execFileSync } = require('node:child_process') as typeof import('node:child_process')
const { createServer } = require('node:http') as typeof import('node:http')
const assert = require('node:assert/strict')
const { gateway } = require('../../dist/server/index') as typeof import('../../server/index')
async function contract(kind: string) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'grant-'))
  const fixture = process.env.TEST_PDO_DIR!
  execFileSync('php', ['test/hosting/fixture.php', 'pg'])
  const config = {
    ...JSON.parse(fs.readFileSync(path.join(fixture, 'pg.json'), 'utf8')),
    bootstrap: crypto.randomUUID(),
    vaultKey: require('crypto').randomBytes(32).toString('base64'),
    limits: { anonymous: 50, logins: 10 },
    apps: {}
  }
  const home = dir + '/hosting'
  fs.cpSync('hosting', home, { recursive: true, filter: (name) => !name.endsWith('connection.json') })
  const file = home + '/private/connection.json'
  const save = () => fs.writeFileSync(file, JSON.stringify(config), { mode: 0o600 })
  save()
  const code = home + '/private/Grants.php'
  const original = fs.readFileSync(code, 'utf8')
  const mocked = original.replace(
    /function tokenGrant\([\s\S]*?\n\}/,
    "function tokenGrant(string $service,array $app,array $params): array {ensure($params['code']==='example');return ['access'=>'sample'];}"
  )
  assert.notEqual(mocked, original)
  fs.writeFileSync(code, mocked)
  const identity = home + '/private/Identity.php'
  const fakeIdentity = fs
    .readFileSync(identity, 'utf8')
    .replace(
      /    \$curl=curl_init[\s\S]*?    return \$storage->transaction/,
      "    $email='member@example.invalid';\n    return $storage->transaction"
    )
  assert.ok(!fakeIdentity.includes('curl_init'))
  fs.writeFileSync(identity, fakeIdentity)
  fs.mkdirSync(dir + '/dist/server/portable', { recursive: true })
  fs.copyFileSync('dist/server/portable/driver.js', dir + '/dist/server/portable/driver.js')
  const db = require(dir + '/dist/server/portable/driver.js').portable(file)
  process.env.SHIKAKI_BOOTSTRAP = config.bootstrap
  const server = kind === 'node' ? gateway(db, config.bootstrap) : createServer()
  let child: import('node:child_process').ChildProcess | undefined
  try {
    await db.migrate()
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
    const address = '127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port
    const base = 'http://' + address
    if (kind === 'php') {
      await new Promise<void>((ok) => server.close(() => ok()))
      child = spawn('php', ['-S', address, '-t', home + '/public', home + '/public/index.php'], {
        stdio: 'ignore'
      })
      for (let n = 0; n < 40; n++) {
        try {
          await fetch(base)
          break
        } catch {
          await new Promise((r) => setTimeout(r, 40))
        }
      }
    }
    const rpc = async (action: string, device: string, body: object = {}, status = 200) => {
      const r = await fetch(base + '/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, p: { ...body, device } })
      })
      assert.equal(r.status, status, kind + ' ' + action)
      return status === 200 ? ((await r.json()) as Record<string, string | boolean>) : {}
    }
    if (kind === 'php') {
      for (const name of ['lock', 'rates']) {
        const held = spawn('php', [
          '-r',
          '$f=fopen($argv[1],"c+");flock($f,LOCK_EX);echo "ready";usleep(900000);',
          home + '/private/' + name
        ])
        try {
          await new Promise<void>((ready, fail) => {
            held.once('error', fail)
            held.once('exit', () => fail(Error('Missing fixture lock')))
            held.stdout.once('data', () => ready())
          })
          const retry = await fetch(base + '/rpc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'sync', p: { device: crypto.randomUUID(), events: [] } })
          })
          assert.equal(retry.status, 503, name)
          assert.ok(Number(retry.headers.get('Retry-After')) > 0)
        } finally {
          held.kill()
        }
      }
    }
    const cases = require('../syncCases.ts')
    const expectSync = (condition: string, response: Response) => {
      const expected = cases[condition]
      assert.equal(response.status, expected.status, kind + ' ' + condition)
      assert.equal(Number(response.headers.get('Retry-After')) > 0, expected.retry)
    }
    const sync = (device: string, raw?: string) =>
      fetch(base + '/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: raw ?? JSON.stringify({ action: 'sync', p: { device, events: [] } })
      })
    expectSync('malformed', await sync('', '{'))
    expectSync('denied', await sync(crypto.randomUUID()))
    const offline = { ...config, dsn: 'pgsql:host=' + dir + ';port=55591;dbname=shikaki_test' }
    fs.writeFileSync(file, JSON.stringify(offline))
    const failure = await fetch(base + '/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync', p: { device: crypto.randomUUID(), events: [] } })
    })
    expectSync('unavailable', failure)
    save()
    const a = crypto.randomUUID(),
      b = crypto.randomUUID(),
      other = crypto.randomUUID()
    const registration = { bootstrap: config.bootstrap, name: 'Sample', person: 'Owner' }
    const owner = await rpc('register', a, registration)
    const { invite } = await rpc('invite', a, { person: 'Member', access: 'member', team: 'Sample' })
    await rpc('register', b, { invite })
    await rpc('register', other, registration)
    if (kind === 'node') {
      await rpc('sync', a, { events: [] })
      const burst = await Promise.all(Array.from({ length: 12 }, () => sync(a)))
      assert.deepEqual(
        burst.map((r) => r.status),
        Array(12).fill(200)
      )
    }
    const candidate = crypto.randomUUID()
    const enrolled = await rpc('register', candidate, {
      invite: (await rpc('invite', a, { person: 'Guest' })).invite
    })
    const good = {
      id: crypto.randomUUID(),
      ts: new Date().toISOString(),
      provider: 'offline',
      model: 'small',
      duration: 100
    }
    const bad = [
      null,
      {},
      { ...good, id: 'bad', input: 'bad', output: 1 },
      { ...good, id: 'invalid', model: {} },
      { ...good, id: 'date', ts: 'not a date' }
    ]
    const mixed = await rpc('sync', candidate, { events: [...bad, good, { ...good, id: 'another' }] })
    assert.equal(mixed.skipped, bad.length)
    assert.equal(((await rpc('report', a)) as unknown as { rows: { calls: number }[] }).rows[0].calls, 2)
    for (const access of ['viewer', 'auditor']) {
      await rpc('assign', a, { ids: [enrolled.self], access, units: [] })
      await rpc('policy', a, { policy: { instructions: access } })
      const result = await rpc('sync', candidate, { events: [{ ...good, id: 'queued' }] })
      assert.equal(result.skipped, 1)
      assert.equal(result.access, access)
      assert.equal((result.policy as unknown as { instructions: string }).instructions, access)
      assert.ok(!JSON.stringify(result.rights).includes('"use"'))
    }
    await rpc('revoke', a, { id: enrolled.self })
    const stopped = await sync(candidate)
    expectSync('revoked', stopped)
    assert.equal((await stopped.json()).revoked, true)
    config.oidc = {
      inviter: a,
      tenant: owner.org,
      issuer: 'https://example.org',
      authorize: 'https://example.org/login',
      token: 'https://example.org/token',
      callback: 'https://example.org/callback',
      clientId: 'demo'
    }
    const api = 'https://example.org/api'
    config.apps[String(owner.org)] = {
      github: {
        clientId: 'sample',
        base: api,
        authorize: 'https://example.org/authorize',
        callback: 'https://example.org/oauth',
        read: 'read',
        write: 'write'
      }
    }
    save()
    const entry = { account: crypto.randomUUID(), base: api }
    const begin = async (port: number | null, accept?: (key: unknown) => void) => {
      const response = await rpc('grant', a, {
        ...entry,
        service: 'github',
        clientId: 'sample',
        write: false,
        port
      })
      accept?.(response.returnKey)
      const state = new URL(String(response.authorize)).searchParams.get('state')
      return base + '/oauth?state=' + state + '&code=example'
    }
    await rpc('grant', a, { ...entry, service: 'github', clientId: 'sample', write: false, port: null }, 403)
    const { _electron } = require('playwright') as typeof import('playwright')
    const browser = await _electron.launch({
      args: [
        'test/hosting/window.ts',
        '--user-data-dir=' + dir + '/browser',
        '--disable-background-networking'
      ],
      env: { ...process.env, SHIKAKI_CLI_PATH: '', SHIKAKI_TEST_AI: '1', HOME: dir }
    })
    try {
      const tab = await browser.firstWindow()
      tab.setDefaultTimeout(20000)
      const { consentReceiver } =
        require('../../dist/main/integrations/receipt') as typeof import('../../main/integrations/receipt')
      const received = await consentReceiver().wait(false, async (port, accept) => {
        const url = await begin(port, accept)
        await tab.goto(url)
        assert.equal(tab.url(), url)
        await tab.getByRole('button').click()
        await tab.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\/grant\/[a-f0-9]{48}$/)
      })
      assert.ok(!tab.url().includes(received))
      await rpc('redeem', a, { ...entry, ticket: received })
      assert.equal((await rpc('fetchGrant', a, entry)).key, 'sample')
    } finally {
      await browser.close()
    }
    const callback = await begin(49153)
    const result = await fetch(callback, { redirect: 'manual' })
    // The browser completing consent on another PC cannot complete the initiating desktop.
    assert.equal(
      (await rpc('fetchGrant', a, entry)).connected,
      false,
      kind + ' must require physical receipt'
    )
    assert.equal(result.status, 200)
    assert.equal(result.headers.get('location'), null)
    assert.match(result.headers.get('content-security-policy')!, /frame-ancestors 'none'/)
    const page = await result.text()
    for (const text of ['Owner', 'Sample', 'read', '自分で始めた覚えがなければ'])
      assert.ok(page.includes(text))
    assert.doesNotMatch(page, /script|http-equiv|\?ticket=/i)
    assert.match(page, /method="post"[^>]*action="http:\/\/127\.0\.0\.1:49153\/grant\/[a-f0-9]{48}"/)
    const ticket = page.match(/name="ticket" value="([a-f0-9]{64})"/)?.[1]
    assert.ok(ticket)
    assert.equal((await fetch(callback, { redirect: 'manual' })).status, 403)
    for (const device of [other, b]) await rpc('redeem', device, { ...entry, ticket }, 403)
    await rpc('redeem', a, { ...entry, ticket: '0'.repeat(24) }, 403)
    assert.equal((await rpc('fetchGrant', a, entry)).connected, false)
    const replies = await Promise.all(
      [1, 2].map(() =>
        fetch(base + '/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'redeem', p: { device: a, ...entry, ticket } })
        })
      )
    )
    assert.deepEqual(replies.map((r) => r.status).sort(), [200, 403])
    assert.equal((await rpc('fetchGrant', a, entry)).key, 'sample')
    const reveal = async (result: Response, route: string) => {
      assert.equal(result.status, 200)
      const html = await result.text()
      assert.ok(html.includes('Owner') && html.includes('Sample') && html.includes('自分で始めた'))
      assert.ok(!html.includes('この番号を他の人に送らない'))
      if (route === 'callback') assert.match(html, /member@example.invalid/)
      const nonce = html.match(/name="confirm" value="([a-f0-9]{64})"/)?.[1]
      if (!nonce) throw Error('Missing review')
      const send = (cookie: string) =>
        fetch(base + '/' + route, {
          method: 'POST',
          headers: { cookie },
          body: new URLSearchParams({ confirm: nonce })
        })
      const cookie = result.headers.get('set-cookie')!.split(';')[0]
      assert.equal((await send('')).status, 403)
      const code = await send(cookie)
      assert.equal(code.status, 200)
      assert.equal((await send(cookie)).status, 403)
      return code.text()
    }
    config.manualConsent = true
    save()
    const manual = await reveal(await fetch(await begin(null)), 'oauth')
    assert.match(manual, /この番号を他の人に送らない/)
    const number = manual.match(/\d{24}/)?.[0]
    if (!number) throw Error('Missing code')
    const inspect = (expire: boolean) =>
      execFileSync(
        'php',
        [
          '-r',
          'require "test/hosting/fixture.php";$c=fixtureConnection("pg");$db=new PDO($c["dsn"],$c["user"],$c["password"]);$q=$db->prepare("SELECT item,body FROM sk_item WHERE tenant=? AND kind=\\x27authorization\\x27");$q->execute([$argv[1]]);foreach($q as $row){echo $row["body"];if($argv[2]==="1"){$v=json_decode($row["body"],true);$v["expires"]=time()-1;$db->prepare("UPDATE sk_item SET body=? WHERE tenant=? AND kind=\\x27authorization\\x27 AND item=?")->execute([json_encode($v),$argv[1],$row["item"]]);}}',
          String(owner.org),
          expire ? '1' : '0'
        ],
        { encoding: 'utf8' }
      )
    const stored = inspect(true)
    assert.ok(stored && !stored.includes(number) && !stored.includes('sample'))
    await rpc('redeem', a, { ...entry, ticket: number }, 403)
    const fresh = (await reveal(await fetch(await begin(null)), 'oauth')).match(/\d{24}/)?.[0]
    await rpc('redeem', a, { ...entry, ticket: fresh })
    await rpc('redeem', a, { ...entry, ticket: fresh }, 403)
    await rpc('unlink', a, entry)
    assert.equal((await rpc('fetchGrant', a, entry)).connected, false)
    assert.equal((await fetch(base + '/login', { redirect: 'manual' })).status, 403)
    config.oidc.manualConsent = true
    save()
    for (let i = 0; i < 10; i++) {
      const login = await fetch(base + '/login', {
        redirect: 'manual',
        headers: { 'X-Forwarded-For': '127.0.0.' + (1 + i) }
      })
      assert.equal(login.status, i === 9 ? 429 : 302)
      if (!i) {
        const state = new URL(login.headers.get('location')!).searchParams.get('state')
        const wrong = await fetch(base + '/callback?code=demo&state=' + state, {
          headers: { Cookie: '__Host-flow=1234' }
        })
        assert.equal(wrong.status, 403)
        const response = await fetch(base + '/callback?code=demo&state=' + state, {
          headers: { Cookie: '__Host-flow=' + state }
        })
        const membership = (await reveal(response, 'callback')).match(/[a-f0-9]{64}$/)?.[0]
        assert.ok(membership)
        await rpc('register', crypto.randomUUID(), { invite: membership })
        await rpc('register', crypto.randomUUID(), { invite: membership }, 403)
      }
      if (i === 9) assert.equal(login.headers.get('retry-after'), '60')
    }
    assert.equal((await rpc('fetchGrant', a, entry)).connected, false)
    for (let i = 0; i < 60; i++) {
      const invalid = await fetch(base + '/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync', p: { device: crypto.randomUUID(), events: [] } })
      })
      assert.ok([403, 429].includes(invalid.status))
      if (i >= 50) expectSync('limited', invalid)
    }
    await rpc('sync', a, { events: [] })
    await rpc('sync', b, { events: [] })
    if (kind === 'php') {
      fs.writeFileSync(home + '/private/rates', '{')
      await rpc('sync', b, { events: [] })
      assert.ok(JSON.parse(fs.readFileSync(home + '/private/rates', 'utf8')).devices)
    }
    console.log(kind, 'consent isolation, expiry, concurrent redemption and fallback OK')
  } finally {
    child?.kill()
    server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
async function check() {
  for (const kind of ['php', 'node']) await contract(kind)
}
void check()
