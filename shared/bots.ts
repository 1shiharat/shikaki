import { z } from 'zod'
import { botLimits, hues, notices, type Hue, type Notices, type Origin } from '../core/bots/bot'
import type { HandoffState } from '../core/bots/handoff'
import { roomLimits, roomModes, type RoomMode } from '../core/bots/room'
import { skillLimits, type Skill } from '../core/bots/skill'
import { itemLimits, type ItemState } from '../core/bots/item'
import { happenings, routineLimits, type Happening } from '../core/bots/routine'
import { accesses, type Access } from './catalog'
import { validModel } from './modelChoices'
import type { ThreadSummary } from './model'

const id = z.number().int().positive()
/** A face is either drawn from a number, or a small picture the person chose. */
const seed = z.number().int().min(0).max(0xffffffff)
const picture = z
  .string()
  .max(botLimits.picture)
  .regex(/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/)
const shape = {
  name: z.string().trim().min(1).max(botLimits.name),
  hue: z.enum(hues),
  seed,
  /** An empty one goes back to the drawn face. */
  picture: picture.or(z.literal('')),
  /** Whether it can work for a bot is checked where it is known what this computer has. */
  provider: z.string().min(1).max(100),
  model: z
    .string()
    .max(200)
    .refine((x) => !x || validModel(x)),
  effort: z.string().regex(/^[a-z]*$/),
  access: z.enum(accesses),
  project: id,
  role: z.string().max(botLimits.role)
}
const chosen = z.array(z.string().trim().min(1).max(skillLimits.name)).max(skillLimits.chosen)
/** When a routine begins. Only at an hour the person set may it do more than read. */
const hour = { expr: z.string().max(100), zone: z.string().max(100), catchup: z.boolean(), act: z.boolean() }
const when = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('once'), ...hour }),
  z.strictObject({ kind: z.literal('cron'), ...hour }),
  z.strictObject({ kind: z.literal('interval'), ...hour }),
  z.strictObject({
    kind: z.literal('event'),
    event: z.enum(happenings),
    words: z.string().max(routineLimits.words)
  })
])
export type When =
  | { kind: 'once' | 'cron' | 'interval'; expr: string; zone: string; catchup: boolean; act: boolean }
  | { kind: 'event'; event: Happening; words: string }
