import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { readFront, setFront } from '../../core/skills/front'
import { changesOf } from '../../core/skills/merge'
import { cleanPath, folderName, sameName, skillFile, type SkillEntry } from '../../core/skills/paths'
import { newRuns } from '../../core/skills/runs'
import {
  oldSpots,
  spots,
  type Agreed,
  type AnySpot,
  type KeptCopy,
  type LeftOut,
  type Occupied,
  type PlaceState,
  type SkillReply,
  type SpotName
} from '../../shared/skills'
import type { Store } from '../context'
import { readPlain, runsIn, trustOf } from './bring'
import { aside, below, carry, lies, lstat, missing, othersIn, quietly, type Out, type Put } from './carry'
import { entriesOf, hashOf, type SkillRow, type Skills } from './store'

type PlaceRow = {
  key: string
  skill: string
  spot: SpotName
  folder: string
  version: number
  /** What was put there and nothing else. Only these files are ever changed or taken away. */
  files: string
  runs: string
  created: number
}
type KeptRow = {
  id: string
  skill: string
  spot: SpotName
  folder: string
  /** The single files that had to make room, or nothing when it was everything in the folder. */
  paths: string
  created: number
}
const runs = z.array(
  z.object({
    kind: z.enum(['hooks', 'servers', 'inline', 'allowed', 'settings', 'program', 'unclear']),
    path: z.string(),
    text: z.string(),
    items: z.array(z.string()).optional(),
    hash: z.string().optional()
  })
)

/** Where the agents of this computer look for skills. */
export function foldersOf(env: NodeJS.ProcessEnv, home: string): Record<AnySpot, string> {
  return {
    claude: join(env.CLAUDE_CONFIG_DIR || join(home, '.claude'), 'skills'),
    agents: join(home, '.agents', 'skills'),
    antigravity: join(home, '.gemini', 'config', 'skills'),
    codex: join(env.CODEX_HOME || join(home, '.codex'), 'skills'),
    antigravityOld: join(home, '.gemini', 'antigravity', 'skills')
  }
}
/**
 * Skills in the folders of other programs. They are written only when the person presses a button. Of such a
 * folder only the files that were put there belong to Shikaki. Everything else in it is the person's, is never
 * touched without being asked about, and what had to make room can come back.
 */
