import { createHash, randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { release } from '../../core/playbooks/library'
import { readFront } from '../../core/skills/front'
import { inOrder } from '../../core/skills/merge'
import { startsLikeProgram } from '../../core/skills/runs'
import { checkEntries, limits, skillFile, type SkillEntry } from '../../core/skills/paths'
import type { Attachment, GivenSkill } from '../../shared/model'
import type { SkillSource } from '../../shared/skills'
import type { Store } from '../context'
import { retryLock } from '../files/documents'

export type SkillRow = {
  id: string
  name: string
  description: string
  tags: string
  /** The newest SKILL.md, so that whoever only needs the words reads no file. */
  body: string
  version: number
  enabled: number
  source: string
  /** The release of the organization this copy was last in step with. */
  base: string
  /** The name of the plain text in the library that it grew out of. */
  adopted: string | null
  created: number
  updated: number
  gone: number | null
}
export type VersionRow = { n: number; author: string; note: string; files: string; created: number }
const entries = z.array(
  z.object({
    path: z.string(),
    hash: z.string().regex(/^[a-f0-9]{64}$/),
    size: z.number(),
    program: z.boolean()
  })
)
export const entriesOf = (files: string): SkillEntry[] => entries.parse(JSON.parse(files))
export const hashOf = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
/** More than this no library takes, neither this one nor that of an organization. */
const nameLimit = 120
const cut = (name: string, most: number) =>
  name.length > most
    ? name
        .slice(0, most)
        .replace(/[\ud800-\udbff]$/, '')
        .trimEnd()
    : name
const day = 24 * 60 * 60 * 1000
/** How long a deleted skill can come back. */
const kept = 30 * day

/** Beside the database, whichever one is open. */
export function skillsFolder(s: Store) {
  const file = s.db.location()
  return join(file ? dirname(file) : join(tmpdir(), 'shikaki-memory-' + process.pid), 'skills')
}
/** The text of a file, or nothing when it is no text that could be edited without loss. */
export function textOf(data: Buffer) {
  if (data.length > limits.text || data.includes(0)) return
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
  } catch {
    return
  }
}

/**
 * Skills that are folders. What a file holds is kept once below the name of its contents, and a version is a
 * list of those names, so nothing that was ever saved changes again.
 */
