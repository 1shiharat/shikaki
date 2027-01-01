import { app, dialog, session } from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { inputs, type Payload } from '../../shared/ipc'
import type { Events } from '../../shared/model'
import { ideasFrom } from '../../core/browser/address'
import { askable } from '../../core/browser/suggest'
import { countBranches, readBookmarks, writeBookmarks, type Branch } from '../../core/browser/branch'
import { readLogins } from '../../core/browser/logins'
import type { Belonging, Brought, Mark } from '../../shared/browser'
import { bookmarksOf, findBrowsers, historyOf, profileOf } from './bring'
import { cookiesOf, keyFor, loginsOf, sitesOf, type Cookie, type Opened } from './chest'
import type { Library } from './library'
import type { Vault } from './vault'

const REMEMBERED = 300000
const HELD = 600000
const MAX_FILE = 64 * 1024 * 1024
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300)
/** What the search service proposes. Only asked when the person has turned it on, and only about words. */
function ideas() {
  const known = new Map<string, { at: number; list: string[] }>()
  return async ({ typed, engine }: Payload<'ideas'>): Promise<string[]> => {
    if (!askable(typed)) return []
    const url = ideasFrom(engine, typed.trim())
    const old = known.get(url)
    if (old && Date.now() - old.at < REMEMBERED) return old.list
    try {
      // A place of its own that is never written down, so no cookie tells who asks.
      const reply = await session.fromPartition('ideas').fetch(url, {
        credentials: 'omit',
        signal: AbortSignal.timeout(1500)
      })
      const data: unknown = reply.ok ? await reply.json() : undefined
      const found: unknown = Array.isArray(data) ? data[1] : undefined
      const list = (Array.isArray(found) ? found : [])
        .filter((x) => typeof x === 'string')
        .map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 200))
        .filter(Boolean)
        .slice(0, 8)
      known.set(url, { at: Date.now(), list })
      for (const key of known.keys()) if (known.size > 100) known.delete(key)
      return list
    } catch {
      return []
    }
  }
}
/** What the window may do with the history and the bookmarks. */
export function shelf(
  win: Electron.BrowserWindow,
  books: Library,
  events: Events,
  passwords: { vault: Vault; read: (file: string) => void; changed: () => void }
) {
  const treeOf = (marks: Mark[], parent: number): Branch[] =>
    marks
      .filter((x) => x.parent === parent)
      .map(({ id, title, url }) => (url ? { title, url } : { title, inside: treeOf(marks, id) }))
  function keep(tree: Branch[], result: Brought) {
    const { added, full } = books.bring(tree, 0)
    if (full) result.full = true
    events('marks', books.marks())
    return added
  }
  /** Whether passwords can be kept here at all, before another program is asked for its key. */
  function ready() {
    const trouble = passwords.vault.trouble()
    if (trouble) throw Error(trouble === 'NoKey' ? 'NoStore' : 'Locked')
  }
  /** Sign-ins that were read and wait for the choice of the person. They are never written down here. */
  let held: Cookie[] = []
  let letGo: NodeJS.Timeout | undefined
  function hold(cookies: Cookie[]) {
    held = cookies
    clearTimeout(letGo)
    if (cookies.length) letGo = setTimeout(() => (held = []), HELD).unref()
  }
  return {
    pastPages: [inputs.pastPages, (p: Payload<'pastPages'>) => books.visits(p)] as const,
    forgetHistory: [inputs.forgetHistory, (p: Payload<'forgetHistory'>) => books.forget(p)] as const,
    places: [inputs.places, (p: Payload<'places'>) => books.places(p.typed)] as const,
    often: [inputs.often, () => books.often()] as const,
    siteIcons: [
      inputs.siteIcons,
      (p: Payload<'siteIcons'>) =>
        Object.fromEntries(p.sites.flatMap((x) => (books.icon(x) ? [[x, books.icon(x)!]] : [])))
    ] as const,
    ideas: [inputs.ideas, ideas()] as const,
    marks: [inputs.marks, () => books.marks()] as const,
    mark: [
      inputs.mark,
      (p: Payload<'mark'>) => {
        const id = books.change(p)
        events('marks', books.marks())
        return id
      }
    ] as const,
    findBrowsers: [inputs.findBrowsers, () => findBrowsers()] as const,
    bring: [
      inputs.bring,
      async ({ from, what }: Payload<'bring'>): Promise<Brought> => {
        const { kind: browser, folder } = profileOf(from)
        const result: Brought = {}
        const each = async (kind: Belonging, work: () => Promise<number>) => {
          if (!what.includes(kind)) return
          try {
            result[kind] = await work()
          } catch (e) {
            result.failed = { ...result.failed, [kind]: reason(e) }
          }
        }
        await each('marks', async () => keep(await bookmarksOf(folder), result))
        await each('past', async () => books.remember(await historyOf(folder, books.since())))
        // Asked for once, although it opens both.
        let key: Promise<Buffer> | undefined
        const keyNow = () => (key ??= keyFor(browser))
        const readable = <T>({ list, shut }: Opened<T>) => {
          if (shut && !list.length) throw Error('Unreadable')
          if (shut) result.shut = (result.shut ?? 0) + shut
          return list
        }
        await each('logins', async () => {
          ready()
          const found = await loginsOf(folder, await keyNow())
          const { added, full, left } = passwords.vault.bring(readable(found))
          if (full) result.full = true
          result.left = left + (found.left ?? 0)
          passwords.changed()
          return added
        })
        await each('signIns', async () => {
          const cookies = readable(await cookiesOf(folder, await keyNow()))
          result.sites = sitesOf(cookies)
          hold(cookies)
          return 0
        })
        return result
      }
    ] as const,
    bringSignIns: [
      inputs.bringSignIns,
      async ({ sites }: Payload<'bringSignIns'>) => {
        const wanted = new Set(sites)
        const cookies = held.filter((x) => wanted.has(x.site))
        hold([])
        // Only for the pages of the person. Agents keep signing in on their own.
        const jar = session.fromPartition('persist:web').cookies
        const done = new Set<string>()
        for (const { site, set } of cookies)
          await jar.set(set).then(
            () => done.add(site),
            () => undefined
          )
        await jar.flushStore()
        return done.size
      }
    ] as const,
    bringFile: [
      inputs.bringFile,
      async (): Promise<Brought | null> => {
        const { filePaths, canceled } = await dialog.showOpenDialog(win, {
          defaultPath: app.getPath('downloads'),
          properties: ['openFile'],
          filters: [{ name: 'HTML / CSV', extensions: ['html', 'htm', 'csv'] }]
        })
        if (canceled || !filePaths[0]) return null
        if ((await stat(filePaths[0])).size > MAX_FILE) throw Error('Too large')
        const result: Brought = {}
        const text = await readFile(filePaths[0], 'utf8')
        const written = readLogins(text)
        if (written) {
          try {
            ready()
          } catch (e) {
            return { failed: { logins: reason(e) } }
          }
          const { added, full, left } = passwords.vault.bring(written.list)
          passwords.read(filePaths[0])
          passwords.changed()
          return { logins: added, open: true, left: left + written.skipped, ...(full && { full }) }
        }
        if (/\.csv$/i.test(filePaths[0])) return { failed: { logins: 'empty' } }
        const tree = readBookmarks(text)
        if (!countBranches(tree)) return { failed: { marks: 'empty' } }
        result.marks = keep(tree, result)
        return result
      }
    ] as const,
    saveMarks: [
      inputs.saveMarks,
      async () => {
        const { filePath, canceled } = await dialog.showSaveDialog(win, {
          defaultPath: path.join(app.getPath('downloads'), 'bookmarks.html'),
          filters: [{ name: 'HTML', extensions: ['html'] }]
        })
        if (canceled || !filePath) return false
        await writeFile(filePath, writeBookmarks(treeOf(books.marks(), 0), 'Bookmarks'))
        return true
      }
    ] as const
  }
}
