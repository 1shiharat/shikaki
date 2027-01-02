import { sameName, type SkillEntry } from './paths'

export type Side = 'ours' | 'theirs'
/** One file both sides changed in different ways. A side without an entry has no such file any more. */
export type Both = { path: string; base?: SkillEntry; ours?: SkillEntry; theirs?: SkillEntry }
const equal = (a?: SkillEntry, b?: SkillEntry) =>
  a === b || (!!a && !!b && a.path === b.path && a.hash === b.hash && a.program === b.program)

/**
 * Brings two sets of files together that began as the same one. What only one side touched is settled. Names that
 * differ only in their capitals are the same file, because most systems cannot keep both.
 */
export function joinFiles(base: SkillEntry[], ours: SkillEntry[], theirs: SkillEntry[]) {
  const of = (list: SkillEntry[]) => new Map(list.map((x) => [sameName(x.path), x]))
  const [o, a, b] = [base, ours, theirs].map(of)
  const files: SkillEntry[] = []
  const both: Both[] = []
  for (const key of new Set([...a.keys(), ...b.keys(), ...o.keys()])) {
    const [was, mine, other] = [o.get(key), a.get(key), b.get(key)]
    if (equal(mine, other) || equal(was, other)) {
      if (mine) files.push(mine)
    } else if (equal(was, mine)) {
      if (other) files.push(other)
    } else if (mine && other) {
      // The name, the mark of a program and the contents are changes of their own. Whoever made one meant it.
      const path = mine.path === was?.path ? other.path : mine.path
      const program = mine.program === was?.program ? other.program : mine.program
      const from = mine.hash === other.hash || other.hash === was?.hash ? mine : other
      if (from === mine || mine.hash === was?.hash) files.push({ ...from, path, program })
      else both.push({ path, ...(was && { base: was }), ours: mine, theirs: other })
    } else {
      const path = (mine ?? other)!.path
      both.push({ path, ...(was && { base: was }), ...(mine ? { ours: mine } : { theirs: other }) })
    }
  }
  return { files: oneSpelling(files, both), both: oneSpelling(both, files) }
}
/** The same for folders: everything goes into the one that is written the way most of its files say. */
function oneSpelling<T extends { path: string }>(list: T[], others: { path: string }[]) {
  const names = new Map<string, Map<string, number>>()
  const folders = (path: string) =>
    path
      .split('/')
      .slice(0, -1)
      .map((_, i, all) => all.slice(0, i + 1).join('/'))
  for (const { path } of [...list, ...others])
    for (const folder of folders(path)) {
      const known = names.get(sameName(folder)) ?? new Map<string, number>()
      names.set(
        sameName(folder),
        known.set(folder.split('/').at(-1)!, (known.get(folder.split('/').at(-1)!) ?? 0) + 1)
      )
    }
  const best = (folder: string) =>
    [...names.get(sameName(folder))!].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0]
  return list.map((x) => {
    const path = [...folders(x.path).map(best), x.path.split('/').at(-1)].join('/')
    return path === x.path ? x : { ...x, path }
  })
}
export type FileChange = { path: string; kind: 'added' | 'removed' | 'changed' | 'program'; from?: string }

/** What one set of files has that the other has not. A file that only has another name is told as moved. */
export function changesOf(before: SkillEntry[], after: SkillEntry[]): FileChange[] {
  const old = new Map(before.map((x) => [x.path, x]))
  const now = new Map(after.map((x) => [x.path, x]))
  const gone = before.filter((x) => !now.has(x.path))
  const out: FileChange[] = []
  for (const x of after) {
    const was = old.get(x.path)
    if (!was) {
      const at = gone.findIndex((y) => y.hash === x.hash && x.size > 0)
      if (at >= 0) out.push({ path: x.path, kind: 'added', from: gone.splice(at, 1)[0].path })
      else out.push({ path: x.path, kind: 'added' })
    } else if (was.hash !== x.hash) out.push({ path: x.path, kind: 'changed' })
    else if (was.program !== x.program) out.push({ path: x.path, kind: 'program' })
  }
  out.push(...gone.map((x) => ({ path: x.path, kind: 'removed' as const })))
  return out.sort((a, b) => a.path.localeCompare(b.path))
}
/** SKILL.md first, then every folder before the files beside it, the way the tree shows them. */
export function inOrder<T extends { path: string }>(files: T[]) {
  const key = (x: T) => (x.path === 'SKILL.md' ? '' : sameName(x.path))
  return [...files].sort((a, b) => key(a).localeCompare(key(b)) || a.path.localeCompare(b.path))
}
