import { createHash, randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { basename, join } from 'node:path'
import { readFront } from '../../core/skills/front'
import { inOrder } from '../../core/skills/merge'
import {
  checkEntries,
  clashes,
  cleanPath,
  folderName,
  leftOut,
  limits,
  skillFile,
  skillFolders,
  sameName,
  type SkillEntry
} from '../../core/skills/paths'
import { needsText, runsOf, type RunPart } from '../../core/skills/runs'
import { most, type Brought, type LeftOut, type SkillSource } from '../../shared/skills'
import { unpackArchive } from './archive'
import { entriesOf, hashOf, textOf, type Skills } from './store'

/** One file somewhere else. Its contents are only fetched once somebody wants them. */
type Found = {
  path: string
  kind: 'file' | 'link' | 'large'
  program: boolean
  size: number
  read: () => Promise<Buffer>
}
type Pack = Brought & { list: Found[]; entries?: SkillEntry[] }
type Stage = { id: string; source: SkillSource; packs: Pack[] }
/** A few at a time, because far away every single one takes its while. */
async function each<T, R>(list: T[], work: (x: T, i: number) => Promise<R>, at = 6) {
  const out: R[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(at, list.length) }, async () => {
      while (next < list.length) {
        const i = next++
        out[i] = await work(list[i], i)
      }
    })
  )
  return out
}
/**
 * Names in the form every system writes them. Those that do not work everywhere, or not beside another one, are
 * told apart. Nothing else has to stay outside because of them.
 */
function named(list: Found[]) {
  const left: LeftOut[] = []
  let fine = list.flatMap((x) => {
    const reason = why(x)
    try {
      if (!reason) return { ...x, path: cleanPath(x.path) }
    } catch {
      left.push({ path: x.path, why: 'name' })
      return []
    }
    left.push({ path: x.path, why: reason })
    return []
  })
  // The SKILL.md comes first, so that it is never the one that has to go.
  fine.sort((a, b) => Number(b.path === skillFile) - Number(a.path === skillFile))
  const twice = new Set(clashes(fine.map((x) => x.path)))
  const seen = new Set<string>()
  fine = fine.filter((x) => {
    const out = (twice.has(x.path) && clashes([...seen, x.path]).length > 0) || seen.has(x.path)
    if (out) left.push({ path: x.path, why: 'name' })
    else seen.add(x.path)
    return !out
  })
  return { fine, left }
}
const seen = 20000
const why = (x: Found): LeftOut['why'] | undefined =>
  leftOut(x.path) ? 'private' : x.kind === 'link' ? 'link' : x.kind === 'large' ? 'large' : undefined

/** Everything below a folder. Links are told and never followed, and private folders are not even opened. */
export async function filesBelow(root: string) {
  const out: Found[] = []
  const walk = async (folder: string, before: string) => {
    for (const x of await fs.promises.readdir(folder, { withFileTypes: true })) {
      if (out.length >= seen) throw Error('Too many files')
      const path = before + x.name
      const full = join(folder, x.name)
      if (x.isDirectory() && !leftOut(path)) {
        await walk(full, path + '/')
        continue
      }
      const stat = await fs.promises.lstat(full)
      const plain = stat.isFile()
      out.push({
        path,
        kind: x.isDirectory() || plain ? (stat.size > limits.file ? 'large' : 'file') : 'link',
        program: plain && process.platform !== 'win32' && !!(stat.mode & 0o100),
        size: plain ? stat.size : 0,
        read: () => readPlain(full)
      })
    }
  }
  await walk(root, '')
  return out
}
/** Reads a file only if it still is one, so that a link put in its place meanwhile leads nowhere. */
export async function readPlain(file: string) {
  const handle = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
  try {
    const stat = await handle.stat()
    if (!stat.isFile()) throw Error('File changed')
    if (stat.size > limits.file) throw Error('Too large')
    return await handle.readFile()
  } finally {
    await handle.close()
  }
}
const archived = /\.(?:zip|skill|tar|tgz|tar\.gz)$/i

