import { z } from 'zod'
import {
  learning,
  limits,
  memoryKinds,
  ownKinds,
  type Learning,
  type Memory,
  type OwnKind,
  type Source
} from '../core/knowledge/model'

const id = z.number().int().positive()
const memory = z.string().trim().min(1).max(limits.memory)
const own = z.string().trim().min(1).max(limits.own)
const time = z.number().int().positive()
const title = z.string().trim().min(1).max(limits.title)
/** What can be done with everything Shikaki keeps for one folder. */
export const placeCommand = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('get') }),
  z.strictObject({ do: z.literal('instruct'), text: z.string().max(limits.instructions) }),
  z.strictObject({ do: z.literal('learn'), mode: z.enum(learning) }),
  z.strictObject({ do: z.literal('add'), kind: z.enum(memoryKinds), body: memory }),
  z.strictObject({
    do: z.literal('keep'),
    id,
    kind: z.enum(memoryKinds).optional(),
    body: memory.optional()
  }),
  z.strictObject({ do: z.enum(['forget', 'dismiss', 'undo']), id }),
  z.strictObject({ do: z.enum(['files', 'reread', 'drop', 'bringBack']), id: id.optional() }),
  z.strictObject({
    do: z.literal('upload'),
    name: title,
    data: z.instanceof(Uint8Array).refine((x) => x.length <= limits.file)
  }),
  z.strictObject({ do: z.literal('note'), title, text: z.string().trim().min(1).max(limits.sourceText) }),
  z.strictObject({
    do: z.literal('url'),
    url: z
      .string()
      .url()
      .max(2000)
      .refine((x) => new URL(x).protocol === 'https:')
  }),
  z.strictObject({ do: z.literal('answer'), message: id }),
  z.strictObject({ do: z.literal('source'), id, enabled: z.boolean().optional(), title: title.optional() })
])
/** What can be done with everything Shikaki keeps about the person. */
export const memoryCommand = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('get') }),
  z.strictObject({
    do: z.literal('add'),
    kind: z.enum(ownKinds),
    body: own,
    until: time.optional(),
    pinned: z.boolean().optional()
  }),
  z.strictObject({ do: z.literal('keep'), id, kind: z.enum(ownKinds).optional(), body: own.optional() }),
  z.strictObject({ do: z.literal('pin'), id, on: z.boolean() }),
  z.strictObject({ do: z.literal('until'), id, time: time.nullable() }),
  z.strictObject({ do: z.enum(['forget', 'dismiss']), id }),
  z.strictObject({ do: z.literal('learn'), mode: z.enum(learning), kinds: z.array(z.enum(ownKinds)).max(4) }),
  z.strictObject({
    do: z.literal('take'),
    items: z
      .array(z.strictObject({ kind: z.enum(ownKinds), body: own }))
      .min(1)
      .max(100)
  })
])
export type Habits = { mode: Learning; kinds: OwnKind[] }
/** Files that could not be read, and why. */
export type Unread = { name: string; reason: string }
/** Who changed what is remembered: the person, an AI, or a bot that put its memory in order. */
export type Changer = 'you' | 'ai' | 'tidy'
type Said = Pick<Memory, 'kind' | 'body'>
/** What changed at once. Something without a “before” is new, and without an “after” it is gone. */
export type Changed = {
  id: number
  at: number
  by: Changer
  /** The conversation in which it happened. */
  sid?: number
  undone: boolean
  items: { before?: Said; after?: Said }[]
}
export type PlaceView = {
  root: string
  /** Every opened folder that shares this, such as the worktrees of one repository. */
  projects: number[]
  instructions: string
  versions: { id: number; body: string; created: number }[]
  learning: Learning
  memories: Memory[]
  proposed: Memory[]
  gone: Memory[]
  changes: Changed[]
  sources: Source[]
  dropped: Source[]
  /** Whether every document is told whole, and not only in parts. */
  whole: boolean
  unread?: Unread[]
  added?: number
  /** How much was put back, and how much was not because it changed again. */
  undone?: { done: number; left: number }
}
export type MemoryView = {
  memories: Memory[]
  proposed: Memory[]
  gone: Memory[]
  /** Characters in use. */
  used: number
  habits: Habits
  /** What had to go to make room, and what was known already. */
  pushed?: number
  known?: number
}
/** What a conversation starts with, in numbers. */
export type Kept = {
  instructed: boolean
  sources: number
  memories: number
  own: number
  /** Things that wait for the person to say whether they should be remembered. */
  offered: number
  offeredOwn: number
  /** Whether the AI of this conversation can pick things to remember by itself. */
  notices: boolean
}
/** What came of reading a conversation: things that are kept now, and how many wait for an answer. */
export type Learned = { kept: { id: number; body: string; folder: boolean }[]; offered: number }
