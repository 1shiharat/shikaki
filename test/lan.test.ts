const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
const { lan, inSubnet, deviceName } =
  require('../dist/main/network/lan') as typeof import('../main/network/lan')
const { Refused } = require('../dist/main/network/desk') as typeof import('../main/network/desk')
test('private TLS pairing, replay, origin, refusals and device revocation', async (t) => {
  const nic = { address: '127.0.0.1', netmask: '255.255.255.0' }
  assert.equal(inSubnet('127.1.0.1', nic), false)
  assert.equal(inSubnet('8.8.8.8', nic), false)
  const seen: [string, unknown, AbortSignal][] = []
  /** Whether the desk still has something to say. */
  let holds = false
  const desk = {
    changed: () => undefined,
    act: async (_: unknown, action: string, body: unknown, signal: AbortSignal) => {
      seen.push([action, body, signal])
      if (action === 'refused') throw new Refused('gone')
      if (action === 'broken') throw Error('secret detail')
      if (holds) await new Promise((_ok, no) => signal.addEventListener('abort', () => no(Error('left'))))
      return { said: action }
    }
  }
  const server = lan(desk, () => [nic])
  t.after(server.stop)
  assert.equal((await server.manage({ mode: 'get' })).endpoint, '')
  const info = await server.manage({ mode: 'on', value: nic.address })
  function post(route: string, body = {}, token = '', origin = 'https://' + info.endpoint) {
    return new Promise<unknown>((ok, no) => {
      const req = (require('node:https') as typeof import('node:https')).request(
        'https://' + info.endpoint + '/' + route,
        {
          method: 'POST',
          rejectUnauthorized: false,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 20_0 like Mac OS X)',
            Origin: origin,
            Authorization: 'Bearer ' + token
          }
        },
        (res) => {
          assert.equal(
            (res.socket as import('node:tls').TLSSocket).getPeerCertificate().fingerprint256,
            info.fingerprint
          )
          let content = ''
          res.on('data', (s) => (content += s))
          res.on('end', () => ok(content ? JSON.parse(content) : res.statusCode))
        }
      )
      req.on('error', no)
      req.end(JSON.stringify(body))
    })
  }
  const pair = { code: new URL(info.url).hash.slice(1) }
  const { token } = (await post('pair', pair)) as { token: string }
  assert.ok(token)
  assert.equal(await post('pair', pair), 403)
  assert.equal(await post('sync', {}, token, 'https://example.org'), 403)
  // A key that is not known means pairing again. Everything else is not for the phone to solve.
  assert.equal(await post('sync'), 401)
  assert.deepEqual(await post('sync', { at: 0 }, token), { said: 'sync' })
  assert.deepEqual(seen[0].slice(0, 2), ['sync', { at: 0 }])
  assert.equal(seen.length, 1)
  assert.deepEqual(await post('refused', {}, token), { error: 'gone' })
  assert.equal(await post('broken', {}, token), 500)
  const next = await server.manage({ mode: 'pair' })
  assert.equal(next.devices[0].name, 'iPhone')
  assert.ok(!JSON.stringify(next.devices).includes(token))
  const second = (await post('pair', { code: new URL(next.url).hash.slice(1) })) as { token: string }
  assert.notEqual(token, second.token)
  holds = true
  // Taking the key back also ends what the phone waits for.
  const waits = post('sync', {}, token)
  while (seen.length < 4) await new Promise((r) => setTimeout(r, 5))
  await server.manage({ mode: 'revoke', value: next.devices[0].id })
  assert.equal(await waits, 401)
  holds = false
  assert.equal(await post('sync', {}, token), 401)
  assert.deepEqual(await post('sync', {}, second.token), { said: 'sync' })
  assert.equal((await server.manage({ mode: 'off' })).devices.length, 0)
})
test('devices are named the way people call them', () => {
  assert.equal(deviceName('Mozilla/5.0 (Linux; Android 16; Pixel 10)'), 'Android')
  assert.equal(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'Mac')
  assert.equal(deviceName('something else'), '')
})