export function placer(
  s: Store,
  store: Skills,
  trash: (path: string) => Promise<unknown>,
  env = process.env,
  home = homedir()
) {
  const folders = foldersOf(env, home)
  const replaced = join(store.root, 'replaced')
  const known = (spot: SpotName) =>
    spot === 'agents'
      ? [dirname(folders.agents), dirname(folders.codex)].some((x) => fs.existsSync(x))
      : spot === 'antigravity'
        ? fs.existsSync(join(home, '.gemini'))
        : fs.existsSync(dirname(folders.claude))
  /** The way people write a place in their own home. */
  const short = (path: string) =>
    process.platform !== 'win32' && path.startsWith(home + '/') ? '~' + path.slice(home.length) : path
  const rowOf = (id: string, spot: SpotName) =>
    s.get<PlaceRow | undefined>('select * from skill_places where key=?', id + ':' + spot)
  /** A folder belongs to one skill only. */
  const holder = (spot: SpotName, folder: string) =>
    s
      .all<PlaceRow>('select * from skill_places where spot=? order by created desc', spot)
      .find((x) => sameName(x.folder) === sameName(folder))
  const nameOf = (id: string) =>
    s.get<{ name: string } | undefined>('select name from skills where id=?', id)?.name
  // Before, two skills could say they own the same folder. What lies there came from the later one.
  {
    const seen = new Set<string>()
    for (const x of s.all<PlaceRow>('select * from skill_places order by created desc, rowid desc')) {
      const key = x.spot + ':' + sameName(x.folder)
      if (seen.has(key)) s.run('delete from skill_places where key=?', x.key)
      seen.add(key)
    }
  }
  /** One at a time, because two of them at once could take the work of each other for that of the person. */
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = last.then(work, work)
    last = next.catch(() => undefined)
    return next
  }

  /** Agents only find a skill that says its name and what it is for. */
  async function written(row: SkillRow) {
    const files = entriesOf(store.version(row.id, row.version).files)
    const main = files.find((x) => x.path === skillFile)!
    const text = (await store.readText(main)) ?? ''
    const front = readFront(text)
    const whole = setFront(text, {
      ...(!front.name && { name: row.name }),
      ...(!front.description && { description: row.description || row.name })
    })
    if (whole === text) return { own: files, files }
    const entry = { ...main, hash: hashOf(whole), size: Buffer.byteLength(whole) }
    return { own: files, files: files.map((x) => (x === main ? entry : x)), text: whole }
  }
  /** Windows knows no mark for programs, so there it says nothing. */
  const programOf = (x: SkillEntry, there: { program: boolean }) =>
    process.platform === 'win32' ? x.program : there.program
  const equal = (x: SkillEntry, there: { hash: string; program: boolean }) =>
    x.hash === there.hash && x.program === programOf(x, there)
  const differs = (before: SkillEntry[], after: SkillEntry[]) =>
    changesOf(before, after).some((x) => process.platform !== 'win32' || x.kind !== 'program')
  /** Which of the files that were put there are not as they were. */
  async function touched(target: string, files: SkillEntry[]) {
    const out: string[] = []
    for (const x of files) {
      const there = await lies(target, x.path)
      if (there.kind !== 'file' || !equal(x, there)) out.push(x.path)
    }
    return out
  }
  /** Files the person put beside those of the skill, and that could become part of it. */
  const added = async (target: string, files: SkillEntry[]) =>
    (
      await othersIn(
        target,
        files.map((x) => x.path)
      )
    )
      .filter((x) => !x.why)
      .map((x) => x.path)

  /**
   * What stands in the place where this skill would go. Without a SKILL.md and without the same names, such as
   * after it was taken out, there is room for it. What is the same is told with the files it is the same as.
   */
  async function strange(target: string, { files, own }: { files: SkillEntry[]; own: SkillEntry[] }) {
    const there = lstat(target)
    if (!there) return { state: 'none' as const }
    if (!there.isDirectory()) return { state: 'link' as const }
    for (const list of [files, own])
      if (!(await touched(target, list)).length) return { state: 'same' as const, as: list }
    if (lstat(join(target, skillFile))) return { state: 'foreign' as const }
    const found = await Promise.all(files.map((x) => lies(target, x.path)))
    return { state: found.every((x) => x.kind === 'none') ? ('none' as const) : ('room' as const) }
  }
  async function stateOf(row: SkillRow, spot: SpotName): Promise<PlaceState> {
    const base = { spot, folder: short(folders[spot]), known: known(spot) }
    const mine = rowOf(row.id, spot)
    const name = mine?.folder ?? folderName(row.name)
    const target = join(folders[spot], name)
    if (!mine) {
      const other = holder(spot, name)
      if (other) return { ...base, name, state: 'taken', by: nameOf(other.skill) ?? '' }
      const { state } = await strange(target, await written(row))
      if (state === 'none' || state === 'room') return { ...base, state: 'none' }
      return { ...base, name, state }
    }
    const told = { ...base, name, version: mine.version }
    const there = lstat(target)
    if (!there) return { ...told, state: 'missing' }
    if (!there.isDirectory()) return { ...told, state: 'link' }
    const files = entriesOf(mine.files)
    const changes = await touched(target, files)
    const extra = await added(target, files)
    // A later version may hold exactly what lies there, such as the changes that were brought back from it.
    const old = differs(files, (await written(row)).files)
    return {
      ...told,
      version: old ? mine.version : row.version,
      changes,
      ...(extra.length && { extra }),
      state: changes.length ? (old ? 'both' : 'changed') : old ? 'behind' : 'latest'
    }
  }

  /** Another name for the folder, which nobody uses yet. */
  function besideOf(spot: SpotName, name: string) {
    for (let i = 2; ; i++) {
      const next = `${name}-${i}`
      if (!holder(spot, next) && !lstat(join(folders[spot], next))) return next
    }
  }
  /** What has to go and what has to come, so that the files of this version lie there. */
  async function plan(target: string, now: SkillEntry[], next: SkillEntry[]) {
    const out = new Map<string, Out>()
    const put: SkillEntry[] = []
    const hits: string[] = []
    const own = new Map(now.map((x) => [x.path, x]))
    const ids = new Map<string, string>()
    const there = new Map<string, Awaited<ReturnType<typeof lies>>>()
    for (const x of now) {
      const found = await lies(target, x.path)
      there.set(x.path, found)
      if (found.kind === 'file') ids.set(found.id, x.path)
    }
    const goes = (at: string, mine: boolean, hash?: string) =>
      out.set(at, { at, mine, ...(mine && hash && { hash }) })
    for (const x of next) {
      const found = there.get(x.path) ?? (await lies(target, x.path))
      if (found.kind === 'file' && equal(x, found) && own.has(x.path)) continue
      put.push(x)
      if (found.kind === 'none') continue
      const before = own.get(x.path)
      if (!before) {
        // The same file under a name with other capitals, and a file that becomes a folder, go below.
        if (found.kind === 'file' ? ids.has(found.id) : there.get(found.at)?.kind === 'file') continue
        // So does a folder that becomes a file, as long as nothing else is in it.
        const inside = now.flatMap((y) =>
          y.path.startsWith(found.at + '/') ? y.path.slice(found.at.length + 1) : []
        )
        if (inside.length && !(await othersIn(below(target, found.at), inside)).length) continue
        hits.push(found.at)
      }
      goes(found.at, !!before && found.kind === 'file' && equal(before, found), before?.hash)
    }
    const names = new Set(next.map((x) => x.path))
    for (const x of now) {
      const found = there.get(x.path)!
      // A link or a folder in its place was put there by the person, and is nothing that could be out of date.
      if (!names.has(x.path) && found.kind === 'file') goes(x.path, equal(x, found), x.hash)
    }
    return { out: [...out.values()], put, hits: [...new Set(hits)] }
  }
  async function place(
    id: string,
    spot: SpotName,
    agreed: Agreed[],
    beside: boolean,
    trust?: string
  ): Promise<SkillReply> {
    const row = store.get(id)
    const mine = rowOf(id, spot)
    const root = folders[spot]
    const fine = (why: Agreed) => agreed.includes(why)
    const usual = mine?.folder ?? folderName(row.name)
    const name = beside && !mine ? besideOf(spot, usual) : usual
    const target = join(root, name)
    const ask = (why: Agreed, more: Partial<Occupied> = {}): SkillReply => ({
      occupied: {
        why,
        ...(lstat(join(target, '.git')) && !lstat(target)?.isSymbolicLink() && { git: true }),
        ...more
      }
    })
    const { files, own, text } = await written(row)
    const other = mine ? undefined : holder(spot, name)
    if (other && !fine('taken'))
      return ask('taken', { by: nameOf(other.skill) ?? '', beside: besideOf(spot, name) })
    const held = mine ?? other
    const there = lstat(target)
    /** Everything there makes room, or nothing of it has to. */
    let whole = false
    let adopts: SkillEntry[] | undefined
    if (there && !there.isDirectory()) {
      if (!fine('link')) return ask('link')
      whole = true
    } else if (there && !held) {
      const { state, as } = await strange(target, { files, own })
      if (as) {
        if (!fine('same')) return ask('same')
        adopts = as
      } else if (state === 'foreign') {
        if (!fine('folder')) return ask('folder')
        whole = true
      }
    }
    const now = held && there?.isDirectory() ? entriesOf(held.files) : []
    const look = async () => ({
      changes: whole || adopts ? [] : await touched(target, now),
      ...(whole
        ? { out: [{ at: '', mine: false }], put: files, hits: [] }
        : adopts
          ? { out: [], put: [], hits: [] }
          : await plan(target, now, files))
    })
    const found = await look()
    if (found.changes.length && !fine('changed')) return ask('changed', { paths: found.changes })
    if (found.hits.length && !fine('files')) return ask('files', { paths: found.hits })
    const does = await runsIn(store, own)
    const fresh = newRuns(mine ? runs.parse(JSON.parse(mine.runs)) : [], does)
    const sign = trustOf(id, spot, fresh)
    if (fresh.length && trust !== sign) return { ask: { trust: sign, runs: fresh } }

    const kept = randomUUID()
    const keeps = found.out.filter((x) => !x.mine)
    const wait = join(replaced, aside())
    await sweep(root)
    // Beside the folder, so that the files come in by their names and never half written.
    const part = join(root, aside())
    const made = missing(root)
    try {
      const put: Put[] = []
      for (const [i, x] of found.put.entries()) {
        const from = join(part, String(i))
        await fs.promises.mkdir(part, { recursive: true })
        const data = text !== undefined && hashOf(text) === x.hash ? text : await store.read(x.hash)
        await fs.promises.writeFile(from, data, { mode: x.program ? 0o755 : 0o644, flag: 'wx' })
        put.push({ path: x.path, from })
      }
      // Looked at once more: it may have changed while the files were written.
      if (JSON.stringify(await look()) !== JSON.stringify(found)) throw Error('File changed')
      if (text !== undefined) await store.put(text)
      if (keeps.length)
        keepRow({ id: kept, skill: id, spot, folder: name, paths: whole ? [] : keeps.map((x) => x.at) })
      await carry({
        target,
        out: found.out,
        put,
        keep: join(replaced, kept, name),
        wait,
        commit: () =>
          s.transaction(() => {
            if (other) s.run('delete from skill_places where key=?', other.key)
            s.run(
              'insert or replace into skill_places(key,skill,spot,folder,version,files,runs,created) values(?,?,?,?,?,?,?,?)',
              id + ':' + spot,
              id,
              spot,
              name,
              row.version,
              JSON.stringify(adopts ?? files),
              JSON.stringify(does),
              Date.now()
            )
          })
      })
    } catch (e) {
      await quietly(part)
      await forget(kept, e)
      for (const x of made.reverse()) await fs.promises.rmdir(x).catch(() => undefined)
      throw e
    } finally {
      await quietly(part)
      await quietly(wait)
    }
    return { places: await all(id), copies: copies(id), ...(keeps.length && { kept }) }
  }
  /** Remembered before anything moves, so that what makes room is never lost, whatever happens in between. */
  const keepRow = (x: Omit<KeptRow, 'created' | 'paths'> & { paths: string[] }) =>
    s.run(
      'insert into skill_kept(id,skill,spot,folder,paths,created) values(?,?,?,?,?,?)',
      x.id,
      x.skill,
      x.spot,
      x.folder,
      JSON.stringify(x.paths),
      Date.now()
    )
  /** Nothing had to make room in the end, unless something could not go back to where it was. */
  async function forget(id: string, e?: unknown) {
    if (e && (e as { whole?: boolean }).whole === false) return
    s.run('delete from skill_kept where id=?', id)
    await quietly(join(replaced, id))
  }
  /** What a run that was cut off left beside the folders. */
  async function sweep(root: string) {
    for (const x of await fs.promises.readdir(root).catch(() => [] as string[]))
      if (/^\.shikaki-[a-f0-9-]{36}$/.test(x) && (lstat(join(root, x))?.mtimeMs ?? 0) < Date.now() - 3600000)
        await quietly(join(root, x))
  }

  async function unplace(id: string, spot: SpotName, sure: boolean): Promise<SkillReply> {
    const mine = rowOf(id, spot)
    if (!mine) throw Error('File changed')
    const target = join(folders[spot], mine.folder)
    let rest = false
    // A link that stands there now was not made here.
    if (lstat(target)?.isDirectory()) {
      const files = entriesOf(mine.files)
      const changes = await touched(target, files)
      const there = await Promise.all(files.map((x) => lies(target, x.path)))
      const own = files.filter((_, i) => there[i].kind === 'file').map((x) => x.path)
      // What is gone already is no work of the person that could be lost.
      const paths = changes.filter((x) => own.includes(x))
      if (paths.length && !sure) return { occupied: { why: 'changed', paths } }
      const others = (await othersIn(target, own)).map((x) => x.path)
      rest = others.length > 0
      const copy = join(replaced, aside())
      try {
        for (const at of pieces(own, others)) {
          const from = below(target, at)
          await fs.promises.cp(from, below(join(copy, 'x'), at), {
            recursive: true,
            verbatimSymlinks: true,
            preserveTimestamps: true
          })
          await trash(from)
        }
        for (const at of own) await emptied(target, at)
        s.run('delete from skill_places where key=?', mine.key)
      } catch (e) {
        await fs.promises
          .cp(join(copy, 'x'), target, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true })
          .catch(() => undefined)
        throw e
      } finally {
        await quietly(copy)
      }
    } else s.run('delete from skill_places where key=?', mine.key)
    return { places: await all(id), ...(rest && { rest }) }
  }
  /** Whole folders where nothing else is in them, so that they can come back from the trash in one piece. */
  function pieces(own: string[], others: string[], folder = ''): string[] {
    if (!own.length) return []
    if (!others.length) return [folder]
    const out: string[] = []
    const name = (x: string) => x.slice(folder ? folder.length + 1 : 0).split('/')
    for (const first of new Set(own.map((x) => name(x)[0]))) {
      const at = folder ? folder + '/' + first : first
      const inside = (list: string[]) => list.filter((x) => x === at || x.startsWith(at + '/'))
      if (own.includes(at)) out.push(at)
      else out.push(...pieces(inside(own), inside(others), at))
    }
    return out
  }
  async function emptied(target: string, path: string) {
    for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1))
      await fs.promises.rmdir(below(target, path.slice(0, i))).catch(() => undefined)
  }

  const keptPath = (x: KeptRow) => join(replaced, x.id, x.folder)
  const keptRows = (id: string) =>
    s
      .all<KeptRow>('select * from skill_kept where skill=? order by created desc', id)
      .filter((x) => lstat(keptPath(x)))
  const copies = (id: string): KeptCopy[] =>
    keptRows(id).map((x) => ({
      id: x.id,
      spot: x.spot,
      folder: short(join(folders[x.spot], x.folder)),
      paths: JSON.parse(x.paths) as string[],
      created: x.created
    }))
  const keptRow = (id: string) => {
    const row = s.get<KeptRow | undefined>('select * from skill_kept where id=?', id)
    if (!row || !lstat(keptPath(row))) throw Error('There is no such copy any more.')
    return row
  }
  /** Puts back what had to make room. What lies there now makes room for it in the same way. */
  async function restore(id: string): Promise<SkillReply> {
    const row = keptRow(id)
    const target = join(folders[row.spot], row.folder)
    const holds = holder(row.spot, row.folder)
    // Another skill lies there now, and it is not asked about here.
    if (holds && holds.skill !== row.skill) throw Error('Another skill uses this folder now.')
    const paths = JSON.parse(row.paths) as string[]
    const whole = !paths.length
    const now = holds ? entriesOf(holds.files) : []
    const there = lstat(target)
    const clean = !!there?.isDirectory() && !(await touched(target, now)).length
    const out: Out[] = []
    if (whole || (there && !there.isDirectory())) {
      const alone =
        clean &&
        !!now.length &&
        !(
          await othersIn(
            target,
            now.map((x) => x.path)
          )
        ).length
      if (there) out.push({ at: '', mine: alone })
    } else
      for (const path of paths) {
        const found = await lies(target, path)
        const own = now.find((x) => x.path === path)
        if (found.kind !== 'none' && !out.some((x) => x.at === found.at))
          out.push({ at: found.at, mine: found.kind === 'file' && !!own && equal(own, found) })
      }
    const fresh = randomUUID()
    const wait = join(replaced, aside())
    const keeps = out.filter((x) => !x.mine)
    try {
      if (keeps.length)
        keepRow({
          ...row,
          id: fresh,
          paths: keeps.some((x) => !x.at) ? [] : keeps.map((x) => x.at)
        })
      await carry({
        target,
        out,
        put: (whole ? [''] : paths).map((path) => ({ path, from: below(keptPath(row), path) })),
        keep: join(replaced, fresh, row.folder),
        wait,
        commit: () =>
          s.transaction(() => {
            // All of it is the person's again, as it was before.
            if (whole && holds) s.run('delete from skill_places where key=?', holds.key)
            s.run('delete from skill_kept where id=?', id)
          })
      })
    } catch (e) {
      await forget(fresh, e)
      throw e
    } finally {
      await quietly(wait)
    }
    await quietly(join(replaced, id))
    return { places: await all(row.skill), copies: copies(row.skill), ...(keeps.length && { kept: fresh }) }
  }
  const all = async (id: string) => {
    const row = store.get(id)
    const out: PlaceState[] = []
    for (const spot of spots) out.push(await stateOf(row, spot))
    return out
  }
  return {
    folders,
    all,
    copies,
    place: (...x: Parameters<typeof place>) => inTurn(() => place(...x)),
    unplace: (...x: Parameters<typeof unplace>) => inTurn(() => unplace(...x)),
    restore: (id: string) => inTurn(() => restore(id)),
    /** Where a copy lies, to be shown in its folder. */
    copyAt: (id: string) => keptPath(keptRow(id)),
    /** The person does not need it any more. It goes where everything goes that people throw away. */
    async throwAway(id: string): Promise<SkillReply> {
      const row = keptRow(id)
      await trash(keptPath(row))
      await forget(id)
      return { copies: copies(row.skill) }
    },
    /** Copies of skills that were deleted for good cannot be reached any more. */
    async tidy() {
      for (const x of s.all<KeptRow>('select * from skill_kept where skill not in (select id from skills)')) {
        if (lstat(keptPath(x))) await trash(keptPath(x))
        await forget(x.id)
      }
      for (const x of await fs.promises.readdir(replaced).catch(() => [] as string[]))
        if (x.startsWith('.shikaki-')) await quietly(join(replaced, x))
    },
    /** Which skills were put where, without looking at the disk. */
    spotsOf: () => {
      const out = new Map<string, SpotName[]>()
      for (const x of s.all<PlaceRow>('select * from skill_places order by spot'))
        out.set(x.skill, [...(out.get(x.skill) ?? []), x.spot])
      return out
    },
    /**
     * The files of the skill as the person left them there, with what they put beside them, and those it began
     * with. What cannot be read counts as not changed, because nobody can say that it was deleted.
     */
    async changed(id: string, spot: SpotName) {
      const mine = rowOf(id, spot)
      const target = mine && join(folders[spot], mine.folder)
      if (!target || !lstat(target)?.isDirectory()) throw Error('File changed')
      const base = entriesOf(mine.files)
      const files: SkillEntry[] = []
      const left: LeftOut[] = []
      for (const x of base) {
        const there = await lies(target, x.path)
        if (there.kind === 'none') continue
        if (there.kind === 'file')
          files.push(await store.entry(x.path, await readPlain(below(target, x.path)), programOf(x, there)))
        else {
          files.push(x)
          left.push({ path: x.path, why: there.why })
        }
      }
      const own = base.map((x) => x.path)
      for (const x of await othersIn(target, own)) {
        if (x.why) {
          if (x.why !== 'private') left.push({ path: x.path, why: x.why })
          continue
        }
        try {
          const path = cleanPath(x.path)
          if (
            files.some((y) => sameName(y.path) === sameName(path)) ||
            own.some((y) => sameName(y) === sameName(path))
          )
            left.push({ path, why: 'name' })
          else files.push(await store.entry(path, await readPlain(below(target, x.path)), x.program))
        } catch {
          left.push({ path: x.path, why: 'unreadable' })
        }
      }
      return { base, files, left }
    },
    /**
     * What was changed there is part of the skill now, so the next update may replace it. Files that did not
     * become part of it stay the person's.
     */
    settle(id: string, spot: SpotName, files: SkillEntry[], now: SkillEntry[]) {
      const mine = rowOf(id, spot)
      if (!mine) return
      const own = new Set([...entriesOf(mine.files), ...now].map((x) => x.path))
      s.run(
        'update skill_places set files=? where key=?',
        JSON.stringify(files.filter((x) => own.has(x.path))),
        mine.key
      )
    },
    /** Skills that lie in the folders of the agents and did not come from here. */
    seen() {
      const own = new Set(
        s.all<PlaceRow>('select * from skill_places').map((x) => sameName(join(folders[x.spot], x.folder)))
      )
      return [...spots, ...oldSpots].flatMap((spot) => {
        const folder = folders[spot]
        const names = !fs.existsSync(folder)
          ? []
          : fs
              .readdirSync(folder)
              .filter(
                (x) =>
                  !x.startsWith('.') &&
                  !own.has(sameName(join(folder, x))) &&
                  fs.statSync(join(folder, x, skillFile), { throwIfNoEntry: false })?.isFile()
              )
              .sort((a, b) => a.localeCompare(b))
        return names.length ? [{ spot, folder, names }] : []
      })
    }
  }
}
export type Places = ReturnType<typeof placer>
