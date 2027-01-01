const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')

const { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } =
  require('node:fs') as typeof import('node:fs')
const { tmpdir } = require('node:os') as typeof import('node:os')
const { join } = require('node:path') as typeof import('node:path')

const { sites } = require('../dist/main/browser/sites.js') as typeof import('../main/browser/sites')
const { powers } = require('../dist/shared/browser.js') as typeof import('../shared/browser')

function makeDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), 'shikaki-sites-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('powers lists all supported permissions', () => {
  assert.deepEqual(powers, ['camera', 'microphone', 'location', 'notifications', 'clipboard', 'screen'])
})

test('stores and persists verdicts and zoom, validates origins, clamps zoom and supports forget', async (t) => {
  const dir = makeDir(t)
  const file = join(dir, 'sites.json')
  const store = sites(file)

  // Real http(s) origins work; non-canonical or non-http(s) origins are ignored.
  store.decide('https://b.example', 'camera', 'allow')
  store.decide('http://a.example:3000', 'notifications', 'block')
  store.decide('https://b.example', 'microphone', 'block')

  for (const bad of [
    'https://example.com/',
    'https://example.com:443',
    'https://EXAMPLE.COM',
    'https://example.com/path',
    'https://' + ['user', 'pw'].join(':') + '@example.com',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'ftp://example.com',
    'null',
    '__proto__',
    ''
  ]) {
    store.decide(bad, 'camera', 'allow')
    assert.equal(store.verdict(bad, 'camera'), undefined, bad)
  }

  assert.equal(store.verdict('https://b.example', 'camera'), 'allow')
  assert.equal(store.verdict('https://b.example', 'microphone'), 'block')
  assert.equal(store.verdict('https://b.example', 'screen'), undefined)
  assert.equal(store.verdict('http://a.example:3000', 'notifications'), 'block')

  // known() is sorted by origin.
  assert.deepEqual(store.known(), [
    { origin: 'http://a.example:3000', powers: { notifications: 'block' } },
    { origin: 'https://b.example', powers: { camera: 'allow', microphone: 'block' } }
  ])

  // undefined resets a single permission.
  store.decide('https://b.example', 'microphone', undefined)
  assert.equal(store.verdict('https://b.example', 'microphone'), undefined)
  assert.equal(store.verdict('https://b.example', 'camera'), 'allow')

  // Zoom clamping and reset on 1.
  assert.equal(store.zoom('b.example'), 1)
  store.setZoom('b.example', 0.1)
  assert.equal(store.zoom('b.example'), 0.25)
  store.setZoom('b.example', 9)
  assert.equal(store.zoom('b.example'), 5)
  store.setZoom('b.example', 1.25)
  assert.equal(store.zoom('b.example'), 1.25)
  store.setZoom('a.example:3000', 1.5)
  store.setZoom('c.example', 1.5)
  store.setZoom('c.example', 1)
  assert.equal(store.zoom('c.example'), 1)

  await store.flush()

  // Reload from disk.
  const reloaded = sites(file)
  assert.equal(reloaded.verdict('https://b.example', 'camera'), 'allow')
  assert.equal(reloaded.verdict('http://a.example:3000', 'notifications'), 'block')
  assert.equal(reloaded.zoom('b.example'), 1.25)
  assert.equal(reloaded.zoom('a.example:3000'), 1.5)
  assert.equal(reloaded.zoom('c.example'), 1)

  // forget(origin) clears one site including its zoom.
  reloaded.forget('https://b.example')
  assert.equal(reloaded.verdict('https://b.example', 'camera'), undefined)
  assert.equal(reloaded.zoom('b.example'), 1)
  assert.equal(reloaded.verdict('http://a.example:3000', 'notifications'), 'block')
  assert.equal(reloaded.zoom('a.example:3000'), 1.5)

  // forget() clears everything including zoom.
  reloaded.forget()
  assert.deepEqual(reloaded.known(), [])
  assert.equal(reloaded.zoom('a.example:3000'), 1)
  await reloaded.flush()
})

test('renames damaged store to .damaged and starts empty', async (t) => {
  const dir = makeDir(t)
  const file = join(dir, 'sites.json')
  writeFileSync(file, '{broken json', 'utf8')

  const store = sites(file)
  assert.deepEqual(store.known(), [])
  assert.equal(existsSync(file), false)
  assert.equal(existsSync(file + '.damaged'), true)
  assert.equal(readFileSync(file + '.damaged', 'utf8'), '{broken json')

  // Schema-invalid JSON is also quarantined.
  writeFileSync(file, JSON.stringify({ version: 99, sites: 'bad' }), 'utf8')
  const store2 = sites(file)
  assert.deepEqual(store2.known(), [])
  assert.equal(existsSync(file + '.damaged'), true)
  await store.flush()
  await store2.flush()
})

test('evicts least recently decided site beyond 2000 sites and handles __proto__ safely', async (t) => {
  const dir = makeDir(t)
  const file = join(dir, 'sites.json')
  const store = sites(file)

  for (let i = 0; i < 2000; i++) {
    store.decide('https://' + `s${i}.example`, 'camera', 'allow')
  }
  // Touch s0 so s1 becomes the least recently decided.
  store.decide('https://s0.example', 'camera', 'block')
  store.decide('https://s2000.example', 'camera', 'allow')

  assert.equal(store.known().length, 2000)
  assert.equal(store.verdict('https://s0.example', 'camera'), 'block')
  assert.equal(store.verdict('https://s1.example', 'camera'), undefined)
  assert.equal(store.verdict('https://s2000.example', 'camera'), 'allow')

  // Prototype-like names must not pollute Object.prototype.
  assert.equal(store.zoom('__proto__'), 1)
  store.setZoom('__proto__', 1.5)
  store.setZoom('constructor', 2)
  assert.equal(store.zoom('__proto__'), 1.5)
  assert.equal(store.zoom('constructor'), 2)
  assert.equal(({} as Record<string, unknown>).polluted, undefined)

  await store.flush()
  const reloaded = sites(file)
  assert.equal(reloaded.zoom('__proto__'), 1.5)
  assert.equal(reloaded.zoom('constructor'), 2)
  await reloaded.flush()
})

test('combines changes within 200 ms into a single atomic write', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const dir = makeDir(t)
  const file = join(dir, 'sites.json')
  const store = sites(file)

  store.decide('https://one.example', 'camera', 'allow')
  t.mock.timers.tick(50)
  store.decide('https://two.example', 'location', 'block')
  t.mock.timers.tick(100)
  store.setZoom('one.example', 1.5)

  // Still inside the 200 ms window: not written yet.
  assert.equal(existsSync(file), false)

  // At 200 ms, the batched write fires once.
  t.mock.timers.tick(50)
  await store.flush()
  assert.equal(existsSync(file), true)
  const mtimeBefore = statSync(file).mtimeMs

  const reloaded = sites(file)
  assert.equal(reloaded.verdict('https://one.example', 'camera'), 'allow')
  assert.equal(reloaded.verdict('https://two.example', 'location'), 'block')
  assert.equal(reloaded.zoom('one.example'), 1.5)

  // Calling flush again with no changes does not rewrite the file.
  await store.flush()
  assert.equal(statSync(file).mtimeMs, mtimeBefore)
})
