import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { most, note, type Note } from '../../core/notes/shape'

/** Notes belong to a site in one of the places where sign-ins are kept apart. */
export type NotePlace = { profile: string; origin: string; secret: boolean }
const mostSites = 200
const stored = z.strictObject({
  version: z.literal(1),
  sites: z
    .array(
      z.strictObject({
        profile: z.string().max(100),
        origin: z.string().max(300),
        notes: z.array(note).max(most.notes)
      })
    )
    .max(mostSites)
})
const keyOf = ({ profile, origin }: NotePlace) => JSON.stringify([profile, origin])

/** What was written on pages. That of secret pages is never written down and goes with them. */
export function noteBook(file: string) {
  const kept = new Map<string, NotePlace & { notes: Note[] }>()
  let timer: NodeJS.Timeout | undefined
  try {
    const { sites } = stored.parse(JSON.parse(readFileSync(file, 'utf8')))
    for (const site of sites) kept.set(keyOf({ ...site, secret: false }), { ...site, secret: false })
  } catch (e) {
    // What cannot be read is laid aside instead of being written over.
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') setAside()
  }
  function setAside() {
    try {
      renameSync(file, file + '.damaged')
    } catch {
      return
    }
  }
  // All at once, so that what was written last is there even when the app ends right after it.
  function write() {
    const sites = [...kept.values()]
      .filter((x) => !x.secret)
      .map(({ profile, origin, notes }) => ({ profile, origin, notes }))
    mkdirSync(path.dirname(file), { recursive: true })
    const draft = `${file}.${process.pid}.tmp`
    try {
      writeFileSync(draft, JSON.stringify({ version: 1, sites }), { mode: 0o600 })
      renameSync(draft, file)
    } finally {
      rmSync(draft, { force: true })
    }
  }
  function flush() {
    if (!timer) return
    clearTimeout(timer)
    timer = undefined
    try {
      write()
    } catch {
      // A full disk does not take along what is in memory, and the next change tries again.
      return
    }
  }
  function later() {
    timer ??= setTimeout(flush, 200)
  }
  function drop(which: (place: NotePlace) => boolean) {
    const gone: Note[] = []
    for (const [key, site] of kept) {
      if (!which(site)) continue
      kept.delete(key)
      gone.push(...site.notes)
    }
    if (gone.length) later()
    return gone.map((x) => x.id)
  }
  return {
    of: (place: NotePlace) => kept.get(keyOf(place))?.notes ?? [],
    /** Nothing makes way for one more site, because all of it was written by the person. */
    room: (place: NotePlace) => kept.has(keyOf(place)) || kept.size < mostSites,
    put(place: NotePlace, notes: Note[]) {
      const key = keyOf(place)
      if (notes.length > most.notes || (!kept.has(key) && kept.size >= mostSites)) throw Error('Full')
      kept.delete(key)
      if (notes.length) kept.set(key, { ...place, notes })
      if (!place.secret) later()
    },
    /** Answers with the notes that went, whose pictures have to go as well. */
    drop,
    flush
  }
}
export type NoteBook = ReturnType<typeof noteBook>