const routineCommands = [
  z.strictObject({
    do: z.literal('routine'),
    /** The bot it belongs to. */
    id,
    routine: id.optional(),
    name: z.string().trim().max(60),
    body: z.string().trim().min(1).max(routineLimits.body),
    /** It makes its rounds: it looks around and suggests what could be done. */
    look: z.boolean().optional(),
    /** It puts its memory in order. A bot does that at one time only. */
    tidy: z.boolean().optional(),
    /** Written down, but it does not begin by itself yet. */
    off: z.boolean().optional(),
    when
  }),
  /** Saying yes to a suggestion is the same as switching it on. */
  z.strictObject({ do: z.literal('routineOn'), routine: id, on: z.boolean() }),
  z.strictObject({ do: z.literal('routineNow'), routine: id }),
  z.strictObject({ do: z.literal('routineGone'), routine: id })
] as const
export type RoutineCommand = z.output<(typeof routineCommands)[number]>
export type Routine = {
  id: number
  /** Everything it did is one conversation. */
  sid: number
  name: string
  body: string
  look: boolean
  when: When
  on: boolean
  /** The bot suggested it, and the person has not answered yet. */
  offered: boolean
  /** The AI of its conversation cannot be held to reading, so it does not begin. */
  loose: boolean
  due: number | null
  last?: { state: string; at: number; said: string; role: string }
}
/** How a bot keeps its memory in order. */
export type Tidy = Pick<Routine, 'id' | 'sid' | 'when' | 'on' | 'loose' | 'due'> & {
  /** What came of it the last time, and what it changed. */
  last?: { state: string; at: number; said: string; change?: number }
}
const itemCommands = [
  /** The person hands something over. */
  z.strictObject({ do: z.literal('itemNew'), id, body: z.string().trim().min(1).max(itemLimits.request) }),
  z.strictObject({
    do: z.literal('item'),
    item: id,
    /** Take a suggestion, answer a question, or say where it stands. */
    act: z.enum(['go', 'answer', 'done', 'later', 'again', 'gone', 'off', 'on']),
    /** With “off”: when it comes back. Until then it calls for nobody. */
    until: z.number().int().positive().optional(),
    text: z.string().max(itemLimits.request).optional()
  })
] as const
/** Something that was put off comes back, and what to say of it. */
export type Back = { bot: number; item: number; text: string }
export type ItemCommand = z.output<(typeof itemCommands)[number]>
export type BotItem = {
  id: number
  /** Where the work is done. */
  sid: number | null
  title: string
  note: string
  state: ItemState
  question: string
  choices: string[]
  /** Why the bot suggests it, and what it would be asked to do. */
  why: string
  request: string
  offered: boolean
  /** The person put it off until then. */
  until?: number
  created: number
  updated: number
}
const roomCommands = [
  /** Without a number it makes a new one. */
  z.strictObject({
    do: z.literal('roomPut'),
    sid: id.optional(),
    name: z.string().trim().min(1).max(roomLimits.name),
    bots: z.array(id).min(2).max(roomLimits.bots),
    mode: z.enum(roomModes)
  }),
  /** What was said stays in the archive. */
  z.strictObject({ do: z.literal('roomGone'), sid: id })
] as const
export type RoomCommand = z.output<(typeof roomCommands)[number]>
/** A conversation with several bots. */
export type Room = ThreadSummary & {
  bots: number[]
  mode: RoomMode
  /** Those who have the word. */ busy: number[]
}
/** A request to a bot that a conversation shows: where it is worked on, and how far it is. */
export type Hand = { id: number; work: number; state: HandoffState }
export const botCommand = z.discriminatedUnion('do', [
  ...routineCommands,
  ...itemCommands,
  ...roomCommands,
  z.strictObject({
    do: z.literal('create'),
    ...shape,
    /** From a file somebody gave away. What it does by itself is written down, but switched off. */
    skills: chosen.optional(),
    routines: z
      .array(
        z.strictObject({
          name: z.string().trim().max(60),
          body: z.string().trim().min(1).max(routineLimits.body),
          look: z.boolean(),
          when
        })
      )
      .max(routineLimits.routines)
      .optional()
  }),
  z.strictObject({
    do: z.literal('change'),
    id,
    ...z.object(shape).omit({ role: true }).partial().shape,
    notify: z.partialRecord(z.enum(notices), z.boolean()).optional(),
    /** Names of skills it shall use where they fit. */
    skills: chosen.optional()
  }),
  z.strictObject({ do: z.literal('pause'), id, on: z.boolean() }),
  /** Its conversations stay in the archive. */
  z.strictObject({ do: z.literal('remove'), id }),
  z.strictObject({ do: z.literal('move'), id, before: id.nullable() }),
  z.strictObject({ do: z.literal('chat'), id }),
  z.strictObject({ do: z.literal('picture'), id }),
  /** Which skills there are for it to choose from. */
  z.strictObject({ do: z.literal('skills'), id }),
  /** Writes a bot into a file the person chooses, or reads one without making it yet. */
  z.strictObject({ do: z.literal('give'), id }),
  z.strictObject({ do: z.literal('take') })
])
export type BotCommand = z.output<typeof botCommand>
export type Bot = {
  id: number
  name: string
  hue: Hue
  seed: number
  /** Changes with the picture. Without a picture it is nothing, and the face is drawn. */
  picture: number
  provider: string
  model: string
  effort: string
  access: Access
  project: number
  paused: boolean
  notify: Notices
  /** The names of the skills chosen for it, whether they are there now or not. */
  skills: string[]
  /** The conversation it always has with the person. */
  home: number
  /** The first line of its role. Without one it still gets to know its work. */
  line: string
  created: number
  /** With the conversation that asked, when it was another one. */
  chats: (ThreadSummary & { origin: Origin; from?: number })[]
  routines: Routine[]
  tidy?: Tidy
  items: BotItem[]
}
export type BotReply = {
  id?: number
  sid?: number
  picture?: string
  skills?: Skill[]
  /** A bot that was read from a file, or why it could not be. */
  file?: import('./botFile').BotFile
  trouble?: 'Unreadable' | 'Newer' | 'Too large'
  /** Written to a file, or the part that holds something like a password. */
  given?: boolean
  secret?: string
  /** What the bot does by itself that could not be taken over. */
  left?: number
}