export async function inArchive(file: string): Promise<Found[]> {
  const stat = await fs.promises.stat(file)
  if (stat.size > limits.all) throw Error('Too large')
  return fromArchive(await fs.promises.readFile(file))
}
export async function fromArchive(data: Buffer): Promise<Found[]> {
  const list = await unpackArchive(data)
  return list.map((x) => {
    const parts = x.path.replaceAll('\\', '/').split('/')
    // An archive that reaches out of its folder was made to do harm. Nothing of it is taken.
    if (/^(?:[\\/]|[a-z]:)/i.test(x.path) || parts.includes('..'))
      throw Error('The archive points outside of itself.')
    return {
      path: parts.filter((y) => y && y !== '.').join('/'),
      kind: x.kind,
      program: x.program,
      size: x.data.length,
      read: async () => x.data
    }
  })
}

/** Skills from somewhere else. They are looked at first, and come in only after the person saw what they bring. */
export function bringer(store: Skills, texts: () => { ref: string; name: string }[]) {
  const stages = new Map<string, Stage>()

  async function keep(list: Found[]) {
    const { fine, left } = named(list)
    return {
      entries: inOrder(await each(fine, async (x) => store.entry(x.path, await x.read(), x.program))),
      left
    }
  }
  async function stage(source: SkillSource, list: Found[], called: string) {
    const files = list.filter((x) => !leftOut(x.path) && x.kind === 'file')
    // Earlier versions wrote the name of the file in small letters.
    for (const x of files)
      if (/(?:^|\/)skill\.md$/i.test(x.path)) x.path = x.path.slice(0, -skillFile.length) + skillFile
    let roots = skillFolders(files.map((x) => x.path))
    if (!roots.length && files.length === 1 && /\.(?:md|markdown|txt)$/i.test(files[0].path)) {
      called = basename(files[0].path).replace(/\.\w+$/, '')
      files[0].path = skillFile
      roots = ['']
    }
    if (!roots.length) throw Error('There is no SKILL.md in it.')
    const known = new Map(texts().map((x) => [x.name.toLowerCase(), { ref: x.ref, name: x.name }]))
    for (const x of store.all()) known.set(x.name.toLowerCase(), { ref: x.id, name: x.name })
    const packs = await each(roots.slice(0, most), async (root): Promise<Pack> => {
      const own = list.filter((x) => x.path.startsWith(root))
      const { fine, left } = named(own.map((x) => ({ ...x, path: x.path.slice(root.length) })))
      const main = fine.find((x) => x.path === skillFile)
      const text = main && textOf(await main.read())
      const front = readFront(text ?? '')
      const name = front.name || root.slice(0, -1).split('/').pop()?.normalize('NFC') || called
      const pack: Pack = {
        key: root,
        name,
        description: front.description,
        files: inOrder(fine.map(({ path, size, program }) => ({ path, size, program }))),
        left,
        list: fine
      }
      try {
        checkEntries(pack.files)
        if (text === undefined) throw Error('The SKILL.md is no plain text.')
      } catch (e) {
        pack.trouble = e instanceof Error ? e.message : 'File'
      }
      const there = known.get(name.toLowerCase())
      if (there)
        pack.there = {
          ...there,
          same: source.kind !== 'github' && there.ref.length === 36 && (await equal(there.ref, fine))
        }
      return pack
    })
    /** The same names and sizes first, because reading everything is only worth it then. */
    async function equal(id: string, taken: Found[]) {
      const now = entriesOf(store.version(id, store.get(id).version).files)
      const key = (list: { path: string; size: number }[]) =>
        JSON.stringify(list.map((x) => [x.path, x.size]).sort())
      if (key(now) !== key(taken)) return false
      for (const x of taken)
        if (hashOf(await x.read()) !== now.find((y) => y.path === x.path)?.hash) return false
      return true
    }
    const id = randomUUID()
    stages.set(id, { id, source, packs })
    // Only the latest few stay, because every one of them may hold a whole archive.
    for (const old of [...stages.keys()].slice(0, -3)) stages.delete(old)
    return {
      id,
      source,
      ...(roots.length > most && { more: roots.length - most }),
      found: packs.map((pack): Brought => {
        const { list: _list, entries: _entries, ...shown } = pack
        return shown
      })
    }
  }
  return {
    keep,
    leave: (id: string) => stages.delete(id),
    async paths(paths: string[]) {
      const list: Found[] = []
      const taken = new Set<string>()
      /** Two folders of one name are still two skills. */
      const apart = (name: string) => {
        let free = name
        for (let n = 2; taken.has(sameName(free)); n++) free = name + ' ' + n
        taken.add(sameName(free))
        return free + '/'
      }
      let called = ''
      for (const path of paths) {
        const stat = await fs.promises.stat(path)
        const name = basename(path)
        called ||= name.replace(archived, '')
        // Several things at once stay apart below their own names.
        const below = paths.length > 1 ? apart(folderName(name.replace(archived, ''))) : ''
        const found = stat.isDirectory()
          ? await filesBelow(await fs.promises.realpath(path))
          : archived.test(name)
            ? await inArchive(path)
            : [
                {
                  path: paths.length > 1 && /\.(?:md|markdown|txt)$/i.test(name) ? skillFile : name,
                  kind: 'file' as const,
                  program: false,
                  size: stat.size,
                  read: () => readPlain(path)
                }
              ]
        list.push(...found.map((x) => ({ ...x, path: below + x.path })))
      }
      const from = paths.map((x) => basename(x)).join(' · ')
      return stage({ kind: 'file', from: from.slice(0, 300) }, list, called)
    },
    text: (text: string) =>
      stage(
        { kind: 'text' },
        [
          {
            path: skillFile,
            kind: 'file',
            program: false,
            size: Buffer.byteLength(text),
            read: async () => Buffer.from(text)
          }
        ],
        'Skill'
      ),
    async spot(from: string, folders: string[]) {
      const list: Found[] = []
      for (const folder of folders) {
        const root = await fs.promises.realpath(folder)
        list.push(...(await filesBelow(root)).map((x) => ({ ...x, path: basename(folder) + '/' + x.path })))
      }
      return stage({ kind: 'spot', from }, list, 'Skill')
    },
    github: async (url: string, api: GitHub) => {
      const { list, from, called } = await fromGitHub(url, api)
      return stage({ kind: 'github', from }, list, called)
    },
    /** Fetches what was chosen and tells what it could do. Nothing of it is a skill yet. */
    async fetch(id: string, keys: string[]) {
      const stage = stages.get(id)
      if (!stage) throw Error('Look at it once more.')
      const packs: (Pack & { entries: SkillEntry[]; runs: RunPart[] })[] = []
      for (const key of keys) {
        const pack = stage.packs.find((x) => x.key === key)
        if (!pack || pack.trouble) throw Error('Look at it once more.')
        pack.entries ??= (await keep(pack.list)).entries
        packs.push({ ...pack, entries: pack.entries, runs: await runsIn(store, pack.entries) })
      }
      return { source: stage.source, packs }
    }
  }
}
export async function runsIn(store: Skills, entries: SkillEntry[]) {
  const files = []
  for (const x of entries)
    files.push({
      ...x,
      text: needsText(x.path) ? await store.readText(x) : undefined,
      starts: await store.starts(x)
    })
  return runsOf(files)
}
/** Stands for exactly what the person was shown. Anything else has to be asked again. */
export const trustOf = (...what: unknown[]) => hashOf(JSON.stringify(what))