export function skillStore(s: Store) {
  const root = skillsFolder(s)
  const blob = (hash: string) => {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('File')
    return join(root, 'blobs', hash.slice(0, 2), hash)
  }
  const writing = new Map<string, Promise<void>>()
  async function lay(file: string, bytes: Buffer) {
    await fs.promises.mkdir(dirname(file), { recursive: true, mode: 0o700 })
    const part = file + '.' + randomUUID()
    await fs.promises.writeFile(part, bytes, { mode: 0o600 })
    await retryLock(() => fs.promises.rename(part, file))
  }
  async function put(data: Buffer | string) {
    const bytes = typeof data === 'string' ? Buffer.from(data) : data
    if (bytes.length > limits.file) throw Error('Too large')
    const hash = hashOf(bytes)
    const file = blob(hash)
    const known = await fs.promises.stat(file).catch(() => undefined)
    if (known?.size === bytes.length) {
      // Whoever brings it again is about to use it, so that tidying up must not take it away.
      const now = new Date()
      await fs.promises.utimes(file, now, now)
    } else {
      // Files that hold the same come at once, and Windows refuses a name that something else is just taking.
      const started = writing.get(hash) ?? lay(file, bytes).finally(() => writing.delete(hash))
      writing.set(hash, started)
      await started
    }
    return { hash, size: bytes.length }
  }
  const entry = async (path: string, data: Buffer | string, program = false): Promise<SkillEntry> => ({
    path,
    ...(await put(data)),
    program
  })
  async function read(hash: string) {
    const data = await fs.promises.readFile(blob(hash))
    if (hashOf(data) !== hash) throw Error('File changed')
    return data
  }
  const readText = async (x?: SkillEntry) =>
    !x || x.size > limits.text ? undefined : textOf(await read(x.hash))
  const programs = new Map<string, boolean>()
  /** Whether a file begins like a program. What a name of contents stands for never changes, so once is enough. */
  async function starts({ hash, size }: SkillEntry) {
    const known = programs.get(hash)
    if (known !== undefined || size < 2) return !!known
    const file = await fs.promises.open(blob(hash))
    try {
      const head = Buffer.alloc(8)
      await file.read(head, 0, 8, 0)
      const found = startsLikeProgram(head)
      programs.set(hash, found)
      return found
    } finally {
      await file.close()
    }
  }
  const holds = (x: SkillEntry) => fs.statSync(blob(x.hash), { throwIfNoEntry: false })?.size === x.size

  const all = () => s.all<SkillRow>('select * from skills where gone is null order by updated desc')
  const get = (id: string) => {
    const row = s.get<SkillRow | undefined>('select * from skills where id=? and gone is null', id)
    if (!row) throw Error('There is no such skill any more.')
    return row
  }
  const versions = (id: string) =>
    s.all<VersionRow>(
      'select n,author,note,files,created from skill_versions where skill=? order by n desc',
      id
    )
  const version = (id: string, n: number) => {
    const row = s.get<VersionRow | undefined>(
      'select n,author,note,files,created from skill_versions where key=?',
      id + ':' + n
    )
    if (!row) throw Error('There is no such version.')
    return row
  }
  /** Plain texts of the library that did not become a folder. Their names are taken as well. */
  const texts = () => {
    const grown = adopted()
    return s.load('myLibrary', z.array(z.unknown()).default([])).flatMap((x) => {
      const known = release.safeParse(x).data
      return known?.kind === 'skill' && !grown.has(known.name) ? known.name : []
    })
  }
  /** Names are how people and agents call a skill, so no two of them are the same. */
  function free(wanted: string, but: { id?: string; text?: string } = {}) {
    const name = cut(wanted, nameLimit)
    const taken = new Set(
      [
        ...all()
          .filter((x) => x.id !== but.id)
          .map((x) => x.name),
        ...texts().filter((x) => x !== but.text)
      ].map((x) => x.toLowerCase())
    )
    if (!taken.has(name.toLowerCase())) return name
    for (let i = 2; ; i++) {
      const next = `${cut(name, nameLimit - 1 - String(i).length)} ${i}`
      if (!taken.has(next.toLowerCase())) return next
    }
  }
  const write = (id: string, x: Omit<VersionRow, 'files'> & { files: SkillEntry[] }) =>
    s.run(
      'insert into skill_versions(key,skill,n,author,note,files,created) values(?,?,?,?,?,?,?)',
      id + ':' + x.n,
      id,
      x.n,
      x.author,
      x.note.slice(0, limits.note),
      JSON.stringify(inOrder(x.files)),
      x.created
    )
  /** Everything that has to be known and right before a version is written. Writing itself cannot fail then. */
  async function ready(files: SkillEntry[], name = '') {
    checkEntries(files)
    for (const x of files) if (!holds(x)) throw Error('File')
    const body = await readText(files.find((x) => x.path === skillFile))
    if (body === undefined) throw Error('SKILL.md')
    const front = readFront(body)
    return { files, body, name: front.name || name, description: front.description, tags: front.tags }
  }
  type Ready = Awaited<ReturnType<typeof ready>>
  type Fresh = {
    /** Used when the SKILL.md gives none. */
    name: string
    description?: string
    author?: string
    note?: string
    source: SkillSource
    base?: string
    enabled?: boolean
    /** What it was before it became a folder. */
    adopted?: { name: string; versions: (Omit<VersionRow, 'files'> & { files: SkillEntry[] })[] }
  }
  const add = async ({ files, ...x }: Fresh & { files: SkillEntry[] }) =>
    insert(await ready(files, x.name), x)
  function insert(found: Ready, x: Fresh) {
    const id = randomUUID()
    const now = Date.now()
    return s.transaction(() => {
      const before = x.adopted?.versions ?? []
      const n = Math.max(0, ...before.map((v) => v.n)) + 1
      s.run(
        'insert into skills(id,name,description,tags,body,version,enabled,source,base,adopted,created,updated) values(?,?,?,?,?,?,?,?,?,?,?,?)',
        id,
        free(found.name || 'Skill', { text: x.adopted?.name }),
        found.description || x.description || '',
        JSON.stringify(found.tags),
        found.body,
        n,
        x.enabled === false ? 0 : 1,
        JSON.stringify(x.source),
        x.base ?? '',
        x.adopted?.name ?? null,
        now,
        now
      )
      for (const v of before) write(id, v)
      write(id, { n, author: x.author ?? 'local', note: x.note ?? '', files: found.files, created: now })
      return get(id)
    })
  }
  /** One more version. Fails when somebody saved in between, so that nothing is lost without a word. */
  const save = async (id: string, { files, ...x }: Step & { files: SkillEntry[] }) =>
    append(id, await ready(files, get(id).name), x)
  type Step = { from: number; note: string; author?: string; base?: string }
  function append(id: string, found: Ready, x: Step) {
    return s.transaction(() => {
      const row = get(id)
      if (row.version !== x.from) throw Error('Saved meanwhile')
      const n = x.from + 1
      write(id, { n, author: x.author ?? 'local', note: x.note, files: found.files, created: Date.now() })
      s.run(
        'update skills set name=?,description=?,tags=?,body=?,version=?,updated=?,base=? where id=?',
        found.name.toLowerCase() === row.name.toLowerCase() ? found.name : free(found.name, { id }),
        readFront(found.body).raw.description === undefined ? row.description : found.description,
        JSON.stringify(found.tags),
        found.body,
        n,
        Date.now(),
        x.base ?? row.base,
        id
      )
      return get(id)
    })
  }
  /** In step with this release from now on, without a change of its own. */
  const follow = (id: string, base: string) => s.run('update skills set base=? where id=?', base, id)
  const enable = (id: string, on: boolean) =>
    s.run('update skills set enabled=? where id=? and gone is null', on ? 1 : 0, id)
  /** Deleted skills wait a while, so that one press brings them back. */
  const drop = (id: string) => s.run('update skills set gone=? where id=? and gone is null', Date.now(), id)
  function back(id: string) {
    const row = s.get<SkillRow | undefined>('select * from skills where id=? and gone is not null', id)
    if (!row) throw Error('There is no such skill any more.')
    s.run('update skills set gone=null,name=? where id=?', free(row.name, { id }), id)
  }
  /** Names of plain texts in the library that live on as folders, also of those deleted lately. */
  const adopted = () =>
    new Set(
      s.all<{ adopted: string }>('select adopted from skills where adopted is not null').map((x) => x.adopted)
    )
  const uses = () =>
    new Map(
      s
        .all<{ name: string; times: number; used: number }>('select * from skill_uses')
        .map((x) => [x.name, { times: x.times, used: x.used }])
    )
  const used = (name: string) =>
    s.run(
      `insert into skill_uses values(?,1,?) on conflict(name) do update set times=times+1,used=excluded.used`,
      name,
      Date.now()
    )
  /** Forgets what nothing refers to any more. Runs when the app starts, before anybody can choose files. */
  async function tidy() {
    const old = s.all<SkillRow>('select * from skills where gone<?', Date.now() - kept)
    if (old.length)
      s.transaction(() => {
        for (const x of old) {
          for (const table of ['skill_versions', 'skill_places'])
            s.run(`delete from ${table} where skill=?`, x.id)
          s.run('delete from skills where id=?', x.id)
          if (x.adopted !== null)
            s.set(
              'myLibrary',
              s.load('myLibrary', z.array(z.unknown()).default([])).filter((item) => {
                const known = release.safeParse(item).data
                return known?.kind !== 'skill' || known.name !== x.adopted
              })
            )
        }
      })
    const needed = new Set<string>()
    for (const table of ['skill_versions', 'skill_places'])
      for (const { files } of s.all<{ files: string }>('select files from ' + table))
        for (const x of entriesOf(files)) needed.add(x.hash)
    for (const { files } of s.all<{ files: string }>("select files from tasks where files<>'[]'"))
      for (const x of JSON.parse(files) as Attachment[])
        for (const y of x.skill?.files ?? []) needed.add(y.hash)
    for (const { skills } of s.all<{ skills: string }>(
      'select distinct skills from messages where skills is not null'
    ))
      for (const x of JSON.parse(skills) as GivenSkill[]) for (const y of x.files) needed.add(y.hash)
    const before = Date.now() - day
    for (const folder of await fs.promises.readdir(join(root, 'blobs')).catch(() => []))
      for (const name of await fs.promises.readdir(join(root, 'blobs', folder)).catch(() => [])) {
        const file = join(root, 'blobs', folder, name)
        if (needed.has(name)) continue
        const stat = await fs.promises.stat(file).catch(() => undefined)
        if (stat && stat.mtimeMs < before) await fs.promises.rm(file, { force: true })
      }
  }
  return {
    root,
    put,
    entry,
    read,
    readText,
    starts,
    holds,
    all,
    get,
    versions,
    version,
    free,
    ready,
    add,
    insert,
    save,
    append,
    enable,
    follow,
    drop,
    back,
    adopted,
    uses,
    used,
    tidy
  }
}
export type Skills = ReturnType<typeof skillStore>
