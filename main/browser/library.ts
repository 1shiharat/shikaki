import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { existsSync, renameSync } from 'node:fs'
import { bare, favourites, memorable, plain, type Place } from '../../core/browser/suggest'
import { openable, siteName } from '../../core/browser/address'
import type { Branch } from '../../core/browser/branch'
import type { Mark, MarkChange, Visit } from '../../shared/browser'
import type { PastVisit } from './bring'

const DAY = 86400000
const KEPT_DAYS = 90
const MAX_VISITS = 50000
const MAX_MARKS = 10000
const MAX_ICONS = 800
/** Coming back to the same page within this time is one visit, as when a page keeps correcting its address. */
const SAME = 5000

const words = (url: string, title: string) => plain(readable(bare(url)) + '\n' + title).slice(0, 3000)
function readable(url: string) {
  try {
    return decodeURI(url)
  } catch {
    return url
  }
}
const pattern = (word: string) => '%' + word.replace(/[\\%_]/g, '\\$&') + '%'

function connect(file: string) {
  const db = new DatabaseSync(file)
  try {
    // What is deleted is overwritten, because a history that can be dug out again was not deleted.
    db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS places(url TEXT PRIMARY KEY,title TEXT NOT NULL,words TEXT NOT NULL,visits INTEGER NOT NULL,typed INTEGER NOT NULL,last INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS places_last ON places(last);
 CREATE TABLE IF NOT EXISTS visits(id INTEGER PRIMARY KEY,url TEXT NOT NULL,at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS visits_at ON visits(at);
 CREATE INDEX IF NOT EXISTS visits_url ON visits(url);
 CREATE TABLE IF NOT EXISTS marks(id INTEGER PRIMARY KEY AUTOINCREMENT,parent INTEGER NOT NULL,place REAL NOT NULL,title TEXT NOT NULL,url TEXT,words TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS marks_parent ON marks(parent,place);
 CREATE INDEX IF NOT EXISTS marks_url ON marks(url);
 CREATE TABLE IF NOT EXISTS icons(site TEXT PRIMARY KEY,data TEXT NOT NULL,at INTEGER NOT NULL);`)
    return db
  } catch (e) {
    // Windows does not let a file be put aside while it is open.
    db.close()
    throw e
  }
}
type Row = { url: string; title: string; visits: number; typed: number; last: number; kept: string | null }

/** Where the person has been and what they keep. It never leaves this computer. */
export function library(file: string, clock = Date.now) {
  let db: DatabaseSync
  try {
    db = connect(file)
  } catch (e) {
    // SQLITE_CORRUPT and SQLITE_NOTADB. A file that is only busy still belongs to the person.
    if (![11, 26].includes((e as { errcode?: number }).errcode ?? 0) || !existsSync(file)) throw e
    // A damaged file must not keep the browser from opening. It is kept beside the new one.
    for (const end of ['', '-wal', '-shm'])
      if (existsSync(file + end)) renameSync(file + end, `${file}.damaged${end}`)
    db = connect(file)
  }
  const all = <T>(sql: string, ...p: SQLInputValue[]) => db.prepare(sql).all(...p) as T[]
  const get = <T>(sql: string, ...p: SQLInputValue[]) => db.prepare(sql).get(...p) as T | undefined
  const run = (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).run(...p)
  function together<T>(work: () => T): T {
    if (db.isTransaction) return work()
    db.exec('BEGIN IMMEDIATE')
    try {
      const value = work()
      db.exec('COMMIT')
      return value
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }

  // ── Where the person has been ────────────────────────────────────────────────────────

  function expire() {
    const old = clock() - KEPT_DAYS * DAY
    together(() => {
      run('delete from visits where at<?', old)
      run(
        'delete from visits where id in (select id from visits order by at desc limit -1 offset ?)',
        MAX_VISITS
      )
      run('delete from places where last<?', old)
      run('delete from icons where site not in (select site from icons order by at desc limit ?)', MAX_ICONS)
      tidyIcons()
    })
  }
  /** The mark of a site would still tell that somebody was there. */
  function tidyIcons() {
    const named = new Set(
      all<{ url: string }>('select url from places union select url from marks where url is not null').map(
        (x) => siteName(x.url)
      )
    )
    for (const { site } of all<{ site: string }>('select site from icons'))
      if (!named.has(site)) run('delete from icons where site=?', site)
  }
  expire()
  function visited(address: string, title: string, typed = false, at = clock()) {
    const url = memorable(address)
    if (!url) return
    together(() => {
      const known = get<{ last: number }>('select last from places where url=?', url)
      const again = !!known && Math.abs(at - known.last) < SAME
      run(
        `insert into places values(?,?,?,?,?,?) on conflict(url) do update set title=case when excluded.title='' then title else excluded.title end,
 words=case when excluded.title='' then words else excluded.words end,visits=visits+?,typed=typed+excluded.typed,last=max(last,excluded.last)`,
        url,
        title.slice(0, 500),
        words(url, title),
        1,
        typed ? 1 : 0,
        at,
        again ? 0 : 1
      )
      if (!again) run('insert into visits(url,at) values(?,?)', url, at)
    })
  }
  /** Visits of another browser. Bringing them again changes nothing. */
  function remember(list: PastVisit[]) {
    let added = 0
    together(() => {
      for (const { url: address, title, typed, at } of list) {
        const url = memorable(address)
        if (!url || at > clock() || get('select 1 from visits where url=? and at=?', url, at)) continue
        run(
          `insert into places values(?,?,?,1,?,?) on conflict(url) do update set visits=visits+1,typed=typed+excluded.typed,last=max(last,excluded.last)`,
          url,
          title.slice(0, 500),
          words(url, title),
          typed,
          at
        )
        run('insert into visits(url,at) values(?,?)', url, at)
        added++
      }
    })
    return added
  }
  /** The name of a page often arrives after the page. */
  function titled(address: string, title: string) {
    const url = memorable(address)
    if (url && title)
      run('update places set title=?,words=? where url=?', title.slice(0, 500), words(url, title), url)
  }
  function visits({
    query = '',
    before,
    most = 100
  }: {
    query?: string
    before?: { at: number; id: number }
    most?: number
  }) {
    const wanted = plain(query).split(/\s+/).filter(Boolean).slice(0, 8)
    return all<Visit>(
      `select v.id,v.url,p.title,v.at from visits v join places p on p.url=v.url where (v.at,v.id)<(?,?)${wanted
        .map(() => " and p.words like ? escape '\\'")
        .join('')} order by v.at desc,v.id desc limit ?`,
      before?.at ?? Number.MAX_SAFE_INTEGER,
      before?.id ?? Number.MAX_SAFE_INTEGER,
      ...wanted.map(pattern),
      most
    )
  }
  /** Takes one address, a time or everything out of the past. */
  function forget(what: { url: string } | { since: number }) {
    together(() => {
      if ('url' in what) {
        run('delete from visits where url=?', what.url)
        run('delete from places where url=?', what.url)
        return tidyIcons()
      }
      run('delete from visits where at>=?', what.since)
      run('delete from places where url not in (select url from visits)')
      run(
        'update places set visits=(select count(*) from visits where url=places.url),typed=case when last>=? then 0 else typed end,last=(select max(at) from visits where url=places.url)',
        what.since
      )
      tidyIcons()
    })
    // Copies in the log would outlive what was deleted.
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }

  // ── What the person keeps ────────────────────────────────────────────────────────────

  const markOf = ({ id, parent, title, url }: Mark) => ({ id, parent, title, url: url ?? undefined })
  const marks = (): Mark[] =>
    all<Mark>('select id,parent,title,url from marks order by parent,place,id').map(markOf)
  const last = (parent: number) =>
    get<{ place: number | null }>('select max(place) as place from marks where parent=?', parent)?.place ?? 0
  const isFolder = (id: number) => !id || !!get('select 1 from marks where id=? and url is null', id)
  const count = () => get<{ n: number }>('select count(*) as n from marks')?.n ?? 0
  function add(parent: number, title: string, url?: string) {
    if (url !== undefined && !openable(url)) throw Error('Address')
    if (!isFolder(parent)) throw Error('Folder')
    if (count() >= MAX_MARKS) throw Error('Full')
    return Number(
      run(
        'insert into marks(parent,place,title,url,words,created) values(?,?,?,?,?,?)',
        parent,
        last(parent) + 1,
        title.slice(0, 500),
        url ?? null,
        words(url ?? '', title),
        clock()
      ).lastInsertRowid
    )
  }
  /** A folder with everything in it. */
  const within = (id: number) =>
    all<{ id: number }>(
      'with recursive inside(id) as (select ? union select m.id from marks m join inside i on m.parent=i.id) select id from inside',
      id
    ).map((x) => x.id)
  function change(change: MarkChange): number | undefined {
    return together(() => {
      if (change.do === 'add') return add(change.parent ?? 0, change.title, change.url)
      if (change.do === 'remove') {
        for (const id of within(change.id)) run('delete from marks where id=?', id)
        return
      }
      const mark = get<Mark>('select id,parent,title,url from marks where id=?', change.id)
      if (!mark) throw Error('Gone')
      if (change.do === 'edit') {
        const url = mark.url == null ? null : (change.url ?? mark.url)
        if (url !== null && !openable(url)) throw Error('Address')
        const title = change.title.slice(0, 500)
        run('update marks set title=?,url=?,words=? where id=?', title, url, words(url ?? '', title), mark.id)
        return
      }
      if (!isFolder(change.parent) || within(mark.id).includes(change.parent)) throw Error('Folder')
      // It takes its place between two others, whose own places stay as they are.
      const others = all<{ id: number; place: number }>(
        'select id,place from marks where parent=? and id<>? order by place,id',
        change.parent,
        mark.id
      )
      const at = change.before === undefined ? -1 : others.findIndex((x) => x.id === change.before)
      const next = at < 0 ? undefined : others[at].place
      const previous = at < 0 ? others.at(-1)?.place : others[at - 1]?.place
      const place =
        next === undefined ? (previous ?? 0) + 1 : previous === undefined ? next - 1 : (previous + next) / 2
      run('update marks set parent=?,place=? where id=?', change.parent, place, mark.id)
      // After many moves between the same two there is no room left, so they are counted anew.
      if (place === next || place === previous)
        all<{ id: number }>('select id from marks where parent=? order by place,id', change.parent).forEach(
          (x, i) => run('update marks set place=? where id=?', i + 1, x.id)
        )
    })
  }
  /** Brings a tree from somewhere else. What is already kept in the same folder is not kept twice. */
  function bring(tree: Branch[], into: number) {
    let added = 0
    let room = MAX_MARKS - count()
    const put = (list: Branch[], parent: number, depth: number) => {
      const here = all<Mark>('select id,parent,title,url from marks where parent=?', parent).map(markOf)
      for (const { title, url, inside } of list) {
        const same = here.find((x) => (url ? x.url === url : !x.url && x.title === title))
        if (url ? same || !openable(url) : !inside?.length || depth > 20) continue
        if (!same && --room < 0) return
        const id = same?.id ?? add(parent, title, url)
        if (!same) here.push({ id, parent, title, url })
        if (url) added++
        else put(inside!, id, depth + 1)
      }
    }
    together(() => put(tree, into, 0))
    return { added, full: room < 0 }
  }

  // ── What the address bar and a new tab show ──────────────────────────────────────────

  const known = `select p.url,p.title,p.visits,p.typed,p.last,(select m.title from marks m where m.url=p.url limit 1) as kept from places p`
  const placeOf = ({ kept, ...row }: Row): Place => ({ ...row, ...(kept !== null && { kept }) })
  function places(typed: string): Place[] {
    const wanted = bare(plain(typed.trim())).split(/\s+/).filter(Boolean).slice(0, 8)
    const like = (table: string) =>
      wanted.map(() => `${table}.words like ? escape '\\'`).join(' and ') || 'true'
    const patterns = wanted.map(pattern)
    const found = all<Row>(
      `${known} where ${like('p')} order by p.typed*5+p.visits+(p.last>?)*10 desc,p.last desc limit 150`,
      ...patterns,
      clock() - 7 * DAY
    )
    const seen = new Set(found.map((x) => x.url))
    const kept = all<Row>(
      `select m.url,coalesce(p.title,m.title) as title,coalesce(p.visits,0) as visits,coalesce(p.typed,0) as typed,coalesce(p.last,0) as last,m.title as kept
 from marks m left join places p on p.url=m.url where m.url is not null and ${like('m')} limit 150`,
      ...patterns
    ).filter((x) => !seen.has(x.url))
    return [...found, ...kept].map(placeOf)
  }
  function icon(site: string): string | undefined {
    return get<{ data: string }>('select data from icons where site=?', site)?.data
  }
  return {
    remember,
    since: () => clock() - KEPT_DAYS * DAY,
    visited,
    titled,
    visits,
    forget,
    marks,
    change,
    bring,
    places,
    icon,
    often: (most?: number) =>
      favourites(all<Row>(`${known} order by p.typed*5+p.visits desc limit 300`).map(placeOf), clock(), most),
    keepIcon: (site: string, data: string) => {
      if (site && data.length < 60000) run('insert or replace into icons values(?,?,?)', site, data, clock())
    },
    clear() {
      forget({ since: 0 })
      run('delete from places')
      tidyIcons()
    },
    close: () => db.close()
  }
}
export type Library = ReturnType<typeof library>
