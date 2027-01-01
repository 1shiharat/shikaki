import fs from 'node:fs'
import path from 'node:path'
import {
  limits,
  learning,
  memoryKinds,
  oneLine,
  ownKinds,
  plain,
  type Learning,
  type Memory,
  type Source
} from '../../core/knowledge/model'
import type { Tidying } from '../../core/bots/tidy'
import type { Changed, Changer } from '../../shared/knowledge'
import type { Store } from '../context'

export type FolderRow = { id: number; place: string; instructions: string; learning: Learning }
type MemoryRow = Omit<Memory, 'pinned' | 'open' | 'until' | 'sid'> & {
  pinned: number
  open: number
  until: number | null
  sid: number | null
}
type Snap = Omit<MemoryRow, 'id' | 'created'> & { state: string }
type LogRow = {
  id: number
  batch: number
  memory: number
  at: number
  by: Changer
  sid: number | null
  before: string | null
  after: string | null
  undone: number | null
}
type SourceRow = Omit<Source, 'enabled'> & { enabled: number }
const day = 86400000

/**
 * The folder a root belongs to. Worktrees share the folder of their repository.
 * It only reads the marker, because Git may run programs in a folder nobody trusts yet.
 */
export function placeOf(root: string) {
  try {
    const marker = path.join(root, '.git')
    if (!fs.lstatSync(marker).isFile()) return root
    const dir = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(marker, 'utf8').slice(0, 4096))?.[1].trim()
    if (!dir) return root
    const own = path.resolve(root, dir)
    const common = path.resolve(
      own,
      fs.readFileSync(path.join(own, 'commondir'), 'utf8').slice(0, 4096).trim()
    )
    // The repository must know this worktree, or any folder could claim to belong to it.
    const back = fs.readFileSync(path.join(own, 'gitdir'), 'utf8').slice(0, 4096).trim()
    if (fs.realpathSync(path.dirname(path.resolve(own, back))) !== fs.realpathSync(root)) return root
    return fs.realpathSync(path.basename(common) === '.git' ? path.dirname(common) : common)
  } catch {
    return root
  }
}

