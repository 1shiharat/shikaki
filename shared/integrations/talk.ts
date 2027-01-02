import { z } from 'zod'
import type { Fields, Sample } from '../../core/inbox/reading'
import type { Service } from './catalog'
import { reader, type LedgerRow, type Question, type Reader, type SeenRow, type Snag } from './mcp'

const press = z.discriminatedUnion('act', [
  /** The one button of the card: looks, starts, tries or connects, exactly as the card says. */
  z.strictObject({ act: z.literal('go') }),
  z.strictObject({ act: z.literal('drop') }),
  /** The button beside what went wrong. */
  z.strictObject({ act: z.literal('fix') }),
  z.strictObject({
    act: z.literal('bring'),
    name: z.string().max(64),
    file: z.string().max(4096),
    print: z.string().max(64)
  }),
  z.strictObject({
    act: z.literal('key'),
    name: z.string().trim().min(1).max(200),
    value: z.string().min(1).max(8000)
  }),
  /** The person went on by hand and connected it there. */
  z.strictObject({ act: z.literal('linked'), feed: z.string().uuid() })
])
const lang = z.string().min(2).max(10)
/** What the person does in the conversation. An AI can do none of it. */
export const talkCommand = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('open') }),
  z.strictObject({
    do: z.literal('say'),
    text: z.string().trim().min(1).max(4000),
    ai: reader,
    lang,
    sid: z.number().int().positive().optional()
  }),
  z.strictObject({ do: z.literal('stop') }),
  z.strictObject({ do: z.literal('fresh') }),
  z.strictObject({
    do: z.literal('press'),
    item: z.string().uuid(),
    /** What the card said when it was pressed. A card that changed since is not meant. */
    rev: z.number().int(),
    what: press,
    ai: reader.optional(),
    lang,
    sid: z.number().int().positive().optional()
  })
])
export type TalkCommand = z.output<typeof talkCommand>
export type Press = z.output<typeof press>

type Of = Pick<LedgerRow, 'id' | 'name' | 'kind'>
export type Asked = { question: Question; warned: string[] }
export type Card =
  | { kind: 'look' }
  | { kind: 'found'; rows: SeenRow[] }
  | { kind: 'start'; server: LedgerRow }
  /** With the names of the tools that do not say whether they only read. */
  | { kind: 'try'; server: Of; title: string; question: Question; warned: string[] }
  | { kind: 'key'; server: LedgerRow; login: boolean }
  | {
      kind: 'plan'
      server: Of
      tool: string
      question: Question
      trial: string
      fields: Fields
      samples: Sample[]
      name: string
      every: number
      /** The AI that will read every reply, because there are only words in it. */
      reader?: Reader
    }
  | { kind: 'linked'; feed: string; name: string; count: number }
  /** The question is only there if the person had seen it and pressed. */
  | { kind: 'failed'; snag: Snag; server?: LedgerRow; asked?: Asked }
  | { kind: 'official'; service: Service }
  /** The AI itself did not answer. */
  | { kind: 'silent'; detail: string }
  /** From an earlier day. What it would have done has to be asked for again. */
  | { kind: 'past' }
export type CardKind = Card['kind']
export type TalkItem =
  | { id: string; by: 'person' | 'ai'; text: string }
  | {
      id: string
      by: 'step'
      tool: string
      state: 'busy' | 'done' | 'failed'
      count?: number
      about?: string
    }
  | { id: string; by: 'card'; rev: number; busy?: boolean; over?: 'done' | 'dropped'; card: Card }
export type Talk = { busy: boolean; items: TalkItem[]; ai?: Reader }
