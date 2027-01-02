import { cleanPath, clashes, leftOut, sameName, skillFile, type SkillEntry } from './paths'

/** A file of a skill while it is worked on: kept already, or words that were only written now. */
export type Draft = SkillEntry | { path: string; text: string; program: boolean }
export type Row = { path: string; name: string; dir: boolean; depth: number }

/** The files as the lines of a tree: the SKILL.md first, then folders, then the files beside them. */
export function rowsOf(paths: string[], closed: ReadonlySet<string>): Row[] {
  const out: Row[] = []
  const walk = (folder: string, depth: number, list: string[]) => {
    const folders = new Map<string, string[]>()
    const files: string[] = []
    for (const path of list) {
      const rest = path.slice(folder.length)
      const at = rest.indexOf('/')
      if (at < 0) files.push(path)
      else folders.set(rest.slice(0, at), [...(folders.get(rest.slice(0, at)) ?? []), path])
    }
    const first = depth ? undefined : files.find((x) => x === skillFile)
    if (first) out.push({ path: first, name: first, dir: false, depth })
    for (const name of [...folders.keys()].sort(byName)) {
      const path = folder + name
      out.push({ path, name, dir: true, depth })
      if (!closed.has(path)) walk(path + '/', depth + 1, folders.get(name)!)
    }
    for (const path of files.sort(byName))
      if (path !== first) out.push({ path, name: path.slice(folder.length), dir: false, depth })
  }
  walk('', 0, paths)
  return out
}
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })
export const inside = (path: string, folder: string) => path === folder || path.startsWith(folder + '/')
export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/** Another name or place for a file, or for a folder with everything in it. */
export function moveFiles<T extends { path: string }>(files: T[], from: string, to: string): T[] {
  if (from === to) return files
  if (inside(skillFile, from)) throw Error('SKILL.md')
  // A folder cannot go into itself.
  if (to.startsWith(from + '/')) throw Error('Path')
  const rest = files.filter((x) => !inside(x.path, from))
  const moved = files
    .filter((x) => inside(x.path, from))
    .map((x) => ({ ...x, path: to + x.path.slice(from.length) }))
  const next = [...rest, ...moved]
  for (const x of moved) if (cleanPath(x.path) !== x.path || leftOut(x.path)) throw Error('Path')
  const paths = next.map((x) => x.path)
  if (new Set(paths).size < paths.length || clashes(paths).length) throw Error('Same name')
  return next
}
/** What comes from the disk takes the place of a file with the same name, even if it is written differently. */
export function addFiles<T extends { path: string }>(files: T[], fresh: T[], folder: string) {
  const known = new Map(files.map((x) => [sameName(x.path), x.path]))
  const placed = fresh.map((x) => {
    const path = (folder ? folder + '/' : '') + x.path
    return { ...x, path: known.get(sameName(path)) ?? path }
  })
  const names = new Set(placed.map((x) => x.path))
  const next = [...files.filter((x) => !names.has(x.path)), ...placed]
  if (clashes(next.map((x) => x.path)).length) throw Error('Same name')
  return { files: next, added: placed, replaced: files.filter((x) => names.has(x.path)).map((x) => x.path) }
}
const alike = (a?: Draft, b?: Draft) =>
  a === b ||
  (!!a &&
    !!b &&
    a.program === b.program &&
    ('text' in a ? 'text' in b && a.text === b.text : 'hash' in b && a.hash === b.hash))
/**
 * Does to the files of now what led from one state of them to another, such as a step back or a new version. What
 * the person wrote, added or removed since stays as it is.
 */
export function carryOver(now: Draft[], from: Draft[], to: Draft[]): Draft[] {
  const before = new Map(from.map((x) => [x.path, x]))
  const after = new Map(to.map((x) => [x.path, x]))
  const here = new Set(now.map((x) => x.path))
  const out = now.flatMap((x) => (alike(x, before.get(x.path)) ? (after.get(x.path) ?? []) : x))
  const names = new Set(out.map((x) => sameName(x.path)))
  for (const x of to)
    if (!here.has(x.path) && !before.has(x.path) && !names.has(sameName(x.path))) out.push(x)
  return out
}
/** Takes back what was done to one path, so that it is again as it was saved last. */
export function restoreFile<T extends { path: string }>(saved: T[], files: T[], path: string, from?: string) {
  const rest = files.filter((x) => x.path !== path)
  const old = saved.filter((x) => x.path === path || (from !== undefined && x.path === from))
  const next = [...rest, ...old.filter((x) => !rest.some((y) => y.path === x.path))]
  if (clashes(next.map((x) => x.path)).length) throw Error('Same name')
  return next
}
