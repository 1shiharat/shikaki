import type { Shape } from '../../core/notes/picture'
import { pageOf, sameSize, type Note, type Opened, type Size } from '../../core/notes/shape'
import type { NotePlace } from './noteBook'

/** One page that stood there, for as long as something can still be said about it. */
export type Doc = { number: number; url: string; place: NotePlace; screen?: Size }
export type Draft = {
  now: Opened
  /** Where it was begun. It stays there, wherever its tab goes. */
  at: Doc
  /** The note it changes as it was then, should that be gone when it is saved. */
  from?: { note: Note; cut?: string; more: string[] }
}
const mostDocs = 200
const mostDrafts = 300
export const nameOf = ({ profile, origin }: NotePlace) => profile + ' ' + origin
const sketchKey = ({ place, url, screen }: Doc) =>
  JSON.stringify([nameOf(place), pageOf(url), screen?.width, screen?.height])

/**
 * What is being written and is not a note yet. It is held here, because a page and the layer above it can go at
 * any moment. Nothing of it is written down, and it goes when the person throws it away.
 */
export function noteDrafts() {
  const docs = new Map<number, Doc>()
  const drafts = new Map<string, Draft>()
  const sketches = new Map<string, { at: Doc; shapes: Shape[] }>()
  let count = 0
  const trim = <K>(map: Map<K, unknown>, most: number) => {
    for (const old of map.keys()) if (map.size > most) map.delete(old)
  }
  return {
    doc(at: Omit<Doc, 'number'>) {
      const made: Doc = { ...at, number: ++count }
      docs.set(made.number, made)
      trim(docs, mostDocs)
      return made
    },
    docOf: (number: number) => docs.get(number),
    get: (id: string) => drafts.get(id),
    put(now: Opened, at: Doc, from?: Draft['from']) {
      const known = drafts.get(now.id)
      drafts.delete(now.id)
      drafts.set(now.id, known ? { ...known, now } : { now, at, from })
      trim(drafts, mostDrafts)
    },
    drop: (id: string) => drafts.delete(id),
    /** The latest one of a page that nobody is writing at the moment. */
    of: ({ place, url, screen }: Doc, taken: Set<string>, first?: string) => {
      const here = [...drafts.values()].filter(
        ({ now, at }) =>
          !taken.has(now.id) &&
          nameOf(at.place) === nameOf(place) &&
          pageOf(at.url) === pageOf(url) &&
          sameSize(at.screen, screen)
      )
      return here.find((x) => x.now.id === first) ?? here.at(-1)
    },
    waiting: (place: NotePlace, taken: Set<string>) =>
      [...drafts.values()]
        .filter(({ now, at }) => !taken.has(now.id) && nameOf(at.place) === nameOf(place))
        .map(({ now, at }) => ({ id: now.id, url: at.url, comment: now.comment.slice(0, 200) }))
        .reverse(),
    sketch(at: Doc, shapes: Shape[]) {
      const key = sketchKey(at)
      sketches.delete(key)
      if (shapes.length) sketches.set(key, { at, shapes })
      trim(sketches, mostDrafts)
    },
    sketched: (at: Doc) => sketches.get(sketchKey(at))?.shapes ?? [],
    /** Answers with the drafts that went, whose pictures have to go as well. */
    forget(which: (place: NotePlace) => boolean) {
      const gone = [...drafts].filter(([, x]) => which(x.at.place)).map(([id]) => id)
      for (const id of gone) drafts.delete(id)
      for (const [key, { at }] of sketches) if (which(at.place)) sketches.delete(key)
      return gone
    }
  }
}
export type NoteDrafts = ReturnType<typeof noteDrafts>
