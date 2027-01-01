const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { guarded, readLogins, rowsOf, siteOf, writeLogins } =
  require('../dist/core/browser/logins.js') as typeof import('../core/browser/logins')
const { vault } = require('../dist/main/browser/vault.js') as typeof import('../main/browser/vault')

const bank = 'https://bank.example.com'
/** Stands in for the key store of the system. */
function keeper() {
  const state = { key: 7, ready: true }
  const turn = (data: Buffer) => Buffer.from(data.map((x) => x ^ state.key))
  return {
    state,
    ready: () => state.ready,
    lock: (text: string) => turn(Buffer.from('ok' + text)),
    unlock: (data: Buffer) => {
      const text = turn(data).toString()
      if (!text.startsWith('ok')) throw Error('wrong key')
      return text.slice(2)
    }
  }
}
function begin() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-'))
  const file = path.join(home, 'logins')
  const keys = keeper()
  return { file, keys, open: () => vault(file, keys), end: () => fs.rmSync(home, { recursive: true }) }
}

test('passwords are only for pages that nobody can change on their way', () => {
  for (const site of [bank, 'http://localhost:3000', 'http://127.0.0.1:8080', 'https://localhost'])
    assert.ok(guarded(site), site)
  for (const site of ['http://bank.example.com', 'http://localhost.example.com', '', 'file://x', bank + '/a'])
    assert.ok(!guarded(site), site)
  assert.equal(siteOf(bank + '/a?b#c'), bank)
  assert.equal(siteOf('about:blank'), '')
  assert.equal(siteOf('nothing'), '')
})
test('a list in text is read with its quotes, and written so that it reads the same', () => {
  assert.deepEqual(rowsOf('\uFEFFa,"b ""c"", d"\r\n"two\nlines",\r\n\r\nx,y'), [
    ['a', 'b "c", d'],
    ['two\nlines', ''],
    ['x', 'y']
  ])
  const list = [
    { site: bank, user: 'mika', password: 'a,"b"\n c ' },
    { site: 'https://' + 'x.example.org:8443', user: '', password: '=1+1' }
  ]
  assert.deepEqual(readLogins(writeLogins(list))?.list, list)
  const others = readLogins(
    'folder,name,login_uri,login_username,login_password\n' +
      ',Bank,bank.example.com,mika,one\n,Open,http://plain.example.com,mika,two\n,App,android://x@y/,mika,three\n,Empty,https://e.example.com,mika,\n'
  )
  assert.deepEqual(others, { list: [{ site: bank, user: 'mika', password: 'one' }], skipped: 3 })
  assert.equal(readLogins('<!DOCTYPE NETSCAPE-Bookmark-file-1>'), undefined)
  assert.equal(readLogins('name,url\na,b'), undefined)
})
test('the file is locked, stays after a restart, and gives the list without passwords', () => {
  const at = begin()
  at.open().keep({ site: bank, user: 'mika', password: 'Zanzibar4' })
  const raw = fs.readFileSync(at.file)
  assert.ok(!raw.includes('Zanzibar4') && !raw.includes('mika') && !raw.includes('bank'))
  if (process.platform !== 'win32') assert.equal(fs.statSync(at.file).mode & 0o777, 0o600)
  const safe = at.open()
  assert.ok(!JSON.stringify([safe.list(), safe.of(bank)]).includes('Zanzibar4'))
  assert.equal(safe.open(safe.of(bank)[0].id).password, 'Zanzibar4')
  assert.throws(() => safe.keep({ site: 'http://bank.example.com', user: 'a', password: 'b' }))
  at.end()
})
test('only news is asked about', () => {
  const at = begin()
  const safe = at.open()
  const login = { site: bank, user: 'mika', password: 'one' }
  assert.equal(safe.news(login), 'new')
  safe.keep(login)
  assert.equal(safe.news(login), undefined)
  assert.equal(safe.news({ ...login, user: '' }), undefined)
  assert.equal(safe.news({ ...login, password: 'two' }), 'changed')
  assert.equal(safe.news({ ...login, user: 'noa' }), 'new')
  assert.equal(safe.news({ ...login, site: 'http://bank.example.com' }), undefined)
  // The door of a server is another place than the form on its pages.
  assert.equal(safe.news({ ...login, realm: 'Staff' }), 'new')
  assert.equal(safe.of(bank, 'Staff').length, 0)
  safe.keep({ ...login, password: 'two' })
  assert.equal(safe.list().length, 1)
  assert.equal(safe.open(1).password, 'two')
  safe.ask(bank, true)
  assert.equal(safe.news({ ...login, user: 'noa' }), undefined)
  safe.ask(bank, false)
  safe.turn(true)
  assert.equal(at.open().news({ ...login, user: 'noa' }), undefined)
  at.end()
})
test('the one that was used last comes first, and a removal can be undone', () => {
  const at = begin()
  const safe = at.open()
  for (const user of ['mika', 'noa']) safe.keep({ site: bank, user, password: user + '1' })
  const mika = safe.list().find((x) => x.user === 'mika')!
  safe.used(mika.id)
  assert.equal(safe.of(bank)[0].user, 'mika')
  assert.throws(() => safe.change(mika.id, { user: 'noa' }), /Twice/)
  safe.change(mika.id, { user: 'mika.h' })
  assert.equal(safe.open(mika.id).password, 'mika1')
  safe.remove(mika.id)
  assert.equal(at.open().list().length, 1)
  safe.back()
  safe.back()
  assert.equal(at.open().list().length, 2)
  const { added, left } = safe.bring([
    { site: bank, user: 'mika.h', password: 'mika1' },
    { site: bank, user: 'noa', password: 'older' },
    { site: bank, user: 'rin', password: 'r' },
    { site: bank, user: 'rin', password: 'twice' }
  ])
  // One was the same, one is here with another password, and one came twice.
  assert.deepEqual([added, left], [1, 2])
  assert.equal(safe.open(safe.of(bank).find((x) => x.user === 'noa')!.id).password, 'noa1')
  at.end()
})
test('a file that does not open is left alone until the person gives it up', () => {
  const at = begin()
  at.open().keep({ site: bank, user: 'mika', password: 'one' })
  const before = fs.readFileSync(at.file)
  at.keys.state.key = 9
  const safe = at.open()
  assert.equal(safe.trouble(), 'Locked')
  assert.throws(() => safe.keep({ site: bank, user: 'noa', password: 'two' }), /Locked/)
  assert.deepEqual(fs.readFileSync(at.file), before)
  at.keys.state.ready = false
  assert.equal(at.open().trouble(), 'NoKey')
  // Once the key is back everything is there again.
  Object.assign(at.keys.state, { key: 7, ready: true })
  assert.equal(safe.trouble(), undefined)
  assert.equal(safe.list().length, 1)
  safe.clear()
  assert.deepEqual([safe.list(), fs.existsSync(at.file)], [[], false])
  at.end()
})
