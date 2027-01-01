import { existsSync } from 'node:fs'
import { chmod, copyFile, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { readChromium, type Branch } from '../../core/browser/branch'
import type { FoundBrowser } from '../../shared/browser'

/** Browsers that keep their things the way Chrome does, and where. */
const kinds = {
  chrome: ['Google Chrome', 'Google/Chrome', 'Google/Chrome/User Data', 'google-chrome'],
  edge: ['Microsoft Edge', 'Microsoft Edge', 'Microsoft/Edge/User Data', 'microsoft-edge'],
  brave: [
    'Brave',
    'BraveSoftware/Brave-Browser',
    'BraveSoftware/Brave-Browser/User Data',
    'BraveSoftware/Brave-Browser'
  ],
  arc: ['Arc', 'Arc/User Data', '', ''],
  vivaldi: ['Vivaldi', 'Vivaldi', 'Vivaldi/User Data', 'vivaldi'],
  chromium: ['Chromium', 'Chromium', 'Chromium/User Data', 'chromium']
} as const
export type BrowserKind = keyof typeof kinds

export function folderOf(kind: BrowserKind, home = homedir(), system: string = process.platform) {
  const [, mac, windows, linux] = kinds[kind]
  if (system === 'darwin') return mac && path.join(home, 'Library/Application Support', mac)
  if (system === 'win32') return windows && path.join(home, 'AppData/Local', windows)
  return linux && path.join(home, '.config', linux)
}
/** Elsewhere the key is bound to the other browser itself. That is a protection, so nothing goes around it. */
export const opens = (system: string = process.platform) => system === 'darwin'
const json = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, 'utf8'))

/** Only called once the person asks for it. Nothing but the names of the profiles is read. */
export async function findBrowsers(home?: string, system?: string): Promise<FoundBrowser[]> {
  const found: FoundBrowser[] = []
  for (const kind of Object.keys(kinds) as BrowserKind[]) {
    const folder = folderOf(kind, home, system)
    if (!folder || !existsSync(folder)) continue
    const state = (await json(path.join(folder, 'Local State')).catch(() => undefined)) as
      { profile?: { info_cache?: Record<string, { name?: unknown }> } } | undefined
    const known = Object.entries(state?.profile?.info_cache ?? {})
    for (const [dir, info] of known.length ? known : ([['Default', {}]] as const)) {
      // The name of a folder comes from a file and must not lead anywhere else.
      if (!/^[\w -]{1,60}$/.test(dir)) continue
      const has = (file: string) => existsSync(path.join(folder, dir, file))
      if (!has('Preferences') && !has('Bookmarks') && !has('History')) continue
      const name = 'name' in info && typeof info.name === 'string' ? info.name.slice(0, 80) : ''
      found.push({ id: kind + ':' + dir, browser: kinds[kind][0], name, opens: opens(system) })
    }
  }
  return found.slice(0, 40)
}
export function profileOf(id: string, home?: string, system?: string) {
  const [kind, dir] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)]
  if (!Object.hasOwn(kinds, kind) || !/^[\w -]{1,60}$/.test(dir)) throw Error('Unknown browser')
  const folder = folderOf(kind as BrowserKind, home, system)
  if (!folder) throw Error('Unknown browser')
  return { kind: kind as BrowserKind, folder: path.join(folder, dir) }
}

/** Works on a copy, because the other browser may be writing. The copy is gone before this returns. */
export async function copied<T>(file: string, work: (db: DatabaseSync) => T): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'shikaki-bring-'))
  try {
    await chmod(dir, 0o700)
    const copy = path.join(dir, 'copy')
    for (let round = 0; ; round++) {
      const before = await stat(file)
      await copyFile(file, copy)
      for (const end of ['-wal', '-journal'])
        if (existsSync(file + end)) await copyFile(file + end, copy + end).catch(() => undefined)
      const after = await stat(file)
      let db: DatabaseSync | undefined
      try {
        if (before.mtimeMs !== after.mtimeMs || before.size !== after.size) throw Error('Busy')
        db = new DatabaseSync(copy)
        return work(db)
      } catch (e) {
        // Copied in the middle of a change, so it is copied once more.
        if (round >= 3) throw e
        await new Promise((ok) => setTimeout(ok, 200))
      } finally {
        db?.close()
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
export async function bookmarksOf(folder: string): Promise<Branch[]> {
  const file = path.join(folder, 'Bookmarks')
  return existsSync(file) ? readChromium(await json(file)) : []
}
/** Chrome counts microseconds from 1601. */
export const chromeTime = (value: number) => value / 1000 - 11644473600000
export type PastVisit = { url: string; title: string; typed: number; at: number }
export async function historyOf(folder: string, since: number): Promise<PastVisit[]> {
  const file = path.join(folder, 'History')
  if (!existsSync(file)) return []
  return copied(file, (db) =>
    db
      .prepare(
        `select u.url,u.title,case when v.id=(select max(id) from visits where url=u.id) then min(u.typed_count,20) else 0 end as typed,cast(v.visit_time/1000 as real) as at
 from visits v join urls u on u.id=v.url where u.hidden=0 and v.visit_time>? order by v.visit_time desc limit 20000`
      )
      .all(BigInt(Math.round((since + 11644473600000) * 1000)))
      .map((x) => ({
        url: String(x.url),
        title: String(x.title ?? ''),
        typed: Number(x.typed),
        at: Math.round(Number(x.at) - 11644473600000)
      }))
      .reverse()
  )
}
