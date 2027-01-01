// Both HTTP front ends and all database adapters use a local issuer and private Unix sockets.
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { spawn, execFileSync } = require('node:child_process') as typeof import('node:child_process')
const { createServer } = require('node:http') as typeof import('node:http')
const assert = require('node:assert/strict')
const { gateway } = require('../../dist/server/index') as typeof import('../../server/index')
async function contract(kind: string, engine: string) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'login-'))
  const fixture = process.env.TEST_PDO_DIR!
  execFileSync('php', ['test/hosting/fixture.php', engine])
  const config = {
    ...JSON.parse(fs.readFileSync(path.join(fixture, engine + '.json'), 'utf8')),
    bootstrap: crypto.randomUUID(),
    vaultKey: require('crypto').randomBytes(32).toString('base64'),
    limits: { anonymous: 600, logins: 400, totalLogins: 400, trustedProxies: ['127.0.0.1'] },
    apps: {}
  }
  const home = dir + '/hosting'
  fs.cpSync('hosting', home, { recursive: true, filter: (name) => !name.endsWith('connection.json') })
  const file = home + '/private/connection.json'
  const save = () => fs.writeFileSync(file, JSON.stringify(config), { mode: 0o600 })
  save()
  const provider = home + '/private/OidcProvider.php'
  const original = fs.readFileSync(provider, 'utf8')
  const mocked = original.replace(
    /function providerRequest\([\s\S]*?\n\}/,
    () => fs.readFileSync('test/hosting/issuer.php', 'utf8').split('// Transport')[1]
  )
  assert.ok(!mocked.includes('curl_init'))
  fs.writeFileSync(provider, mocked)
  const issuer = home + '/private/issuer.json'
  const issue = (payload: object) => fs.writeFileSync(issuer, JSON.stringify(payload))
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
    const {
      randomUUID: id,
      createHash,
      generateKeyPairSync,
      sign
    } = require('node:crypto') as typeof import('node:crypto')
    const keyPair = () => generateKeyPairSync('rsa', { modulusLength: 2048 })
    let pair = keyPair()
    const secret = id()
    let count = 0
    const rpc = async (action: string, p: object = {}, expected = 200, peer = '127.0.0.1') => {
      const res = await fetch(base + '/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': peer },
        body: JSON.stringify({ action, p })
      })
      assert.equal(res.status, expected, kind + ' ' + action + ' #' + count)
      count++
      const text = await res.text()
      assert.ok(!text.includes(secret))
      return expected === 200 ? JSON.parse(text) : {}
    }
    const registration = { person: 'Owner', name: 'Sample' }
    await rpc('register', { device: id(), ...registration }, 403)
    await rpc('register', { device: id(), ...registration, bootstrap: id() }, 403)
    const create = async (device: string) =>
      rpc('register', { ...registration, device, bootstrap: config.bootstrap })
    let owner = id()
    const { org, self } = await create(owner)
    const foreign = id()
    await create(foreign)
    const invite = async (access = 'member') =>
      (await rpc('invite', { device: owner, person: 'Member', access })).invite
    const old = id()
    const previous = await rpc('register', { device: old, invite: await invite() })
    await rpc('loginAdmin', { device: old }, 403)
    const pendingInvite = await invite()
    const preActivation = await invite()
    const tenant = id()
    const settings = {
      method: 'google',
      domain: 'example.org',
      clientId: 'demo',
      secret,
      callback: 'https://example.org/signed-in'
    }
    const setup = (device: string, more: object = {}) => ({ device, settings: { ...settings, ...more } })
    const deny = (action: string, p: object) => rpc(action, p, 403)
    const port = 23145
    const verifier = id()
    const challenge = createHash('sha256').update(verifier).digest('hex')
    const get = (url: string, cookie = '') => fetch(base + url, { redirect: 'manual', headers: { cookie } })
    const login = async (
      p: object,
      sub: string,
      options: {
        callback?: string
        local?: { start: string; port: number; returnKey: string }
        bad?: object
        offline?: boolean
        tamper?: boolean
        inspect?: boolean
      } = {}
    ) => {
      const { start, returnKey } =
        options.local ??
        (await rpc('settings' in p ? 'loginTest' : 'startLogin', {
          ...p,
          challenge,
          port
        }))
      const path = '/signin?state=' + start
      issue({})
      const redirect = await get(path)
      assert.equal(redirect.status, 302)
      const cookie = redirect.headers.get('set-cookie')!.split(';')[0]
      const url = new URL(redirect.headers.get('location')!)
      const params = url.searchParams
      const microsoft = url.hostname.startsWith('login.')
      const issuer = microsoft ? url.origin + '/' + tenant + '/v2.0' : url.origin
      assert.ok(!url.href.includes(owner) && !url.href.includes(secret) && !url.href.includes(verifier))
      assert.equal(params.get('code_challenge_method'), 'S256')
      assert.equal(params.get('redirect_uri'), options.callback ?? settings.callback)
      const state = params.get('state')
      const callback = '/signed-in?state=' + state + '&code=example'
      if (options.inspect) {
        assert.equal((await get(path)).status, 403)
        assert.equal((await get(callback)).status, 403)
        assert.equal((await get(callback + '&state=' + state, cookie)).status, 403)
        assert.equal((await get('/signed-in?state=' + id() + '&code=example', cookie)).status, 403)
      }
      const now = Math.floor(Date.now() / 1000)
      const claims = {
        iss: issuer,
        nonce: params.get('nonce'),
        sub,
        tid: tenant,
        oid: sub,
        name: '<b>Sample</b>',
        email: 'member@example.org',
        email_verified: true,
        hd: 'example.org',
        aud: 'demo',
        iat: now,
        exp: now + 60,
        ...options.bad
      }
      const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
      const kid = id()
      const message = b64({ alg: 'RS256', kid }) + '.' + b64(claims)
      const jwt =
        message +
        '.' +
        sign(
          'sha256',
          Buffer.from(message),
          options.tamper ? keyPair().privateKey : pair.privateKey
        ).toString('base64url')
      issue(
        options.offline
          ? { offline: true }
          : {
              jwt,
              public: { kid, ...pair.publicKey.export({ format: 'jwk' }) },
              secret,
              challenge: params.get('code_challenge')
            }
      )
      const result = await get(callback, cookie)
      if (options.inspect || options.bad) assert.equal((await get(callback, cookie)).status, 403)
      if (options.bad || options.offline || options.tamper) {
        assert.equal(result.status, options.offline ? 503 : 403)
        if (options.offline) assert.ok(Number(result.headers.get('retry-after')) > 0)
        return ''
      }
      assert.equal(result.status, 200, kind + ' callback #' + count)
      const html = await result.text()
      assert.ok(
        html.includes(
          'action="http://127.0.0.1:' + (options.local?.port ?? port) + '/grant/' + returnKey + '"'
        )
      )
      if (microsoft)
        assert.ok(
          html.includes('Unverified') && html.includes('&lt;b&gt;Sample') && !html.includes('<b>Sample')
        )
      assert.ok(!html.includes(jwt) && !html.includes(secret) && !html.includes(owner))
      return html.match(/name="ticket" value="([a-f0-9]{64})"/)![1]
    }
    const exchange = async (ticket: string, next = id(), status = 200) =>
      rpc('exchangeLogin', { ticket, verifier, next }, status)
    const principal = id()
    const desktop = require('./signin.ts')
    await desktop.desktopLogin(
      dir,
      base,
      config.bootstrap,
      secret,
      (local: typeof listener, callback: string) => login({}, principal, { local, callback }),
      async (invite: string, callback: string) => {
        const result = await exchange(await login({ invite }, id(), { callback }))
        assert.equal(result.status, 'pending')
      }
    )
    await deny('loginTest', { ...setup(old), challenge, port })
    await deny('loginTest', { ...setup(owner), challenge, port, returnUrl: 'https://example.org' })
    await deny('loginTest', { ...setup(owner), challenge, port: 80 })
    await deny('loginEnable', { device: owner, next: id(), proof: id() })
    const probe = await rpc('loginTest', { ...setup(owner), challenge, port })
    issue({ offsite: true })
    assert.equal((await get('/signin?state=' + probe.start)).status, 403)
    const activate = async (more: object = {}) => {
      const ticket = await login(setup(owner, more), principal, { inspect: true })
      await deny('exchangeLogin', { ticket, verifier: id(), next: id() })
      const { proof, status } = await exchange(ticket)
      assert.equal(status, 'tested')
      await exchange(ticket, id(), 403)
      await deny('loginEnable', { device: foreign, proof, next: id() })
      const next = id()
      const result = await rpc('loginEnable', { device: owner, proof, next })
      assert.equal(result.self, self)
      await deny('library', { device: owner })
      owner = next
    }
    await activate()
    if (engine === 'pg') {
      // Client input cannot choose a new bucket. The original peer follows the flow through /signin.
      const begin = (peer: string) => rpc('startLogin', { org, port, challenge, loginPeer: id() }, 200, peer)
      const neighbor = await begin('192.0.2.2')
      const oldest = await begin('192.0.2.1')
      issue({})
      for (let n = 0; n < 32; n++) {
        const pending = await begin('192.0.2.1')
        assert.equal((await get('/signin?state=' + pending.start)).status, 302)
      }
      assert.equal((await get('/signin?state=' + oldest.start)).status, 403, kind + ' oldest from full peer')
      assert.equal((await get('/signin?state=' + neighbor.start)).status, 302, kind + ' neighbor retained')
      assert.equal((await get('/signin?state=' + (await begin('192.0.2.2')).start)).status, 302)
    }
    assert.equal((await rpc('loginInfo', { invite: pendingInvite })).method, 'google')
    await deny('register', { device: id(), invite: pendingInvite })
    await deny('register', { device: id(), invite: preActivation })
    const aged = await login({ org }, id())
    const ageReceipt = String.raw`require $argv[1].'/Rpc.php';$store=new Storage(decode(file_get_contents($argv[1].'/connection.json')));
    $store->transaction(function() use($store,$argv){
      $db=$store->enter($argv[2]);
      $hash=digest($argv[2]);
      $row=$db->get('flow',$hash);
      $db->put('flow',$hash,['expires'=>time()-1]+$row);
    });`
    execFileSync('php', ['-r', ageReceipt, home + '/private', aged])
    await exchange(aged, id(), 403)
    for (const action of ['sync', 'directory', 'library', 'fetchGrant', 'report', 'statistics', 'loginAdmin'])
      await deny(action, { device: old, events: [] })
    for (const bad of [
      { hd: null },
      { hd: 'example.invalid' },
      { email_verified: false },
      { nonce: 'old' },
      { aud: 'other' },
      { exp: 1 },
      { iss: 'other' }
    ])
      await login({ org }, id(), { bad })
    await login({ org }, id(), { tamper: true })
    await login({ org }, id(), { offline: true })
    pair = keyPair()
    const { browserLogin } =
      require('../../dist/main/organization/login') as typeof import('../../main/organization/login')
    let listener: { start: string; port: number; returnKey: string }
    const opener = browserLogin(async (url) => {
      assert.equal(url, 'https://example.org/signin?state=' + listener.start)
      const code = await login({ org }, principal, { local: listener })
      const post = (path: string) =>
        fetch('http://127.0.0.1:' + listener.port + '/grant/' + path, {
          method: 'POST',
          body: new URLSearchParams({ ticket: code })
        })
      assert.equal((await post('0'.repeat(48))).status, 403)
      assert.equal((await post(listener.returnKey)).status, 200)
    })
    let connected = ''
    const reply = await opener.start(
      { action: 'signin', target: { url: 'https://example.org', code: org } },
      'https://example.org',
      { org },
      async (action, body) => {
        const result = await rpc(action, body)
        if (action === 'startLogin') listener = { ...result, ...body }
        return result
      },
      async (session) => {
        connected = session.device
        assert.equal(session.self, self)
      }
    )
    assert.deepEqual(reply, { status: 'joined' })
    await rpc('loginAdmin', { device: connected })
    const member = id()
    const admin = async () => rpc('loginAdmin', { device: owner })
    const join = async (p: object, principal: string, next = id(), status = 200) =>
      exchange(await login(p, principal), next, status)
    assert.equal((await join({ device: old }, member)).status, 'pending')
    const [request] = (await admin()).pending
    assert.equal(request.member, previous.self)
    await deny('loginApprove', { device: foreign, id: request.id })
    await rpc('loginApprove', { device: owner, id: request.id })
    const first = id(),
      second = id()
    assert.equal((await join({ device: old }, member, first)).self, previous.self)
    assert.equal((await join({ org }, member, second)).self, previous.self)
    await deny('startLogin', { device: old, challenge, port })
    assert.equal((await join({ org }, id())).status, 'pending')
    await rpc('loginReject', { device: owner, id: (await admin()).pending[0].id })
    const applicant = id()
    const pending = await join({ invite: pendingInvite }, applicant)
    assert.equal(pending.status, 'pending')
    assert.equal(pending.org, org)
    const applicantInfo = (await admin()).pending[0]
    assert.equal(applicantInfo.invitee, 'Member')
    assert.notEqual(applicantInfo.invitee, applicantInfo.display)
    // Simulate expiry and housekeeping between submission and owner review.
    const expireInvite = String.raw`require $argv[1].'/Rpc.php';$store=new Storage(decode(file_get_contents($argv[1].'/connection.json')));
    $store->transaction(function()use($store,$argv){$store->enter($argv[2])->remove('invite',digest($argv[2]));});`
    execFileSync('php', ['-r', expireInvite, home + '/private', pendingInvite])
    await rpc('loginApprove', { device: owner, id: (await admin()).pending[0].id })
    await deny('startLogin', { invite: pendingInvite, challenge, port })
    assert.equal((await join({ org: pending.org }, applicant)).status, 'joined')
    const sessions = (await admin()).sessions.filter((s: { member: string }) => s.member === previous.self)
    assert.equal(sessions.length, 2)
    await rpc('loginDrop', { device: owner, id: sessions[0].id })
    const valid = (await admin()).sessions.filter((s: { member: string }) => s.member === previous.self)
    assert.equal(valid.length, 1)
    const status = await Promise.all(
      [first, second].map(
        async (device) =>
          (await fetch(base + '/v1/usage', { headers: { Authorization: 'Bearer ' + device } })).status
      )
    )
    assert.deepEqual(status.sort(), [200, 403])
    const staleTicket = await login({ org }, member)
    await rpc('revoke', { device: owner, id: previous.self })
    for (const device of [first, second]) await deny('library', { device })
    await join({ org }, member, id(), 403)
    const restore = { device: owner, id: previous.self, confirmed: true }
    await deny('loginRestore', { ...restore, confirmed: false })
    await deny('loginRestore', { ...restore, device: foreign })
    await rpc('loginRestore', restore)
    await deny('loginRestore', restore)
    for (const device of [first, second]) await deny('library', { device })
    await exchange(staleTicket, id(), 403)
    const fresh = id()
    assert.equal((await join({ org }, member, fresh)).self, previous.self)
    await deny('loginRestore', { ...restore, device: fresh })
    const successorReview = id()
    assert.equal((await join({ invite: await invite() }, successorReview)).status, 'pending')
    const waiting = (await admin()).pending[0]
    await rpc('loginTransfer', { device: owner, id: previous.self, confirmed: true })
    await deny('loginApprove', { device: owner, id: waiting.id })
    await rpc('loginApprove', { device: fresh, id: waiting.id })
    assert.equal((await join({ org }, successorReview)).status, 'joined')
    await rpc('loginTransfer', { device: fresh, id: self, confirmed: true })
    await activate({ method: 'microsoft', domain: tenant, mode: 'invite', days: 1 })
    await login({ org }, id(), { bad: { tid: id() } })
    await join({ org }, id(), id(), 403)
    const invited = id()
    const original = id()
    const mapped = (await join({ invite: await invite('admin') }, original, invited)).self
    assert.equal((await rpc('directory', { device: invited })).access, 'member')
    await activate({ method: 'oidc', issuer: 'https://example.org', mode: 'auto' })
    const replacement = id()
    assert.equal((await join({ device: invited }, replacement)).status, 'pending')
    await rpc('loginApprove', { device: owner, id: (await admin()).pending[0].id })
    const changed = id()
    assert.equal((await join({ device: invited }, replacement, changed)).status, 'joined')
    const auto = id()
    await join({ org }, id(), auto)
    assert.equal((await rpc('directory', { device: auto })).access, 'member')
    await activate({ method: 'microsoft', domain: tenant, mode: 'auto' })
    await join({ device: auto }, original, id(), 403)
    assert.equal((await join({ org }, original)).status, 'pending')
    const returning = (await admin()).pending[0]
    assert.equal(returning.member, mapped)
    await rpc('loginApprove', { device: owner, id: returning.id })
    const back = id()
    assert.equal((await join({ org }, original, back)).self, mapped)
    await deny('library', { device: changed })
    const transfer = { device: owner, id: mapped, confirmed: true }
    await deny('loginTransfer', { ...transfer, confirmed: false })
    await deny('loginTransfer', { ...transfer, id: self })
    await deny('loginTransfer', { ...transfer, device: back, id: self })
    await deny('loginTransfer', { ...transfer, id: previous.self })
    await rpc('loginTransfer', transfer)
    await deny('loginAdmin', { device: owner })
    assert.equal((await rpc('directory', { device: owner })).access, 'member')
    await rpc('loginTransfer', { device: back, id: self, confirmed: true })
    await deny('loginAdmin', { device: back })
    const expire = String.raw`require $argv[1].'/Rpc.php';$store=new Storage(decode(file_get_contents($argv[1].'/connection.json')));
    $store->transaction(function() use($store,$argv){$db=$store->enter($argv[2]);foreach($db->page('link') as $hash=>$row){
      $row['until']=time()-1;$db->put('link',$hash,$row);}});`
    execFileSync('php', ['-r', expire, home + '/private', owner])
    await deny('loginAdmin', { device: owner })
    await deny('library', { device: auto })
    await deny('loginRecovery', { device: owner })
    execFileSync('php', [home + '/private/recover-login.php', file, org])
    assert.ok((await admin()).login.recovery > Date.now() / 1000)
    await deny('report', { device: owner })
    await deny('library', { device: auto })
    await activate()
    assert.equal((await admin()).login.recovery, 0)
    await deny('recoverOwner', { device: owner })
    const recover = [home + '/private/recover-owner.php', file, org]
    assert.throws(() => execFileSync('php', recover, { stdio: 'ignore' }))
    const rescue = execFileSync('php', [...recover, '--confirm'], { encoding: 'utf8' }).trim()
    assert.match(rescue, /^[a-f0-9]{64}$/)
    await deny('loginAdmin', { device: owner })
    await join({ org }, principal, id(), 403)
    const safe = id()
    const replacementOwner = await rpc('register', { device: safe, invite: rescue })
    assert.equal(replacementOwner.access, 'owner')
    assert.notEqual(replacementOwner.self, self)
    assert.ok(replacementOwner.login.until * 1000 > Date.now())
    await deny('register', { device: id(), invite: rescue })
    await rpc('loginAdmin', { device: safe })
    const recoveryProof = await exchange(await login(setup(safe), id()))
    owner = id()
    await rpc('loginEnable', { device: safe, proof: recoveryProof.proof, next: owner })
    await deny('loginAdmin', { device: safe })
    const auditCheck = String.raw`require $argv[1].'/Rpc.php';$store=new Storage(decode(file_get_contents($argv[1].'/connection.json')));
    $store->transaction(function()use($store,$argv){
      $db=$store->enter($argv[2]);
      foreach (['loginRecovery','loginTransfer','loginRestore','ownerRecovery'] as $event)
          ensure(in_array($event,array_column($db->page('audit'),'action'),true));
      ensure(!str_contains(encode($db->get('sso','settings')),stream_get_contents(STDIN)));
    });`
    execFileSync('php', ['-r', auditCheck, home + '/private', owner], { input: secret })
    console.log(
      engine,
      kind,
      count,
      'login RPC expectations, browser replay, session migration and recovery OK'
    )
  } finally {
    child?.kill()
    server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
async function check() {
  for (const engine of ['maria', 'mysql', 'pg']) {
    for (const kind of ['php', 'node']) await contract(kind, engine)
  }
}
void check()
