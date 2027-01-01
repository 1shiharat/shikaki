const { test } = require('node:test')
const assert = require('node:assert/strict')
const { consentReceiver } =
  require('../dist/main/integrations/receipt') as typeof import('../main/integrations/receipt')
test('browser must reach the listener on the initiating desktop', async () => {
  const a = consentReceiver(),
    b = consentReceiver()
  const ticket = 'e'.repeat(64)
  const number = '1'.repeat(24)
  const post = (url: string, body = 'ticket=' + ticket) =>
    fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
  assert.equal(
    await a.wait(false, async (port, accept) => {
      const key = 'a'.repeat(48)
      accept(key)
      await b.wait(false, async (other, ready) => {
        ready('b'.repeat(48))
        const url = (n: number | null, k: string) => 'http://127.0.0.1:' + n + '/grant/' + k
        assert.equal((await post(url(other, key))).status, 403)
        assert.equal((await fetch(url(port, key) + '?ticket=' + ticket)).status, 403)
        assert.equal((await post(url(port, key), 'ticket=' + ticket + '&ticket=' + ticket)).status, 403)
        assert.equal((await post(url(other, 'b'.repeat(48)))).status, 200)
        assert.equal((await post(url(port, key))).status, 200)
      })
    }),
    ticket
  )
  assert.equal(
    await a.wait(true, async (port) => {
      assert.equal(port, null)
      a.enter(number)
      assert.throws(() => a.enter(number))
    }),
    number
  )
})
