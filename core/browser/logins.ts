import { local, openable } from './address'

/** What another program wrote down about one way in. */
export type Written = { site: string; user: string; password: string }

/** A password is only kept for, and typed into, a page nobody can change on its way here. */
export const guarded = (site: string) => /^https:\/\/[^/]+$/.test(site) || (openable(site) && local(site))

/** The rows of a table in text. Quotes may hold commas, lines and doubled quotes. */
export function rowsOf(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const source = text.replace(/^\uFEFF/, '')
  const end = () => {
    row.push(cell)
    cell = ''
  }
  const line = () => {
    end()
    if (row.length > 1 || row[0]) rows.push(row)
    row = []
  }
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (source[i + 1] === '"') cell += source[++i]
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === ',') end()
    else if (c === '\n') line()
    else if (c !== '\r' || source[i + 1] !== '\n') cell += c
  }
  if (cell || row.length) line()
  return rows
}
// Browsers and password managers call the same three columns differently.
const columns = {
  url: ['url', 'login_uri', 'website', 'websiteurl', 'loginurl', 'web site', 'origin'],
  user: ['username', 'login_username', 'login', 'user', 'email', 'user name'],
  password: ['password', 'login_password']
}
/** Reads a list of passwords, or nothing when the file is something else. */
export function readLogins(text: string): { list: Written[]; skipped: number } | undefined {
  const [head, ...rows] = rowsOf(text)
  const names = (head ?? []).map((x) => x.trim().toLowerCase())
  const at = (kind: keyof typeof columns) => names.findIndex((x) => columns[kind].includes(x))
  const [url, user, password] = [at('url'), at('user'), at('password')]
  if (url < 0 || user < 0 || password < 0) return
  const list: Written[] = []
  for (const row of rows) {
    const address = (row[url] ?? '').trim()
    const site = siteOf(/^[a-z][\w+.-]*:/i.test(address) ? address : 'https://' + address)
    const written = { site, user: (row[user] ?? '').trim(), password: row[password] ?? '' }
    if (site && guarded(site) && written.password) list.push(written)
  }
  return { list, skipped: rows.length - list.length }
}
export function siteOf(address: string) {
  try {
    const { origin, hostname } = new URL(address)
    return openable(address) && hostname.length < 254 ? origin : ''
  } catch {
    return ''
  }
}
/** Tables run what begins like a formula, but a password has to stay as it is, so nothing is changed. */
export function writeLogins(list: Written[]) {
  const cell = (x: string) => (/[",\r\n]|^\s|\s$/.test(x) ? '"' + x.replaceAll('"', '""') + '"' : x)
  const rows = list.map(({ site, user, password }) =>
    [new URL(site).hostname, site + '/', user, password].map(cell)
  )
  return [['name', 'url', 'username', 'password'], ...rows].map((x) => x.join(',')).join('\r\n') + '\r\n'
}
