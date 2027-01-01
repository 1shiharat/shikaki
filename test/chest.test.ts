const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const child = require('node:child_process') as typeof import('node:child_process')
const { cookiesOf, keyFor, keyFrom, loginsOf, owned, sitesOf, unlock } =
  require('../dist/main/browser/chest.js') as typeof import('../main/browser/chest')
const { sampleBrowser, sampleSecret } = require('./sampleBrowser.ts') as {
  sampleBrowser: (root: string, now: number) => { folder: string; close: () => void }
  sampleSecret: string
}
function begin(t: import('node:test').TestContext) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'chest-'))
  const sample = sampleBrowser(home, Date.now())
  t.after(() => {
    sample.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  return { folder: sample.folder, key: keyFrom(sampleSecret) }
}

test('passwords of another browser are read with its key, and nothing else', async (t) => {
  const { folder, key } = begin(t)
  const { list, shut, left } = await loginsOf(folder, key)
  assert.deepEqual(list, [
    { site: 'https://bank.example.com', user: 'mika@example.com', password: 'right-chrome 札幌' },
    { site: 'https://bank.example.com', user: 'guard', password: 'door', realm: 'Staff' }
  ])
  // One is locked in the newer way, and one belongs to a site without protection.
  assert.deepEqual([shut, left], [1, 1])
  const wrong = await loginsOf(folder, keyFrom('another'))
  assert.ok(!wrong.list.some((x) => x.password.includes('right')))
  assert.equal(unlock(key, Buffer.from('plain text that is long enough')), undefined)
  assert.equal(unlock(key, null), undefined)
})
test('of the sign-ins only those that still work and belong to their own site come along', async (t) => {
  const { folder, key } = begin(t)
  const { list, shut } = await cookiesOf(folder, key)
  assert.deepEqual(
    list.map((x) => [x.site, x.set.value, x.set.domain, !!x.set.expirationDate]),
    [
      ['example.com', 'one', '.bank.example.com', false],
      ['example.co.jp', 'two', undefined, true],
      ['example.net', '1', undefined, false]
    ]
  )
  assert.equal(shut, 1, 'a value that was moved to another host')
  assert.equal(list[0].set.url, 'https://bank.example.com/')
  assert.deepEqual([list[0].set.httpOnly, list[0].set.sameSite], [true, 'lax'])
  // Those that only count visitors are no sign-in.
  assert.deepEqual(sitesOf(list), ['example.com', 'example.co.jp'])
  assert.deepEqual(['a.b.example.com', '.example.or.jp', 'localhost', '10.0.0.2', 'x.io'].map(owned), [
    'example.com',
    'example.or.jp',
    'localhost',
    '10.0.0.2',
    'x.io'
  ])
})
test(
  'the key is asked for by its name, and a no is told apart',
  { skip: process.platform !== 'darwin' },
  async (t) => {
    const asked: string[][] = []
    let reply: [({ code: number } & Error) | null, string] = [null, sampleSecret + '\n']
    t.mock.method(child, 'execFile', ((
      file: string,
      args: string[],
      _: object,
      done: (...x: unknown[]) => void
    ) => {
      asked.push([file, ...args])
      done(...reply)
    }) as never)
    assert.deepEqual(await keyFor('brave'), keyFrom(sampleSecret))
    assert.deepEqual(asked[0].slice(-4), ['-s', 'Brave Safe Storage', '-a', 'Brave'])
    reply = [Object.assign(Error('x'), { code: 44 }), '']
    await assert.rejects(keyFor('chrome'), /NoKey/)
    reply = [Object.assign(Error('x'), { code: 128 }), '']
    await assert.rejects(keyFor('chrome'), /Refused/)
  }
)