export type GitHub = {
  api: string
  raw: string
  /** How long one answer may take, in milliseconds. */
  wait?: number
}
export const github: GitHub = { api: 'https://api.github.com', raw: 'https://raw.githubusercontent.com' }

/** The folder an address of GitHub means. A branch may have slashes, so where it ends is asked and not guessed. */
export function readAddress(raw: string) {
  const text = raw.trim().replace(/^git@github\.com:/i, 'https://github.com/')
  const short = /^[\w.-]+\/[\w.-]+$/.test(text)
  let url: URL
  try {
    url = new URL(
      short ? 'https://github.com/' + text : /^[a-z]+:\/\//i.test(text) ? text : 'https://' + text
    )
  } catch {
    throw Error('This is no address of GitHub.')
  }
  const [owner, repo, kind, ...rest] = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const name = repo?.replace(/\.git$/, '')
  const fine = (x?: string): x is string => !!x && /^[\w.-]+$/.test(x) && !/^\.+$/.test(x)
  if (
    url.protocol !== 'https:' ||
    !/^(?:www\.)?github\.com$/i.test(url.hostname) ||
    url.username ||
    url.port ||
    !fine(owner) ||
    !fine(name) ||
    (kind && !['tree', 'blob'].includes(kind)) ||
    rest.some((x) => x === '..' || x === '.')
  )
    throw Error('This is no address of GitHub.')
  return { owner, name, rest }
}
async function fromGitHub(address: string, { api, raw, wait = 120000 }: GitHub) {
  const { owner, name, rest } = readAddress(address)
  /** Every request has its own time. Files are only fetched once the person has decided, which may take long. */
  async function load(url: string, accept: string, most: number) {
    const signal = AbortSignal.timeout(wait)
    for (let i = 0; i < 3; i++) {
      const reply = await fetch(url, {
        headers: { Accept: accept, 'User-Agent': 'Shikaki' },
        redirect: 'manual',
        signal
      })
      if (reply.status >= 300 && reply.status < 400) {
        const next = new URL(reply.headers.get('location') ?? '', url)
        // A repository may have moved, but never to another server.
        if (next.origin !== new URL(url).origin) throw Error('This is no address of GitHub.')
        url = next.href
        continue
      }
      if (reply.status === 403 || reply.status === 429)
        throw Error('GitHub asks to wait. Try again in an hour.')
      if (!reply.ok || !reply.body) return
      const parts: Uint8Array[] = []
      let size = 0
      for await (const part of reply.body) {
        size += part.length
        if (size > most) throw Error('Too large')
        parts.push(part)
      }
      return Buffer.concat(parts)
    }
    return
  }
  const base = `${api}/repos/${owner}/${name}`
  const json = 'application/vnd.github+json'
  const commit = async (ref: string) => {
    const found = await load(
      `${base}/commits/${ref.split('/').map(encodeURIComponent).join('/')}`,
      'application/vnd.github.sha',
      1000
    )
    const sha = found?.toString().trim()
    return sha && /^[a-f0-9]{40}$/.test(sha) ? sha : undefined
  }
  let sha: string | undefined
  let folder = ''
  if (rest.length) {
    for (let i = 1; i <= Math.min(rest.length, 6) && !sha; i++) {
      sha = await commit(rest.slice(0, i).join('/'))
      if (sha) folder = rest.slice(i).join('/')
    }
  } else sha = await commit('HEAD')
  if (!sha) throw Error('No such repository')
  // The address of a SKILL.md means the folder around it.
  if (/(?:^|\/)skill\.md$/i.test(folder)) folder = folder.split('/').slice(0, -1).join('/')
  const where = folder ? encodeURIComponent(`${sha}:${folder}`) : sha
  const listed = await load(`${base}/git/trees/${where}?recursive=1`, json, 40 * 1024 * 1024)
  if (!listed) throw Error('No such repository')
  const tree = JSON.parse(listed.toString()) as {
    truncated?: boolean
    tree?: { path?: unknown; mode?: unknown; type?: unknown; size?: unknown; sha?: unknown }[]
  }
  if (tree.truncated) throw Error('The repository is too large. Give the address of the folder of the skill.')
  const list = (tree.tree ?? []).flatMap((x): Found | [] => {
    if (typeof x.path !== 'string' || (x.type !== 'blob' && x.type !== 'commit')) return []
    const path = x.path
    const size = Number(x.size) || 0
    const full = (folder ? folder + '/' : '') + path
    return {
      path,
      kind: x.mode === '120000' || x.type === 'commit' ? 'link' : size > limits.file ? 'large' : 'file',
      program: x.mode === '100755',
      size,
      read: async () => {
        const data = await load(
          `${raw}/${owner}/${name}/${sha}/${full.split('/').map(encodeURIComponent).join('/')}`,
          '*/*',
          limits.file
        )
        // What arrives has to be what the list of the repository promised.
        const id = data && createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex')
        if (!data || id !== x.sha) throw Error('fetch failed')
        return data
      }
    }
  })
  return {
    list,
    from: `https://github.com/${owner}/${name}` + (folder ? `/tree/${sha}/${folder}` : ''),
    called: folder.split('/').pop() || name
  }
}
