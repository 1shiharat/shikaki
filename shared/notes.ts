import { z } from 'zod'
import { noteCommand } from '../core/notes/commands'
import { mostShapes, shape, type Shape } from '../core/notes/picture'
import { draft, facts, most, opened, type NoteRow, type Opened, type Size } from '../core/notes/shape'
import type { Note } from '../core/notes/shape'

/** The two ways to write on a page: on its parts, and on a picture of it. */
export type NoteMode = 'notes' | 'still'
export const mostPicture = 11_200_000
export const picture = z
  .string()
  .max(mostPicture)
  .regex(/^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/=]+$/)
const pictures = z.array(picture).max(most.pictures)
const id = z.uuid()
/** Which of the pages that stood there is meant. What was asked about one is never answered by the next. */
const doc = z.number().int().positive()
/** What the layer above a page can ask for. Everything else is refused. */
export const noteAsks = {
  hello: z.strictObject({}),
  page: z.strictObject({ doc, command: noteCommand }),
  /** What waits on a page since somebody was there the last time. `open` is what the layer still shows. */
  arrived: z.strictObject({ doc, open: id.optional() }),
  /** Every change of what is being written, so that it outlives its page and the layer. */
  hold: z.strictObject({ doc, draft: opened, pictures: pictures.optional() }),
  letGo: z.strictObject({ id }),
  /** Goes on with one that waits. When that is on another page, it goes there first. */
  resume: z.strictObject({ id }),
  sketch: z.strictObject({ doc, shapes: z.array(shape).max(mostShapes) }),
  /** From here on what was held is a note. */
  save: z.strictObject({ id, draft, facts }),
  rewrite: z.strictObject({ id }),
  remove: z.strictObject({ id }),
  clear: z.strictObject({}),
  /** The cut-out and everything the person added, in full size. */
  pictures: z.strictObject({ id }),
  open: z.strictObject({ url: z.string().max(4096) }),
  hand: z.strictObject({}),
  /** What was written on a picture of the page. */
  drawn: z.strictObject({ picture }),
  copy: z.strictObject({
    text: z
      .string()
      .min(1)
      .max(most.handed + 4096)
  }),
  wheel: z.strictObject({
    x: z.number().finite(),
    y: z.number().finite(),
    dx: z.number().finite().min(-1e5).max(1e5),
    dy: z.number().finite().min(-1e5).max(1e5),
    from: z.strictObject({ width: z.number().positive(), height: z.number().positive() })
  }),
  end: z.strictObject({}),
  swap: z.strictObject({ mode: z.enum(['notes', 'still']) })
}
export type NoteAsk = keyof typeof noteAsks
export type NotePayload<K extends NoteAsk> = z.input<(typeof noteAsks)[K]>

export type NoteState = {
  mode: NoteMode
  url: string
  host: string
  /** Another number for every page, whose elements are not the ones of before. */
  doc: number
  screen?: Size
  notes: NoteRow[]
  /** Notes that are not finished and not open anywhere. The latest comes first. */
  waiting: { id: string; url: string; comment: string }[]
  /** What is drawn on. */
  still?: string
}
/** One that is gone on with. `old` are the pictures of the note it changes. */
export type Found = { draft: Opened; pictures: string[]; old: string[]; note?: Note }
export type Handed = {
  /** `late` means that nobody took it, and that nothing was put away. */
  to: 'chat' | 'clipboard' | 'late'
  count: number
  /** Notes for which there was no room. */
  rest: number
  /** Notes of which only the words went. They stay, or their pictures would be lost. */
  stay: number
  /** Pictures taken by the app that did not go along. */
  left: number
  /** The AI cannot look at pictures. */
  blind: boolean
}
/** Without a reason it was kept. `again` tells that the note it changed was gone, so that it is a new one. */
export type Saved = { why?: 'full' | 'sites' | 'pictures'; again?: boolean }
export type NoteReplies = {
  hello: NoteState
  page: unknown
  arrived: { found?: Found; shapes: Shape[] }
  /** Whether there was room for its pictures. */
  hold: { room: boolean }
  letGo: void
  resume: Found | undefined
  sketch: void
  save: Saved
  rewrite: Saved
  remove: void
  clear: void
  pictures: string[]
  open: void
  hand: Handed
  drawn: Handed
  copy: void
  wheel: void
  end: void
  swap: void
}
export type NoteNews =
  | { kind: 'state'; state: NoteState }
  /** The note was kept, but the app could take no picture of its place. */
  | { kind: 'plain' }
export type NoteBridge = {
  ask: <K extends NoteAsk>(ask: K, payload: NotePayload<K>) => Promise<NoteReplies[K]>
  listen: (then: (news: NoteNews) => void) => void
}
/** How much the draft of a conversation still takes. */
export const noteRoom = z.strictObject({
  /** Pictures, and how long all of them may be together. */
  pictures: z.number().int().min(0).max(100),
  size: z.number().int().min(0),
  /** Its AI cannot look at pictures. */
  blind: z.boolean()
})
export type NoteRoom = z.infer<typeof noteRoom>
/** What the window is given to put into the draft of a conversation. */
export type NoteParcel = {
  /** In their order, each with its number on the page. */
  notes: Note[]
  numbers: Record<string, number>
  host: string
  /** Under which name each goes along, and which note it belongs to. */
  pictures: { name: string; src: string; note?: string }[]
}
