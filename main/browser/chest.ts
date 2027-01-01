import { execFile } from 'node:child_process'
import { createDecipheriv, createHash, pbkdf2Sync } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { guarded, siteOf, type Written } from '../../core/browser/logins'
import { chromeTime, copied, opens, type BrowserKind } from './bring'

/** The name of the key of each browser in the keychain, and who it belongs to. */
const keys: Record<BrowserKind, [service: string, account: string]> = {
  chrome: ['Chrome Safe Storage', 'Chrome'],
  edge: ['Microsoft Edge Safe Storage', 'Microsoft Edge'],
  brave: ['Brave Safe Storage', 'Brave'],
  arc: ['Arc Safe Storage', 'Arc'],
  vivaldi: ['Vivaldi Safe Storage', 'Vivaldi'],
  chromium: ['Chromium Safe Storage', 'Chromium']
}
/** The system asks the person, in a window of its own, before it gives the key of the other browser away. */
export function keyFor(kind: BrowserKind): Promise<Buffer> {
  if (!opens()) return Promise.reject(Error('Unsupported'))
  const [service, account] = keys[kind]
  return new Promise((resolve, reject) => {
    execFile(
      '/usr/bin/security',
      ['find-generic-password', '-w', '-s', service, '-a', account],
      { timeout: 180000, maxBuffer: 65536 },
      (error, out) => {
        const secret = out.replace(/\r?\n$/, '')
        if (error || !secret) return reject(Error(error?.code === 44 ? 'NoKey' : 'Refused'))
        resolve(keyFrom(secret))
      }
    )
  })
}
export const keyFrom = (secret: string) => pbkdf2Sync(secret, 'saltysalt', 1003, 16, 'sha1')

/** Newer ways of locking are left alone and count as not readable. */
export function unlock(key: Buffer, data: unknown): Buffer | undefined {
  if (!(data instanceof Uint8Array) || data.length < 19) return
  const bytes = Buffer.from(data)
  if (bytes.toString('latin1', 0, 3) !== 'v10') return
  try {
    const cipher = createDecipheriv('aes-128-cbc', key, Buffer.alloc(16, ' '))
    return Buffer.concat([cipher.update(bytes.subarray(3)), cipher.final()])
  } catch {
    return
  }
}
/** Browsers differ in their columns, so those that are missing are read as nothing. */
function rows(db: DatabaseSync, table: string, wanted: string[]) {
  const has = new Set(
    db
      .prepare('select name from pragma_table_info(?)')
      .all(table)
      .map((x) => String(x.name))
  )
  if (!has.size) return []
  const list = wanted.map((x) => (has.has(x) ? `"${x}"` : `null as "${x}"`)).join(',')
  const read = db.prepare(`select ${list} from "${table}"`)
  // Times of Chrome are larger than the numbers of this language.
  read.setReadBigInts(true)
  return read.all()
}
const number = (x: unknown) => (typeof x === 'bigint' || typeof x === 'number' ? Number(x) : 0)
const text = (x: unknown) => (typeof x === 'string' ? x : '')

/** Everything that was there, how much of it could not be opened, and how much has no place here. */
export type Opened<T> = { list: T[]; shut: number; left?: number }
export async function loginsOf(folder: string, key: Buffer): Promise<Opened<Written & { realm?: string }>> {
  const found = new Map<string, Written & { realm?: string; at: number }>()
  let shut = 0
  let left = 0
  for (const name of ['Login Data', 'Login Data For Account']) {
    const file = path.join(folder, name)
    if (!existsSync(file)) continue
    const lines = await copied(file, (db) =>
      rows(db, 'logins', [
        'origin_url',
        'signon_realm',
        'username_value',
        'password_value',
        'blacklisted_by_user',
        'scheme',
        'federation_url',
        'date_last_used'
      ])
    )
    for (const line of lines) {
      if (number(line.blacklisted_by_user) || text(line.federation_url)) continue
      const site = siteOf(text(line.origin_url) || text(line.signon_realm))
      const scheme = number(line.scheme)
      if (!site || !guarded(site) || scheme > 1) {
        left++
        continue
      }
      const password = unlock(key, line.password_value)?.toString('utf8')
      if (password === undefined) shut++
      if (!password) continue
      const user = text(line.username_value).slice(0, 500)
      const realm =
        scheme === 1 ? text(line.signon_realm).slice(site.length + 1, site.length + 201) : undefined
      const at = number(line.date_last_used)
      const id = JSON.stringify([site, user, realm])
      if ((found.get(id)?.at ?? -1) >= at) continue
      found.set(id, { site, user, password, at, ...(realm !== undefined && { realm }) })
    }
  }
  return { list: [...found.values()].map(({ at: _, ...login }) => login), shut, left }
}

