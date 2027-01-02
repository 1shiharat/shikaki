import { z } from 'zod'
import { apis } from './apis'
import { commands } from './catalog'

export const isolated = ['claude', 'codex']
export const colors = ['#168770', '#3979db', '#9753c3', '#cf7040', '#cc4774'] as const
export const kinds = ['work', 'personal', 'default'] as const
const provider = z.enum([...Object.keys(commands), ...Object.keys(apis)])
export const cliProvider = z.enum(Object.keys(commands))
const id = z.union([z.string().uuid(), z.literal('default')])
const sid = z.number().int().positive()
export const registration = z.object({
  provider,
  name: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[^\p{C}]+$/u),
  color: z.enum(colors),
  kind: z.enum(['work', 'personal'])
})
export const storedAccount = registration.extend({ id: z.string().uuid(), removed: z.boolean() })
export const accountAction = z.object({
  change: z.discriminatedUnion('action', [
    registration
      .extend({ action: z.literal('add'), key: z.string().trim().min(1).max(8192).optional() })
      .strict(),
    z
      .object({
        action: z.literal('select'),
        sid,
        provider,
        scope: z.enum(['global', 'folder', 'thread']),
        id: id.nullable()
      })
      .strict(),
    z.object({ action: z.literal('default'), provider, id }).strict(),
    z.object({ action: z.literal('work'), sid, enabled: z.boolean() }).strict(),
    z.object({ action: z.literal('notify'), enabled: z.boolean() }).strict(),
    z
      .object({
        action: z.literal('manage'),
        id: z.string().uuid(),
        mode: z.enum(['remove', 'restore', 'erase'])
      })
      .strict(),
    z
      .object({
        action: z.literal('login'),
        provider,
        id,
        again: z.boolean().optional(),
        /** How much work in the background the person agreed to end. */
        beside: z.number().int().nonnegative().optional()
      })
      .strict(),
    z.object({ action: z.literal('stopLogin'), provider, id }).strict(),
    z.object({ action: z.literal('loginLink'), provider, id }).strict(),
    z
      .object({
        action: z.literal('loginCode'),
        provider,
        id,
        code: z
          .string()
          .trim()
          .min(1)
          .max(4000)
          .regex(/^[^\s\p{C}]+$/u)
      })
      .strict(),
    // Asked by a screen that just opened, it goes on beside it and not too often.
    z.object({ action: z.literal('quota'), provider, id, auto: z.boolean().optional() }).strict()
  ])
})
export type Registration = z.infer<typeof storedAccount>
export const limit = z.object({
  /** A part of a plan is a share of it. The others are counts, dollars, or what earlier versions stored. */
  unit: z.enum(['plan', 'money', 'requests', 'tokens', 'primary', 'secondary', 'claude', 'http']),
  /** Tells two parts of one plan apart. */
  id: z.string().max(200).optional(),
  /** What the program calls it, such as the model it is for. */
  name: z.string().max(200).optional(),
  /** Models that share these parts. */
  group: z.string().max(200).optional(),
  minutes: z.number().positive().optional(),
  remaining: z.number().nonnegative().optional(),
  reset: z.number().positive().optional(),
  low: z.boolean(),
  blocked: z.boolean(),
  /** A request was turned away because of it. */
  refused: z.boolean().optional(),
  /** When this part was told. */
  at: z.number().optional()
})
export type Limit = z.infer<typeof limit>
const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
/** Whether a part counts for a model. Some only do for a few, and it is not guessed for which. */
export function countsFor(v: Limit, model: string) {
  const word = model.replace(/\[.*$/, '')
  const chosen = plain(word)
  if (v.group)
    return v.group
      .split(/\W+/)
      .map(plain)
      .some((x) => x.length > 2 && !['and', 'models'].includes(x) && chosen.includes(x))
  if (!v.name || !v.minutes) return true
  const name = plain(v.name)
  // The newest one of a kind is chosen by a single word.
  return chosen.includes(name) || (/^[a-z]+$/.test(word) && name.includes(word))
}
export type Totals = { calls: number; tokens: number | null; cost: number | null }
/** A login that waits for the person. */
export type LoginView = {
  /** Only an open page can be waited for. */
  step: 'start' | 'open' | 'check'
  /** The address of that page is known. */
  link: boolean
  /** It takes a code from the page. */
  code: boolean
}
export type AccountView = {
  id: string
  provider: string
  name: string
  color: string
  kind: (typeof kinds)[number]
  removed: boolean
  allowed: boolean
  /** Whether the organization lets anybody sign in here. A folder may still be closed to it. */
  permitted: boolean
  login?: LoginView
  /** What to type into a terminal to sign in without this app. */
  command?: string
  /** What the official program said when it was last asked. */
  state?: Availability
  version?: string
  plan?: string
  limits: Limit[]
  /** When the part that was told first was told. */
  seen?: number
  /** Everything there is has been told, so that nothing means that there is nothing. */
  whole: boolean
  /** Whether what is left can be asked for, comes with an answer, could be read one day, or is never told. */
  tells: 'ask' | 'answer' | 'later' | 'never'
  asking: boolean
  /** Why asking did not work, as a word of the window. */
  trouble?: 'limitUnread' | 'limitOld'
  /** Work in the background that runs with this login. */
  beside: number
  totals: Totals[]
}
export type Accounts = {
  list: AccountView[]
  scoped: Record<string, { global: string; folder: string; thread: string; current: string }>
  work: boolean
  inherited: boolean
  notify: boolean
  running?: string
  changed: boolean
}
/** One that is found may still need a login that it cannot tell about. */
export type Availability = 'readyAI' | 'foundAI' | 'missingAI' | 'loginAI' | 'oldAI' | 'unknownAI'
export const usable = (state?: Availability) => state === 'readyAI' || state === 'foundAI'
export const installCommands: Record<string, string> = {
  claude: 'npm install -g @anthropic-ai/claude-code',
  codex: 'npm install -g @openai/codex'
}
