const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
test('deny embedded keys, unreviewed domains and private artifacts', async () => {
  const { unsafe } = await import('../scripts/safety.mjs')
  for (const name of ['a/.env', 'x/key.pem', 'x/key.pfx']) assert.ok(unsafe(name, ''))
  for (const data of [
    's' + 'k-' + 's'.repeat(32),
    'service.in' + 'ternal',
    'https:' + '//unlisted.example',
    'name' + '@unlisted.example',
    '-----BEGIN ' + 'PRIVATE KEY-----'
  ])
    assert.ok(unsafe('demo.txt', data))
  assert.equal(unsafe('demo.txt', 'public example'), false)
})
test('safe startup preserves removal access and denies provider execution', () => {
  const { open } = require('../dist/main/storage/store.js'),
    { extensions } = require('../dist/main/playbooks/extensions.js')
  const s = open(':memory:')
  s.set('plugins', [{ name: 'Counter', permissions: ['provider'], provider: 'count' }])
  process.argv.push('--safe-mode')
  try {
    const ext = extensions({ s, allowed: () => true })
    assert.equal(ext.providers().length, 0)
    assert.equal(ext.summary().installed.length, 1)
    assert.throws(() => ext.execute('@Counter', 'hi'))
    ext.actions.remove[1]({ name: 'Counter' })
    assert.equal(ext.summary().installed.length, 0)
  } finally {
    process.argv.pop()
  }
})

test('Image privacy rejects metadata and hidden payloads', async () => {
  const { inspectSource } = await import('../scripts/privacy.mjs')
  const png = require('node:fs').readFileSync('assets/icon.png')
  assert.throws(() => inspectSource('demo.png', Buffer.concat([png, Buffer.from('tail')])))
  const edited = Buffer.from(png)
  edited.write('eXIf', 12)
  assert.throws(() => inspectSource('demo.png', edited))
  assert.throws(() => inspectSource('demo.jpg', Buffer.from('ffd8ffe100024700ffd9', 'hex')))
})
