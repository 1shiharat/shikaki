import { z } from 'zod'
import type { Access } from './catalog'
import type { Bot, Hand } from './bots'
import type { ChatMessage, Snapshot, ThreadSummary } from './model'

const id = z.number().int().positive()
const sid = z.object({ sid: id })
const text = z
  .string()
  .max(20000)
  .refine((s) => s.trim().length > 0)
/** Made for each thing one sends. The same one arriving twice counts once. */
const key = z.uuid()
/** Everything a paired phone may ask for. What is not here cannot be done from a phone. */
export const phoneInputs = {
  /** Answers at once when something is new to this phone, and otherwise when it becomes so. */
  sync: z.strictObject({
    /** The last answer it holds. Without one it gets everything. */
    at: z.number().int().min(0),
    sid: id.optional()
  }),
  history: z.strictObject({ sid: id, before: id }),
  send: sid.extend({ body: text, interrupt: z.boolean().optional(), key }).strict(),
  stop: sid.strict(),
  cancel: sid.extend({ id }).strict(),
  resume: sid.strict(),
  answer: sid
    .extend({ id: z.uuid(), value: z.union([z.number().int().min(0), z.string().max(4000), z.null()]) })
    .strict(),
  create: z.strictObject({ project: id, body: text, key }),
  picture: z.strictObject({ id })
}
export type PhoneAction = keyof typeof phoneInputs
export type PhoneAsk<K extends PhoneAction> = z.input<(typeof phoneInputs)[K]>
/** Why something did not happen. The phone has words for each. */
export const refusals = ['full', 'trust', 'gone', 'invalid'] as const
export type Refusal = (typeof refusals)[number]

export type PhoneTalk = ThreadSummary & { bot: number | null; origin: string | null }
export type PhoneBot = Pick<Bot, 'id' | 'name' | 'hue' | 'seed' | 'picture' | 'paused' | 'home' | 'line'>
export type PhoneList = {
  talks: PhoneTalk[]
  bots: PhoneBot[]
  waiting: number[]
  running: number[]
  projects: { id: number; root: string; trusted: boolean }[]
}
export type PhoneChat = {
  sid: number
  root: string
  title: string
  provider: string
  access: Access
  trusted: boolean
  steers: boolean
  busy: boolean
  /** It goes on in the screen of its agent, on the computer. What is sent waits. */
  away: boolean
  handoffs: Hand[]
  question: Snapshot['question']
  queue: Pick<Snapshot['queue'][number], 'id' | 'body' | 'held' | 'told' | 'scheduled'>[]
}
export type PhoneNews = {
  at: number
  /** What is left out stayed as it was. */
  list?: PhoneList
  /** Nothing when it cannot be shown any more, for example because it was put away. */
  chat?: PhoneChat | null
  /** The newest ones in their order. A number stands for one the phone already has. */
  messages?: (ChatMessage | number)[]
}
export type PhoneReply = {
  sync: PhoneNews
  history: ChatMessage[]
  send: true
  stop: true
  cancel: true
  resume: true
  answer: true
  create: number
  picture: string
}
/** How many requests may wait in one conversation when a phone adds another. */
export const phoneQueue = 10
