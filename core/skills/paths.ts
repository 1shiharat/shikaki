/** The file every skill begins with. Agents look for exactly this name. */
export const skillFile = 'SKILL.md'
export const limits = {
  file: 50 * 1024 * 1024,
  all: 200 * 1024 * 1024,
  files: 3000,
  path: 240,
  /** What can be written in the app, and what two sides can be joined line by line. */
  text: 1024 * 1024,
  /** How many skills go with one request. */
  chosen: 8,
  note: 500
}
export type SkillEntry = { path: string; hash: string; size: number; program: boolean }

const reserved = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i
/** Characters nobody sees, which could make one name pass for another. */
const unseen = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/

/** A path below the folder of a skill that means the same on every system. Anything else is refused. */
export function cleanPath(raw: string) {
  const path = raw
    .normalize('NFC')
    .replaceAll('\\', '/')
    .replace(/^(?:\.\/)+/, '')
  const parts = path.split('/')
  if (
    !path ||
    path.length > limits.path ||
    unseen.test(path) ||
    parts.some(
      (x) =>
        !x ||
        x === '.' ||
        x === '..' ||
        /[. ]$/.test(x) ||
        /[<>:"|?*\x00-\x1f\x7f]/.test(x) ||
        reserved.test(x)
    )
  )
    throw Error('Path')
  return path
}
export const isCleanPath = (path: string) => {
  try {
    return cleanPath(path) === path
  } catch {
    return false
  }
}
const junk = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  '__macosx',
  '.ds_store',
  'thumbs.db',
  'desktop.ini',
  '__pycache__',
  '.venv',
  '.ssh',
  '.aws',
  '.netrc',
  '.npmrc'
])
/** What never becomes part of a skill: keys of the person, histories, and what was downloaded. */
export function leftOut(path: string) {
  return path.split(/[\\/]/).some((part) => {
    const name = part
      .normalize('NFKC')
      .replace(new RegExp(unseen, 'g'), '')
      .replace(/[. ]+$/, '')
      .toLowerCase()
    return junk.has(name) || (/^\.env(?:$|[.\-_])/.test(name) && !/\.(?:example|sample|template)$/.test(name))
  })
}
/** The same for a system that does not tell capitals apart. */
export const sameName = (path: string) => path.normalize('NFC').toLowerCase()

/** Names that could not stand beside each other on every system, or a file where a folder has to be. */
export function clashes(paths: string[]) {
  const files = new Map<string, string>()
  const folders = new Map<string, string>()
  const found = new Set<string>()
  for (const path of paths) {
    const key = sameName(path)
    if (files.has(key)) found.add(path)
    files.set(key, path)
    const parts = path.split('/')
    for (let i = 1; i < parts.length; i++) {
      const folder = parts.slice(0, i).join('/')
      const known = folders.get(sameName(folder))
      if (known !== undefined && known !== folder) found.add(path)
      folders.set(sameName(folder), folder)
    }
  }
  for (const [key, path] of files) if (folders.has(key)) found.add(path)
  return [...found]
}
/** Everything a set of files has to fulfil before it is kept, sent or written anywhere. */
export function checkEntries(list: Pick<SkillEntry, 'path' | 'size'>[]) {
  if (list.length > limits.files) throw Error('Too many files')
  if (list.some((x) => x.size > limits.file) || list.reduce((sum, x) => sum + x.size, 0) > limits.all)
    throw Error('Too large')
  for (const x of list) if (!isCleanPath(x.path) || leftOut(x.path)) throw Error('Path')
  if (clashes(list.map((x) => x.path)).length) throw Error('Same name')
  if (!list.some((x) => x.path === skillFile)) throw Error('SKILL.md')
}
/** One folder around everything is how archives are usually packed. The skill begins inside. */
export function wrapper(paths: string[]) {
  const first = paths[0]?.split('/')[0]
  return first && paths.every((x) => x.startsWith(first + '/')) ? first + '/' : ''
}
/** The folders that hold a SKILL.md, the outermost ones only. An empty name is the top. */
export function skillFolders(paths: string[]) {
  const found = paths
    .filter((x) => x === skillFile || x.endsWith('/' + skillFile))
    .map((x) => x.slice(0, -skillFile.length))
    .sort((a, b) => a.length - b.length)
  const outer: string[] = []
  for (const x of found) if (!outer.some((y) => x.startsWith(y))) outer.push(x)
  return outer.sort((a, b) => a.localeCompare(b))
}
/** A folder name for a skill. Letters of every language stay, because people look for them. */
export function folderName(name: string) {
  const plain = name
    .normalize('NFC')
    .replace(new RegExp(unseen, 'g'), '')
    .replace(/[<>:"|?*\\/\x00-\x1f\x7f\s]+/g, '-')
    .replace(/^[.\-]+|[.\- ]+$/g, '')
    .slice(0, 80)
    .replace(/[.\- ]+$/, '')
  return !plain || reserved.test(plain) || leftOut(plain) ? 'skill' + (plain ? '-' + plain : '') : plain
}
