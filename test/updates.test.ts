const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { mkdtempSync, existsSync, readFileSync, writeFileSync, readdirSync, rmSync } =
  require('node:fs') as typeof import('node:fs')
const { tmpdir } = require('node:os') as typeof import('node:os')
const { join } = require('node:path') as typeof import('node:path')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const { generateKeyPairSync } = require('node:crypto') as typeof import('node:crypto')
const {
  Updates,
  interval
}: typeof import('../main/updates/controller') = require('../dist/main/updates/controller.js')
const {
  get,
  readRelease,
  newer
}: typeof import('../main/updates/feed') = require('../dist/main/updates/feed.js')
const { fixture }: typeof import('./updateFixture') = require('./updateFixture.ts')
const { validate }: typeof import('../shared/ipc') = require('../dist/shared/ipc.js')
const root = () => mkdtempSync(join(tmpdir(), 'update-test-'))

test('feed verification binds the version, notes, bytes, platform, origin and release window', () => {
  const { source, release } = fixture()
  const check = (v: unknown) => readRelease(v, source.url, source, release.target)
  assert.equal(check(release).release?.version, '8.0.0')
  for (const change of [
    { version: '8.1.0' },
    { notes: 'changed' },
    { sha256: '0'.repeat(64) },
    { starts: 1 },
    { size: 32 },
    { url: 'https://example.org/other' },
    { signature: undefined }
  ]) {
    assert.throws(() => check({ ...release, ...change }))
  }
  assert.throws(() => readRelease(release, source.url, fixture().source, release.target))
  assert.throws(() => readRelease(release, source.url, source, 'wrong'))
  assert.throws(() => readRelease(release, source.url, source, release.target, release.expires))
  assert.throws(() =>
    readRelease({ ...release, url: 'https://localhost.invalid/x' }, source.url, undefined, release.target)
  )
  const credentialURL = new URL(source.url)
  credentialURL.username = 'user'
  for (const url of ['file:///tmp/check', credentialURL.href, 'http://example.org/feed', 'javascript:bad']) {
    assert.throws(() => validate('update', { action: 'check', url }))
  }
  assert.throws(() => validate('update', { action: 'install', file: 'x' }))
  assert.ok(newer('1.10.2', '1.9.8'))
  assert.ok(!newer('1.0.0', '1.0.0'))
  assert.ok(!newer('1.9.9', '2.0.0'))
  assert.throws(() => newer('1.0.0-beta', '1.0.0'))
})

test('release tool signs a channel and payload that can be verified by the desktop app', (t) => {
  const home = root()
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const path = join(home, 'private')
  writeFileSync(path, generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), {
    mode: 0o600
  })
  const issue = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, ['scripts/update-feed.mjs', ...args], {
        encoding: 'utf8',
        env: { ...process.env, SHIKAKI_SIGNING_KEY: path }
      })
    )
  const source = issue('channel', 'https://example.org/channel')
  const manifest = issue(
    'release',
    'https://example.org/app.zip',
    'darwin-arm64',
    'LICENSE',
    'LICENSE',
    '2020-01-01T00:00Z',
    new Date(Date.now() + 3600000).toISOString()
  )
  assert.ok(readRelease(manifest, source.url, source, 'darwin-arm64').release)
})
function setup(t: import('node:test').TestContext, updates = fixture()) {
  const home = root(),
    target = join(home, 'updates')
  const events: import('../shared/updates').UpdateState[] = []
  const host = {
    home,
    current: '1.0.0',
    packaged: false,
    bundled: join(home, 'channel.json'),
    safe: false,
    send: (state: import('../shared/updates').UpdateState) => events.push(state),
    select: async () => updates.source,
    open: async () => assert.fail('unexpected manual open'),
    reveal: () => assert.fail('unexpected reveal'),
    close: () => assert.fail('unexpected close')
  }
  const requests: string[] = []
  const controller = new Updates(host)
  const fetch = globalThis.fetch
  const serve = (payload: string) => {
    globalThis.fetch = async (url, init) => {
      assert.equal(init?.redirect, 'manual')
      requests.push(String(url))
      if (String(url) === updates.source.url) return Response.json(updates.release)
      assert.equal(String(url), updates.release.url)
      return new Response(payload)
    }
  }
  serve(updates.bytes)
  t.after(() => {
    globalThis.fetch = fetch
    controller.stop()
    rmSync(home, { recursive: true, force: true })
  })
  return { controller, host, requests, events, target, serve, updates }
}

test('no network until opt-in, persistent startup checks, cache revalidation and opt-out', async (t) => {
  const { controller: c, requests, host, target, updates } = setup(t)
  assert.equal(interval, 21600000)
  c.start()
  await c.handle({ action: 'import' })
  c.tick()
  assert.equal(requests.length, 0)
  assert.equal((await c.handle({ action: 'auto', enabled: true })).phase, 'ready')
  const file = join(target, readdirSync(target)[0])
  assert.equal(readFileSync(file, 'utf8'), updates.bytes)
  c.stop()
  const safe = new Updates({ ...host, safe: true })
  safe.start()
  assert.equal(requests.length, 2)
  safe.stop()
  const restarted = new Updates(host)
  t.after(() => restarted.stop())
  restarted.start()
  await t.waitFor(async () => assert.equal((await restarted.handle({ action: 'status' })).phase, 'ready'))
  assert.equal(requests.length, 3)
  writeFileSync(file, 'bad payload')
  assert.equal((await restarted.handle({ action: 'install' })).error, 'updateInvalid')
  await restarted.handle({ action: 'auto', enabled: false })
  restarted.tick()
  assert.equal(requests.length, 3)
})