export type Cookie = {
  /** What the person knows it by. */
  site: string
  used: number
  secret: boolean
  set: Electron.CookiesSetDetails
}
/** The part of a name that somebody owns. Only for putting lines together, never for a decision. */
export function owned(host: string) {
  const parts = host.replace(/^\./, '').split('.')
  if (parts.length < 3 || /^[\d.]+$/.test(host)) return parts.join('.')
  const double =
    parts.at(-1)!.length === 2 && /^(?:com?|net?|org?|ac|go|gov|edu|gob|ed|lg|gr|ad)$/.test(parts.at(-2)!)
  return parts.slice(double ? -3 : -2).join('.')
}
export async function cookiesOf(folder: string, key: Buffer, now = Date.now()): Promise<Opened<Cookie>> {
  const file = ['Network/Cookies', 'Cookies'].map((x) => path.join(folder, x)).find((x) => existsSync(x))
  if (!file) return { list: [], shut: 0 }
  const { lines, version } = await copied(file, (db) => ({
    version: versionOf(db),
    lines: rows(db, 'cookies', [
      'host_key',
      'top_frame_site_key',
      'name',
      'value',
      'encrypted_value',
      'path',
      'expires_utc',
      'is_secure',
      'is_httponly',
      'has_expires',
      'samesite',
      'last_access_utc'
    ])
  }))
  const list: Cookie[] = []
  let shut = 0
  for (const line of lines) {
    const host = text(line.host_key)
    const bare = host.replace(/^\./, '')
    // Those that belong to a site inside of another one cannot be moved.
    if (!bare || text(line.top_frame_site_key)) continue
    const expires = number(line.has_expires) ? chromeTime(number(line.expires_utc)) : 0
    if (expires && expires <= now) continue
    let value: string | undefined = text(line.value)
    if (!value) {
      const data = unlock(key, line.encrypted_value)
      // Later versions put the name of the host in front, so that a value cannot be moved to another one.
      const bound = version >= 24
      const right = !bound || data?.subarray(0, 32).equals(createHash('sha256').update(host).digest())
      value = data && right ? data.subarray(bound ? 32 : 0).toString('utf8') : undefined
    }
    if (value === undefined) {
      shut++
      continue
    }
    const secure = !!number(line.is_secure)
    const same = line.samesite === null ? -1 : number(line.samesite)
    const place = text(line.path) || '/'
    list.push({
      site: owned(bare),
      used: chromeTime(number(line.last_access_utc)),
      secret: !!number(line.is_httponly),
      set: {
        url: (secure ? 'https://' : 'http://') + bare + place,
        name: text(line.name),
        value,
        path: place,
        secure,
        httpOnly: !!number(line.is_httponly),
        sameSite: same === 0 ? 'no_restriction' : same === 1 ? 'lax' : same === 2 ? 'strict' : 'unspecified',
        ...(host.startsWith('.') && { domain: host }),
        ...(expires && { expirationDate: expires / 1000 })
      }
    })
  }
  return { list, shut }
}
/** The table holds its numbers as words. */
const versionOf = (db: DatabaseSync) =>
  Number(
    rows(db, 'meta', ['key', 'value'])
      .filter((x) => x.key === 'version')
      .map((x) => String(x.value))[0] ?? 0
  )

/** Sites where somebody seems to be signed in, those used last first. */
export function sitesOf(cookies: Cookie[]) {
  const sites = new Map<string, number>()
  for (const x of cookies) if (x.secret) sites.set(x.site, Math.max(sites.get(x.site) ?? 0, x.used))
  return [...sites]
    .sort((a, b) => b[1] - a[1])
    .map(([site]) => site)
    .slice(0, 1000)
}
