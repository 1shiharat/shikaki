const assert: typeof import('node:assert/strict') =
  require('node:assert/strict') as typeof import('node:assert/strict')
const { test } = require('node:test') as typeof import('node:test')
const { gateway } = require('../dist/server/index') as typeof import('../server/index')
const { peerKey, requestLimit } = require('../dist/server/limits') as typeof import('../server/limits')

test('trusted proxy chain stops at the first untrusted IP, IPv6 shares a /64 and a full table admits a new peer', async () => {
  const trust = ['127.0.0.1', '192.0.2.1']
  assert.equal(peerKey('192.0.2.9', '192.0.2.4', trust), '192.0.2.9')
  assert.equal(peerKey('::ffff:127.0.0.1', '192.0.2.4, 192.0.2.3, 192.0.2.1', trust), '192.0.2.3')
  const admit = requestLimit({ anonymous: 1, peers: 2, trustedProxies: trust })
  const call = (ip: string) => admit('127.0.0.1', ip, false)
  assert.ok(await call('2001:db8::1'))
  assert.ok(!(await call('2001:0db8:0:0::ff')))
  assert.ok(await call('2001:db8:0:1::1'))
  assert.ok(await call('192.0.2.2'))
  assert.ok(!(await call('192.0.2.2')))
})

test('1000 synchronizing devices behind one address remain separate during an anonymous flood', async (t) => {
  const valid = new Set<string>(Array.from({ length: 1000 }, () => crypto.randomUUID()))
  const server = gateway(
    {
      async identify(device) {
        return valid.has(device) ? device : null
      },
      async request(action, p) {
        assert.ok(action === 'sync' && valid.has(String(p.device)))
        return { version: 1 }
      },
      async migrate() {},
      limits: { anonymous: 4, device: 3 }
    },
    undefined
  )
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
  })
  const base = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port
  const sync = async (device: string) => {
    const response = await fetch(base + '/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'sync', p: { device, events: [] } })
    })
    await response.text()
    return response.status
  }
  // Establish each quota identity before exhausting the unauthenticated bucket.
  for (const device of valid) assert.equal(await sync(device), 200)
  for (let n = 0; n < 4; n++) assert.equal((await fetch(base + '/unknown')).status, 403)
  const clients = [...valid]
  for (const device of clients) {
    assert.equal(await sync(crypto.randomUUID()), 429)
    assert.equal(await sync(device), 200)
  }
  assert.equal(await sync(clients[0]), 200)
  assert.equal(await sync(clients[0]), 429)
  assert.equal(await sync(clients[1]), 200)
})

test('the nginx example routes every public PHP gateway action', () => {
  const read = (name: string) => require('node:fs').readFileSync(name, 'utf8') as string
  const routes = read('hosting/public/.htaccess')
    .match(/RewriteRule \^\(([^)]+)\)/)![1]
    .split('|')
  const location = new RegExp(read('docs/HOSTING.md').match(/location ~ (\S+) \{/)![1])
  for (const route of routes) assert.ok(location.test('/' + route), route)
  for (const path of ['/private/connection.json', '/other.php', '/signin/other'])
    assert.ok(!location.test(path))
})

test('reserve before lookup, including concurrent requests, and bound morning sign-ins', async () => {
  let calls = 0
  const limit = requestLimit({ anonymous: 2 }, async () => {
    calls++
    return null
  })
  const attempts = await Promise.all(
    Array.from({ length: 20 }, () => limit('127.0.0.1', '', false, crypto.randomUUID()))
  )
  assert.equal(attempts.filter(Boolean).length, 2)
  assert.equal(calls, 2)
  const login = requestLimit()
  for (let i = 0; i < 120; i++) assert.ok(await login('127.0.0.1', '', true))
  assert.equal(await login('127.0.0.1', '', true), false)
  for (let i = 1; i <= 9; i++) for (let j = 0; j < 120; j++) assert.ok(await login('192.0.2.' + i, '', true))
  assert.equal(await login('192.0.2.11', '', true), true)
  const small = requestLimit({ totalLogins: 1 })
  assert.ok(await small('192.0.2.1', '', true))
  assert.equal(await small('192.0.2.2', '', true), false)
})

test('worker saturation and lookup errors are retryable', async (t) => {
  let busy = true
  const server = gateway(
    {
      identify: async () => {
        if (busy) throw Error('Busy')
        return null
      },
      request: async () => {
        throw Error('Busy')
      },
      async migrate() {}
    },
    undefined
  )
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
  })
  const url = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port + '/rpc'
  for (const status of [true, false]) {
    busy = status
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync', p: { device: crypto.randomUUID(), events: [] } })
    })
    assert.equal(r.status, 503)
    assert.ok(Number(r.headers.get('Retry-After')) > 0)
  }
})