test('corrupt, oversized and interrupted downloads do not replace the running app or leave partial files', async (t) => {
  const { controller: c, target, serve, updates } = setup(t)
  await c.handle({ action: 'import' })
  assert.equal((await c.handle({ action: 'check' })).phase, 'available')
  for (const value of ['bad payload', 'longer than stated', 'short']) {
    serve(value)
    assert.equal((await c.handle({ action: 'download' })).error, 'updateInvalid')
    assert.deepEqual(readdirSync(target), [])
  }
  globalThis.fetch = async (url, init) => {
    if (String(url) === updates.source.url) return Response.json(updates.release)
    return new Promise((_, reject) =>
      init?.signal?.addEventListener('abort', () => reject(Error('Cancelled')))
    )
  }
  const transfer = c.handle({ action: 'auto', enabled: true })
  await t.waitFor(async () => assert.equal((await c.handle({ action: 'status' })).phase, 'downloading'))
  await c.handle({ action: 'auto', enabled: false })
  await transfer
  assert.deepEqual(readdirSync(target), [])
  assert.equal((await c.handle({ action: 'status' })).auto, false)
})
test('managed feed cannot be redirected, scheduled release and older version do not download', async (t) => {
  const { host, requests, updates, target } = setup(t, fixture({ starts: Date.now() + 3600000 }))
  writeFileSync(host.bundled, JSON.stringify(updates.source))
  const c = new Updates(host)
  const first = await c.handle({ action: 'reset' })
  assert.equal(first.managed, true)
  assert.equal(first.auto, true)
  assert.equal((await c.handle({ action: 'auto', enabled: true })).phase, 'scheduled')
  await c.handle({ action: 'check', url: 'https://localhost.invalid/override' })
  assert.deepEqual(requests, [updates.source.url, updates.source.url])
  const newerApp = new Updates({ ...host, current: '10.0.0' })
  assert.equal((await newerApp.handle({ action: 'check' })).phase, 'latest')
  assert.ok(!existsSync(target))
})

test('only a source with a publisher key follows redirects, and only over HTTPS', async (t) => {
  const original = globalThis.fetch
  t.after(() => void (globalThis.fetch = original))
  const seen: string[] = []
  const answer = (steps: Record<string, string>) => {
    seen.length = 0
    globalThis.fetch = async (url, init) => {
      seen.push(String(url))
      const location = steps[String(url)]
      if (location && init?.redirect === 'error') throw TypeError('redirect')
      return location ? new Response(null, { status: 302, headers: { location } }) : new Response('file')
    }
  }
  const start = 'https://example.org/latest'
  const load = (follow: boolean) => get(start, new AbortController().signal, 1000, follow)
  answer({ [start]: '/v2', 'https://example.org/v2': 'https://localhost.invalid/x?part=1' })
  assert.equal(await new Response(await load(true)).text(), 'file')
  assert.deepEqual(seen, [start, 'https://example.org/v2', 'https://localhost.invalid/x?part=1'])
  await assert.rejects(load(false))
  assert.equal(seen.length, 4)
  const credentials = new URL('https://example.org/x')
  credentials.username = 'user'
  for (const target of ['http://example.org/x', 'file:///etc/hosts', credentials.href, start]) {
    answer({ [start]: target })
    await assert.rejects(load(true), /Redirect/)
  }
})
test('a build with its own publisher updates by default, and a saved choice is kept', async (t) => {
  const { host, requests, updates, target } = setup(t)
  writeFileSync(host.bundled, JSON.stringify(updates.source))
  const c = new Updates(host)
  t.after(() => c.stop())
  c.start()
  await t.waitFor(async () => assert.equal((await c.handle({ action: 'status' })).phase, 'ready'))
  assert.equal(readdirSync(target).length, 1)
  assert.equal((await c.handle({ action: 'auto', enabled: false })).auto, false)
  const before = requests.length
  const reopened = new Updates(host)
  t.after(() => reopened.stop())
  reopened.start()
  assert.equal((await reopened.handle({ action: 'status' })).auto, false)
  assert.equal(requests.length, before)
})
test('the replacement helper starts exactly once, whichever part of the app stops first', async (t) => {
  const { controller } = setup(t)
  let launched = 0
  Object.assign(controller, {
    pending: { launch: async () => void launched++, cancel: async () => assert.fail('unexpected cancel') }
  })
  await Promise.all([controller.afterClose(), controller.afterClose()])
  controller.stop()
  await controller.afterClose()
  assert.equal(launched, 1)
})