/** Where everything is kept that Shikaki remembers. */
export function knowledge(s: Store) {
  s.db.exec(`
 CREATE TABLE IF NOT EXISTS folders(id INTEGER PRIMARY KEY,place TEXT UNIQUE NOT NULL,instructions TEXT NOT NULL DEFAULT '',learning TEXT NOT NULL DEFAULT 'suggest');
 CREATE TABLE IF NOT EXISTS folder_versions(id INTEGER PRIMARY KEY,folder INTEGER NOT NULL,body TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS memories(id INTEGER PRIMARY KEY,folder INTEGER,kind TEXT NOT NULL,body TEXT NOT NULL,pinned INTEGER NOT NULL DEFAULT 0,until INTEGER,source TEXT NOT NULL,state TEXT NOT NULL,open INTEGER NOT NULL DEFAULT 0,sid INTEGER,created INTEGER NOT NULL,updated INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS memories_folder ON memories(folder,state);
 CREATE TABLE IF NOT EXISTS sources(id INTEGER PRIMARY KEY,folder INTEGER NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,origin TEXT NOT NULL DEFAULT '',body TEXT NOT NULL DEFAULT '',size INTEGER NOT NULL DEFAULT 0,state TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,gone INTEGER,created INTEGER NOT NULL,checked INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS sources_folder ON sources(folder,gone);
 CREATE TABLE IF NOT EXISTS memory_log(id INTEGER PRIMARY KEY,batch INTEGER NOT NULL,folder INTEGER NOT NULL,memory INTEGER NOT NULL,at INTEGER NOT NULL,who TEXT NOT NULL,sid INTEGER,before TEXT,after TEXT,undone INTEGER);
 CREATE INDEX IF NOT EXISTS memory_log_folder ON memory_log(folder,batch);`)
  function clean(now = Date.now()) {
    const old = now - limits.keep * day
    s.run("delete from memories where state='gone' and updated<?", old)
    s.run("delete from memories where state='proposed' and updated<?", old)
    s.run('delete from sources where gone<?', old)
    s.run('delete from memory_log where at<?', old)
    // A passing thing ends by itself. It stays for a while, in case it was needed longer.
    s.run("update memories set state='gone',updated=? where state='kept' and until<=?", now, now)
    // What was turned down is only remembered so that it is not offered again.
    s.run(
      "delete from memories where state='dismissed' and id not in (select id from memories where state='dismissed' order by id desc limit 500)"
    )
  }
  clean()
  const memory = ({ pinned, open, until, sid, ...x }: MemoryRow): Memory => ({
    ...x,
    pinned: !!pinned,
    open: !!open,
    ...(until && { until }),
    ...(sid && { sid })
  })
  const source = ({ enabled, ...x }: SourceRow): Source => ({ ...x, enabled: !!enabled })
  const fields = 'id,kind,body,pinned,until,source,open,sid,created,updated'

  function find(root: string): FolderRow | undefined {
    return s.get<FolderRow | undefined>('select * from folders where place=?', placeOf(root))
  }
  function folder(root: string): FolderRow {
    const place = placeOf(root)
    s.run('insert or ignore into folders(place) values(?)', place)
    return s.get<FolderRow>('select * from folders where place=?', place)
  }
  /** Everything of one folder, or what is kept about the person. */
  function memories(folder: number | null, state = 'kept') {
    return s
      .all<MemoryRow>(
        `select ${fields} from memories where folder is ? and state=? and (state<>'kept' or until is null or until>?)
          order by pinned desc,updated desc,id desc limit 500`,
        folder,
        state,
        Date.now()
      )
      .map(memory)
  }
  function sources(folder: number, gone = false) {
    return s
      .all<SourceRow>(
        `select id,kind,title,origin,size,state,enabled,created,checked from sources
          where folder=? and (gone is not null)=? order by created desc,id desc`,
        folder,
        +gone
      )
      .map(source)
  }
  const texts = (folder: number) =>
    s
      .all<SourceRow & { text: string }>(
        `select id,kind,title,origin,size,state,enabled,created,checked,body as text from sources
          where folder=? and gone is null and enabled=1 and size>0 order by created desc,id desc`,
        folder
      )
      .map(({ text, ...x }) => ({ ...source(x), text }))

  const total = (items: Memory[]) => items.reduce((sum, x) => sum + x.body.length, 0)
  /** Makes room among what nobody wrote. What the person wrote is never pushed out. */
  function make(need: number) {
    const all = memories(null)
    let over = total(all) + need - limits.ownTotal
    const loose = all.filter((x) => x.source === 'auto' && !x.pinned).reverse()
    if (over > total(loose)) throw Error('Memory full')
    let out = 0
    for (const x of loose) {
      if (over <= 0) break
      s.run("update memories set state='gone',updated=? where id=?", Date.now(), x.id)
      over -= x.body.length
      out++
    }
    return out
  }
  const snap = (id: number) => {
    const x = s.get<Snap | undefined>(
      'select kind,body,state,pinned,until,source,open,sid,updated from memories where id=?',
      id
    )
    return x && { ...x }
  }
  /** Things that changed at once are taken back at once. */
  let batch = 0
  const alike = (a?: Snap, b?: Snap) =>
    (a?.state === 'kept') === (b?.state === 'kept') && a?.body === b?.body && a?.kind === b?.kind
  /** Carries out a change of what is kept for a folder or a bot, and writes down how it was before. */
  function noted<T>(
    folder: number | null,
    who: Changer,
    id: number | undefined,
    work: () => T,
    made = (_: T): number | undefined => id,
    sid?: number | null
  ): T {
    if (folder === null) return work()
    return s.transaction(() => {
      const before = id === undefined ? undefined : snap(id)
      const result = work()
      const memory = made(result)
      if (memory === undefined) return result
      const after = snap(memory)
      if ((before?.state !== 'kept' && after?.state !== 'kept') || alike(before, after)) return result
      const { lastInsertRowid } = s.run(
        'insert into memory_log(batch,folder,memory,at,who,sid,before,after) values(?,?,?,?,?,?,?,?)',
        batch,
        folder,
        memory,
        Date.now(),
        who,
        sid ?? null,
        before ? JSON.stringify(before) : null,
        after ? JSON.stringify(after) : null
      )
      if (!batch) s.run('update memory_log set batch=id where id=?', lastInsertRowid)
      return result
    })
  }
  const parsed = (text: string | null) => (text ? (JSON.parse(text) as Snap) : undefined)
  /** What changed lately, the latest first. */
  function changes(folder: number, most = 200): Changed[] {
    const rows = s.all<LogRow>(
      'select id,batch,memory,at,who by,sid,before,after,undone from memory_log where folder=? order by batch desc,id limit ?',
      folder,
      most
    )
    const list: Changed[] = []
    for (const x of rows) {
      const [before, after] = [x.before, x.after]
        .map(parsed)
        .map((y) => (y?.state === 'kept' ? { kind: y.kind, body: y.body } : undefined))
      if (list.at(-1)?.id !== x.batch)
        list.push({ id: x.batch, at: x.at, by: x.by, ...(x.sid && { sid: x.sid }), undone: true, items: [] })
      const last = list.at(-1)!
      last.items.push({ ...(before && { before }), ...(after && { after }) })
      last.undone &&= !!x.undone
    }
    return list
  }
  /** Puts things back as they were. What changed again since then is left alone. */
  function undo(folder: number, id: number) {
    return s.transaction(() => {
      const rows = s.all<LogRow>(
        'select id,memory,before,after from memory_log where folder=? and batch=? and undone is null order by id desc',
        folder,
        id
      )
      if (!rows.length) throw Error('Not found')
      let done = 0
      for (const x of rows) {
        const now = snap(x.memory)
        const before = parsed(x.before)
        const after = parsed(x.after)
        if (!now || !alike(now, after)) continue
        if (before?.state === 'kept' && now.state !== 'kept') {
          const others = memories(folder)
          if (others.length >= limits.memories || others.some((y) => plain(y.body) === plain(before.body)))
            continue
        }
        if (before)
          s.run(
            'update memories set kind=?,body=?,state=?,pinned=?,until=?,source=?,open=?,sid=?,updated=? where id=?',
            before.kind,
            before.body,
            before.state,
            before.pinned,
            before.until,
            before.source,
            before.open,
            before.sid,
            before.updated,
            x.memory
          )
        else s.run("update memories set state='gone',updated=? where id=?", Date.now(), x.memory)
        s.run('update memory_log set undone=? where id=?', Date.now(), x.id)
        done++
      }
      return { done, left: rows.length - done }
    })
  }
  type New = Pick<Memory, 'kind' | 'body' | 'source'> & {
    state?: 'kept' | 'proposed'
    open?: boolean
    pinned?: boolean
    until?: number
    sid?: number
  }
  /** Adds one thing. The same thing is not kept twice. */
  const add = (folder: number | null, x: New) =>
    noted(
      folder,
      x.source === 'auto' ? 'ai' : 'you',
      undefined,
      () => insert(folder, x),
      ({ id, known }) => (known ? undefined : id),
      x.sid
    )
  function insert(folder: number | null, x: New): { id: number; known: boolean; pushed: number } {
    const kinds: readonly string[] = folder === null ? ownKinds : memoryKinds
    const body = oneLine(x.body).slice(0, folder === null ? limits.own : limits.memory)
    if (!body || !kinds.includes(x.kind)) throw Error('Memory')
    const state = x.state ?? 'kept'
    const same = s
      .all<{ id: number; body: string; state: string }>(
        "select id,body,state from memories where folder is ? and state in ('kept','proposed','dismissed')",
        folder
      )
      .filter((m) => plain(m.body) === plain(body))
    const kept = same.find((m) => m.state === 'kept' || (state === 'proposed' && m.state !== 'kept'))
    if (kept) return { id: kept.id, known: true, pushed: 0 }
    let pushed = 0
    if (state === 'kept') {
      if (folder === null) {
        if (
          x.source === 'auto' &&
          total(memories(null).filter((m) => m.source === 'auto')) + body.length > limits.ownAuto
        )
          throw Error('Memory full')
        pushed = make(body.length)
      } else if (memories(folder).length >= limits.memories) throw Error('Memory full')
    }
    // Keeping it answers the question whether to keep it.
    for (const m of same) s.run('delete from memories where id=?', m.id)
    const now = Date.now()
    const { lastInsertRowid } = s.run(
      'insert into memories(folder,kind,body,pinned,until,source,state,open,sid,created,updated) values(?,?,?,?,?,?,?,?,?,?,?)',
      folder,
      x.kind,
      body,
      +!!x.pinned,
      x.until ?? null,
      x.source,
      state,
      +!!x.open,
      x.sid ?? null,
      now,
      now
    )
    return { id: Number(lastInsertRowid), known: false, pushed }
  }
  const one = (folder: number | null, id: number) => {
    const found = s.get<(MemoryRow & { state: string }) | undefined>(
      `select ${fields},state from memories where id=? and folder is ?`,
      id,
      folder
    )
    if (!found) throw Error('Not found')
    return found
  }
  /** The person looked at it, and maybe put it another way. */
  function keep(folder: number | null, id: number, change: { kind?: Memory['kind']; body?: string } = {}) {
    const old = one(folder, id)
    const kinds: readonly string[] = folder === null ? ownKinds : memoryKinds
    const body = oneLine(change.body ?? old.body).slice(0, folder === null ? limits.own : limits.memory)
    if (!body || (change.kind && !kinds.includes(change.kind))) throw Error('Memory')
    const more = old.state === 'kept' ? body.length - old.body.length : body.length
    let pushed = 0
    if (folder === null) pushed = make(Math.max(0, more))
    else if (old.state !== 'kept' && memories(folder).length >= limits.memories) throw Error('Memory full')
    noted(folder, 'you', id, () =>
      s.run(
        `update memories set state='kept',open=0,kind=?,body=?,updated=?,
        source=case when ? then 'own' else source end, until=case when until<=? then null else until end where id=?`,
        change.kind ?? old.kind,
        body,
        Date.now(),
        +(body !== old.body),
        Date.now(),
        id
      )
    )
    return pushed
  }
  const put = (
    folder: number | null,
    id: number,
    state: 'gone' | 'dismissed',
    who: Changer = 'you',
    sid?: number
  ) => {
    one(folder, id)
    noted(
      folder,
      who,
      id,
      () => s.run('update memories set state=?,updated=? where id=?', state, Date.now(), id),
      undefined,
      sid
    )
  }
  /** Carries out what a bot found when it put its memory in order, all of it or nothing. */
  function tidy(folder: number, given: Memory[], changes: Tidying[], sid: number) {
    return s.transaction(() => {
      const now = new Map(memories(folder).map((x) => [x.id, x]))
      const old = new Map(given.map((x) => [x.id, x]))
      for (const id of changes.flatMap((x) => x.ids)) {
        const [a, b] = [now.get(id), old.get(id)]
        if (!a || !b || a.body !== b.body || a.kind !== b.kind || a.source !== b.source)
          throw Error(`#${id} was changed meanwhile. Leave it out.`)
      }
      batch = (s.get<{ n: number | null }>('select max(id) n from memory_log').n ?? 0) + 1
      try {
        for (const { ids, text, kind } of changes) {
          const [first, ...rest] = text === undefined ? [undefined, ...ids] : ids
          if (first)
            noted(
              folder,
              'tidy',
              first,
              () =>
                s.run(
                  'update memories set body=?,kind=?,updated=? where id=?',
                  text!,
                  kind!,
                  // It is as old as what it was made of. Putting it in order is no news.
                  Math.max(...ids.map((id) => now.get(id)!.updated)),
                  first
                ),
              undefined,
              sid
            )
          for (const id of rest) if (id) put(folder, id, 'gone', 'tidy', sid)
        }
      } finally {
        batch = 0
      }
    })
  }
  return {
    placeOf,
    find,
    folder,
    memories,
    sources,
    texts,
    add,
    keep,
    put,
    tidy,
    changes,
    undo,
    /** What a conversation changed since a moment. */
    changed: (sid: number, since: number) =>
      s.get<{ batch: number } | undefined>(
        "select batch from memory_log where sid=? and who='tidy' and at>=? order by id desc limit 1",
        sid,
        since
      )?.batch,
    clean,
    pin: (id: number, on: boolean) => {
      one(null, id)
      s.run('update memories set pinned=? where id=?', +on, id)
    },
    until: (id: number, time: number | null) => {
      one(null, id)
      if (time !== null && time <= Date.now()) throw Error('Time')
      s.run('update memories set until=?,updated=? where id=?', time, Date.now(), id)
    },
    /** Earlier versions stay, because instructions are often the work of an hour. */
    instruct(folder: FolderRow, body: string) {
      const text = body.trim()
      if (text.length > limits.instructions) throw Error('Too long')
      if (text === folder.instructions) return
      s.transaction(() => {
        if (folder.instructions)
          s.run(
            'insert into folder_versions(folder,body,created) values(?,?,?)',
            folder.id,
            folder.instructions,
            Date.now()
          )
        s.run('update folders set instructions=? where id=?', text, folder.id)
        s.run(
          'delete from folder_versions where folder=? and id not in (select id from folder_versions where folder=? order by id desc limit 20)',
          folder.id,
          folder.id
        )
      })
    },
    versions: (folder: number) =>
      s.all<{ id: number; body: string; created: number }>(
        'select id,body,created from folder_versions where folder=? order by id desc',
        folder
      ),
    learn: (folder: number, mode: Learning) => {
      if (!learning.includes(mode)) throw Error('Learning')
      s.run('update folders set learning=? where id=?', mode, folder)
    },
    /** Puts a document in, or its new text in the place of the old one. */
    document(
      folder: number,
      x: Pick<Source, 'kind' | 'title' | 'origin' | 'state'> & { text: string },
      id?: number
    ) {
      const text = x.text.slice(0, limits.sourceText)
      const state = x.text.length > text.length ? 'partial' : x.state
      const now = Date.now()
      if (id) {
        const { changes } = s.run(
          'update sources set body=?,size=?,state=?,checked=? where id=? and folder=? and gone is null',
          text,
          text.length,
          state,
          now,
          id,
          folder
        )
        if (!changes) throw Error('Not found')
        return id
      }
      if (sources(folder).length >= limits.sources) throw Error('Sources full')
      return Number(
        s.run(
          'insert into sources(folder,kind,title,origin,body,size,state,created,checked) values(?,?,?,?,?,?,?,?,?)',
          folder,
          x.kind,
          oneLine(x.title).slice(0, limits.title) || x.kind,
          x.origin,
          text,
          text.length,
          state,
          now,
          now
        ).lastInsertRowid
      )
    },
    source(folder: number, id: number) {
      const found = s.get<(SourceRow & { body: string }) | undefined>(
        'select id,kind,title,origin,size,state,enabled,created,checked,body from sources where id=? and folder=?',
        id,
        folder
      )
      if (!found) throw Error('Not found')
      const { body, ...x } = found
      return { ...source(x), body }
    },
    set(folder: number, id: number, change: { enabled?: boolean; title?: string; gone?: boolean }) {
      if (change.gone === false && sources(folder).length >= limits.sources) throw Error('Sources full')
      const { changes } = s.run(
        `update sources set enabled=coalesce(?,enabled),title=coalesce(?,title),
          gone=case when ? is null then gone when ? then ? else null end where id=? and folder=?`,
        change.enabled === undefined ? null : +change.enabled,
        (change.title && oneLine(change.title).slice(0, limits.title)) || null,
        change.gone === undefined ? null : +change.gone,
        +!!change.gone,
        Date.now(),
        id,
        folder
      )
      if (!changes) throw Error('Not found')
    }
  }
}
export type Knowledge = ReturnType<typeof knowledge>
