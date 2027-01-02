import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { dirname, join } from 'node:path'
import { cleanPath, leftOut, limits, sameName } from '../../core/skills/paths'
import { retryLock } from '../files/documents'
import { readPlain } from './bring'
import { hashOf } from './store'

export const lstat = (path: string) => fs.lstatSync(path, { throwIfNoEntry: false })
export const below = (folder: string, path: string) => (path ? join(folder, ...path.split('/')) : folder)

/** What lies at one path below a folder. `at` is the first thing on the way that is in the way. */
export type Lies =
  | { kind: 'none' }
  | { kind: 'file'; at: string; hash: string; size: number; program: boolean; id: string }
  /** A link, a folder, or a file nobody can read. */
  | { kind: 'other'; at: string; why: 'link' | 'unreadable' }

/** Looks without ever following a link, and without failing over what cannot be read. */
export async function lies(folder: string, path: string): Promise<Lies> {
  const parts = path.split('/')
  for (let i = 1; i <= parts.length; i++) {
    const at = parts.slice(0, i).join('/')
    const last = i === parts.length
    try {
      const stat = lstat(below(folder, at))
      if (!stat) return { kind: 'none' }
      if (!last && stat.isDirectory()) continue
      if (!last || !stat.isFile()) return { kind: 'other', at, why: 'link' }
      const data = await readPlain(below(folder, at))
      return {
        kind: 'file',
        at,
        hash: hashOf(data),
        size: data.length,
        program: !!(stat.mode & 0o100),
        id: stat.dev + ':' + stat.ino
      }
    } catch {
      return { kind: 'other', at, why: 'unreadable' }
    }
  }
  return { kind: 'none' }
}
export type Other = {
  path: string
  why?: 'private' | 'link' | 'name' | 'large' | 'unreadable'
  program: boolean
}
const system = new Set(['.ds_store', 'thumbs.db', 'desktop.ini'])

/** Everything in a folder that is not among the given files. Private folders are named and not opened. */
export async function othersIn(folder: string, own: string[]): Promise<Other[]> {
  const known = new Map(own.map((x) => [sameName(x), x]))
  const out: Other[] = []
  const walk = async (before: string) => {
    let list: fs.Dirent[]
    try {
      list = await fs.promises.readdir(below(folder, before.slice(0, -1)), { withFileTypes: true })
    } catch {
      out.push({ path: before.slice(0, -1), why: 'unreadable', program: false })
      return
    }
    for (const x of list) {
      const path = before + x.name
      if (out.length >= limits.files || (!before && system.has(x.name.toLowerCase()))) continue
      if (x.isDirectory() && !leftOut(path)) {
        await walk(path + '/')
        continue
      }
      const stat = x.isFile() ? lstat(below(folder, path)) : undefined
      const mine = stat && known.get(sameName(path))
      // Where capitals make a difference, one that is only written differently is another file.
      if (mine && lstat(below(folder, mine))?.ino === stat.ino) continue
      const why = leftOut(path)
        ? 'private'
        : !stat
          ? 'link'
          : !isPlain(path)
            ? 'name'
            : stat.size > limits.file
              ? 'large'
              : undefined
      out.push({ path, ...(why && { why }), program: !!stat && !!(stat.mode & 0o100) })
    }
  }
  await walk('')
  return out
}
function isPlain(path: string) {
  try {
    return !!cleanPath(path)
  } catch {
    return false
  }
}

/** Another disk cannot take a file by its name, so there it is copied before the first one goes. */
async function move(from: string, to: string) {
  await fs.promises.mkdir(dirname(to), { recursive: true })
  try {
    await retryLock(() => fs.promises.rename(from, to))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
    const copy = { recursive: true, verbatimSymlinks: true, preserveTimestamps: true, force: true }
    let copied = false
    try {
      await fs.promises.cp(from, to, copy)
      copied = true
      await fs.promises.rm(from, { recursive: true, force: true })
    } catch (error) {
      if (copied) await fs.promises.cp(to, from, copy)
      await quietly(to)
      throw error
    }
  }
}
/** The folders on the way that are not there, the outermost first. */
export function missing(folder: string) {
  const out: string[] = []
  for (let at = folder; !fs.existsSync(at); at = dirname(at)) out.unshift(at)
  return out
}
export const quietly = (path: string) =>
  fs.promises.rm(path, { recursive: true, force: true }).catch(() => undefined)

/** Something that makes room. What belongs to the person is kept, the rest only until everything went well. */
export type Out = { at: string; mine: boolean; hash?: string }
export type Put = { path: string; from: string }

/**
 * Takes things out of a folder and puts others in, and then lets the database know. When any of it fails,
 * everything lies again where it did before. The error says whether that worked.
 */
export async function carry(x: {
  target: string
  out: Out[]
  put: Put[]
  /** Where things of the person go, and where the others wait. Neither is in a folder an AI reads. */
  keep: string
  wait: string
  commit: () => void
}) {
  const undo: (() => Promise<unknown>)[] = []
  const go = async (from: string, to: string) => {
    await move(from, to)
    undo.push(() => move(to, from))
  }
  /** Folders that were not there before, so that they can go again. */
  const ready = async (folder: string) => {
    const made = missing(folder)
    await fs.promises.mkdir(folder, { recursive: true })
    for (const at of made) undo.push(() => fs.promises.rmdir(at))
  }
  try {
    for (const { at, mine, hash } of x.out) {
      const to = below(mine ? x.wait : x.keep, at)
      await go(below(x.target, at), to)
      // It may have been changed after it was looked at.
      if (hash && hashOf(await readPlain(to)) !== hash) throw Error('File changed')
    }
    for (const { at } of x.out)
      for (let i = at.lastIndexOf('/'); i > 0; i = at.lastIndexOf('/', i - 1))
        // A folder goes with the last file in it, and stays with anything else.
        if (
          !(await fs.promises
            .rmdir(below(x.target, at.slice(0, i)))
            .then(() => true)
            .catch(() => false))
        )
          break
    for (const { path, from } of x.put) {
      const to = below(x.target, path)
      await ready(dirname(to))
      if (lstat(to)) throw Error('File changed')
      await go(from, to)
    }
    x.commit()
  } catch (error) {
    let whole = true
    for (const step of undo.reverse()) await step().catch(() => (whole = false))
    throw Object.assign(error instanceof Error ? error : Error(String(error)), { whole })
  }
}
export const aside = () => '.shikaki-' + randomUUID()
