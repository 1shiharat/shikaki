const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite')

const crypto = require('node:crypto') as typeof import('node:crypto')

/** Stands in for the key in the keychain of the system, which no test ever asks for. */
const sampleSecret = 'made up for this test'
const key = crypto.pbkdf2Sync(sampleSecret, 'saltysalt', 1003, 16, 'sha1')
function lock(text: string, host = '') {
  const cipher = crypto.createCipheriv('aes-128-cbc', key, Buffer.alloc(16, ' '))
  const front = host ? crypto.createHash('sha256').update(host).digest() : Buffer.alloc(0)
  return Buffer.concat([
    Buffer.from('v10'),
    cipher.update(Buffer.concat([front, Buffer.from(text)])),
    cipher.final()
  ])
}
type Sample = { host: string; name: string; value: string; more?: Record<string, unknown> }
const time = (at: number) => BigInt(Math.round((at + 11644473600000) * 1000))
/** What another browser leaves on a computer, made up from nothing. No real profile is ever read. */
function sampleBrowser(root: string, now: number, extra: { bank?: string; cookies?: Sample[] } = {}) {
  const folder = path.join(root, 'Default')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(
    path.join(root, 'Local State'),
    JSON.stringify({ profile: { info_cache: { Default: { name: 'Mika' }, '../x': { name: 'Trick' } } } })
  )
  const link = (name: string, url: string) => ({ type: 'url', name, url })
  fs.writeFileSync(
    path.join(folder, 'Bookmarks'),
    JSON.stringify({
      roots: {
        bookmark_bar: {
          type: 'folder',
          children: [
            link('Bread', 'https://bread.example.com/'),
            link('Settings', 'chrome://settings/'),
            { type: 'folder', name: 'Trips', children: [link('Maps', 'https://maps.example.net/')] }
          ]
        },
        other: { type: 'folder', children: [link('Elsewhere', 'https://else.example.org/')] }
      }
    })
  )
  const past = new DatabaseSync(path.join(folder, 'History'))
  past.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE urls(id INTEGER PRIMARY KEY,url TEXT,title TEXT,visit_count INTEGER,typed_count INTEGER,last_visit_time INTEGER,hidden INTEGER);
 CREATE TABLE visits(id INTEGER PRIMARY KEY,url INTEGER,visit_time INTEGER);`)
  const url = past.prepare('insert into urls values(?,?,?,1,?,0,?)')
  url.run(1, 'https://bread.example.com/', 'Bread', 4, 0)
  url.run(2, 'https://maps.example.net/', 'Maps', 0, 0)
  url.run(3, 'https://hidden.example.net/', 'Hidden', 0, 1)
  const visit = past.prepare('insert into visits(url,visit_time) values(?,?)')
  visit.run(1, time(now - 200 * 86400000))
  visit.run(1, time(now - 2 * 86400000))
  visit.run(2, time(now - 3600000))
  visit.run(3, time(now - 1800000))
  visit.run(1, time(now - 60000))
  const book = new DatabaseSync(path.join(folder, 'Login Data'))
  book.exec(`CREATE TABLE logins(origin_url TEXT,signon_realm TEXT,username_value TEXT,password_value BLOB,
 blacklisted_by_user INTEGER,scheme INTEGER,federation_url TEXT,date_last_used INTEGER);`)
  const login = book.prepare('insert into logins values(?,?,?,?,?,?,?,?)')
  const bank = extra.bank ?? 'https://bank.example.com'
  const keep = (
    site: string,
    user: string,
    password: Buffer,
    more: { never?: number; scheme?: number; realm?: string } = {}
  ) =>
    login.run(
      site + '/login',
      site + '/' + (more.realm ?? ''),
      user,
      password,
      more.never ?? 0,
      more.scheme ?? 0,
      '',
      time(now)
    )
  keep(bank, 'mika@example.com', lock('right-chrome 札幌'))
  keep(bank, 'guard', lock('door'), { scheme: 1, realm: 'Staff' })
  keep('https://never.example.com', '', lock(''), { never: 1 })
  keep('http://open.example.com', 'mika', lock('open'))
  keep('https://later.example.com', 'mika', Buffer.concat([Buffer.from('v20'), Buffer.alloc(40, 3)]))
  book.close()
  fs.mkdirSync(path.join(folder, 'Network'))
  const jar = new DatabaseSync(path.join(folder, 'Network', 'Cookies'))
  jar.exec(`CREATE TABLE meta(key TEXT,value TEXT);INSERT INTO meta VALUES('version','24');
 CREATE TABLE cookies(host_key TEXT,top_frame_site_key TEXT,name TEXT,value TEXT,encrypted_value BLOB,path TEXT,
 expires_utc INTEGER,is_secure INTEGER,is_httponly INTEGER,has_expires INTEGER,samesite INTEGER,last_access_utc INTEGER);`)
  const cookies: Sample[] = extra.cookies ?? [
    { host: '.bank.example.com', name: 'sid', value: 'one' },
    { host: 'www.shop.example.co.jp', name: 'sid', value: 'two', more: { expires: now + 86400000 } },
    { host: 'old.example.org', name: 'sid', value: 'gone', more: { expires: now - 1000 } },
    { host: 'frame.example.org', name: 'sid', value: 'inside', more: { within: 'https://bank.example.com' } },
    { host: 'track.example.net', name: 'seen', value: '1', more: { open: true } },
    { host: 'moved.example.net', name: 'sid', value: 'x', more: { front: 'other.example.net' } }
  ]
  const put = jar.prepare('insert into cookies values(?,?,?,?,?,?,?,?,?,?,?,?)')
  cookies.forEach(({ host, name, value, more = {} }, i) =>
    put.run(
      host,
      String(more.within ?? ''),
      name,
      '',
      lock(value, String(more.front ?? host)),
      '/',
      more.expires ? time(Number(more.expires)) : 0,
      1,
      more.open ? 0 : 1,
      more.expires ? 1 : 0,
      1,
      time(now - i * 1000)
    )
  )
  jar.close()
  return { folder, close: () => past.close() }
}
module.exports = { sampleBrowser, sampleSecret }
