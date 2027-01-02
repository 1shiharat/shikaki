import { z } from 'zod'
import type { Ask, Mark } from '../../core/agents/tools'
import type { Fields, Sample } from '../../core/inbox/reading'
import { itemArgs, listArgs, path } from '../../core/inbox/slots'
import type { Account } from './catalog'
import type { SeenServer } from '../servers'
import type { Problem } from './problems'

const print = z.string().regex(/^[0-9a-f]{64}$/)
/** One tool the person agreed to, with the form it had then and whether it said that it only reads. */
const agreed = {
  name: z.string().min(1).max(200),
  shape: print,
  marked: z.boolean()
}
export const reader = z.strictObject({
  provider: z.string().min(1).max(64),
  model: z.string().max(200),
  effort: z.string().max(40)
})
export type Reader = z.output<typeof reader>
export const sameReader = (a?: Reader, b?: Reader) =>
  a?.provider === b?.provider && a?.model === b?.model && a?.effort === b?.effort
export const fields = z.strictObject({
  list: path,
  sender: path.optional(),
  subject: path.optional(),
  body: path.optional(),
  at: path.optional(),
  id: path.optional(),
  link: path.optional()
})
export const minutes = z.number().int().min(1).max(1440)
/** What is fetched: a server of the ledger, its tool and what to ask. Never a key or a command. */
export const feed = z.strictObject({
  server: z.string().uuid(),
  /** What the server was when the person agreed to it. */
  print,
  tool: z.strictObject({ ...agreed, args: listArgs }),
  /** Asked about every new item of the list. */
  detail: z.strictObject({ ...agreed, args: itemArgs }).optional(),
  fields,
  every: minutes.default(5),
  /** Reads answers that are only words. The person agreed that the text goes there. */
  reader: reader.optional()
})
export type Feed = z.output<typeof feed>

/** Kept apart from the connections to services, which stay exactly as they were. */
export const toolAccount = z.strictObject({
  id: z.string().uuid(),
  revision: z.string().uuid(),
  organization: z.literal('').default(''),
  config: z.strictObject({
    name: z.string().trim().min(1).max(200),
    service: z.literal('mcp'),
    allowWrite: z.literal(false),
    feed
  })
})
export type ToolAccount = z.output<typeof toolAccount>
/** Where a letter came from: a service, or a tool of a server. */
export type Origin = Account | ToolAccount

const server = z.string().uuid()
/** What to ask, once to look at samples and later in every round. */
export const question = z.strictObject({
  server,
  tool: z.string().min(1).max(200),
  args: listArgs,
  detail: z.strictObject({ tool: z.string().min(1).max(200), args: itemArgs }).optional(),
  list: path.optional()
})
export type Question = z.output<typeof question>
const name = z.string().trim().min(1).max(200)
/** What the person does in the window. None of it is within reach of an AI. */
export const feedCommand = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('list') }),
  z.strictObject({
    do: z.literal('change'),
    id: z.string().uuid(),
    name: name.optional(),
    every: minutes.optional()
  }),
  z.strictObject({ do: z.literal('remove'), id: z.string().uuid() }),
  z.strictObject({ do: z.literal('servers') }),
  z.strictObject({ do: z.literal('seen'), sid: z.number().int().positive().optional() }),
  z.strictObject({
    do: z.literal('bring'),
    sid: z.number().int().positive().optional(),
    name: z.string().max(64),
    file: z.string().max(4096),
    /** Exactly what was shown before it was pressed. */
    print
  }),
  z.strictObject({ do: z.literal('agree'), server, print }),
  z.strictObject({
    do: z.literal('key'),
    server,
    name: z.string().trim().min(1).max(200),
    value: z.string().min(1).max(8000)
  }),
  z.strictObject({ do: z.literal('tools'), server }),
  z.strictObject({
    do: z.literal('try'),
    question,
    /** The tools that were shown as not saying whether they only read. */
    warned: z.array(z.string().max(200)).max(2).optional()
  }),
  /** What came back before, to go on with it by hand. */
  z.strictObject({ do: z.literal('trial'), trial: z.string().uuid() }),
  /** Lets an AI read the words of a trial. The person was told where they go. */
  z.strictObject({ do: z.literal('read'), trial: z.string().uuid(), reader }),
  z.strictObject({
    do: z.literal('connect'),
    trial: z.string().uuid(),
    id: z.string().uuid().optional(),
    name,
    fields,
    every: minutes,
    /** The AI that was shown as the one that reads every answer. */
    reader: reader.optional()
  })
])
export type FeedCommand = z.output<typeof feedCommand>

/** Something that did not work, by its name, with what the other side said about it. */
export type Snag = { problem: Problem; detail: string }
export type FeedRow = {
  id: string
  name: string
  server: { id: string; name: string }
  tool: string
  every: number
  reader?: Reader
  last?: number
  trouble?: Snag
  feed: Feed
}
export type LedgerRow = {
  id: string
  name: string
  kind: 'program' | 'url'
  /** The whole command, or the whole address. */
  place: string
  keys: string[]
  /** What it is given that is no key, as it can change what runs or where things go. */
  settings: { name: string; value: string }[]
  /** Of everything that was shown, and of the values of the keys as well. */
  print: string
  agreed: boolean
}
export type SeenRow = Omit<LedgerRow, 'id' | 'agreed'> & Pick<SeenServer, 'from' | 'file' | 'known'>
export type ToolRow = { name: string; title: string; help: string; mark: Mark; asks: Ask[] }
export type Trial = {
  trial: string
  /** The answer as far as it is shown, or only its words. */
  value?: unknown
  words: string
  fields: Fields
  /** What an AI found in the words, and which one it was. */
  found?: Sample[]
  reader?: Reader
}
export type FeedReply = {
  feeds?: FeedRow[]
  servers?: LedgerRow[]
  seen?: SeenRow[]
  tools?: ToolRow[]
  trial?: Trial
  server?: string
  linked?: { id: string; count: number }
  snag?: Snag
}
