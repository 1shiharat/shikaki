import { z } from 'zod'
import { apis } from './apis'
import { commands } from './catalog'

export const isolated = ['claude', 'codex']
export const colors = ['#168770', '#3979db', '#9753c3', '#cf7040', '#cc4774'] as const
export const kinds = ['work', 'personal', 'default'] as const
const provider = z.enum([...Object.keys(commands), ...Object.keys(apis)])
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
    z.object({ action: z.literal('login'), provider, id }).strict(),
    z.object({ action: z.literal('quota'), provider, id }).strict()
  ])
})
export type Registration = z.infer<typeof storedAccount>
export const limit = z.object({
  unit: z.enum(['requests', 'tokens', 'primary', 'secondary', 'claude', 'http']),
  remaining: z.number().nonnegative().optional(),
  reset: z.number().positive().optional(),
  low: z.boolean(),
  blocked: z.boolean()
})
export type Limit = z.infer<typeof limit>
export type Totals = { calls: number; tokens: number | null; cost: number | null }
export type AccountView = {
  id: string
  provider: string
  name: string
  color: string
  kind: (typeof kinds)[number]
  removed: boolean
  allowed: boolean
  limits: Limit[]
  seen?: number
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
export type Availability = 'readyAI' | 'missingAI' | 'loginAI' | 'oldAI' | 'unknownAI'
export const installCommands: Record<string, string> = {
  claude: 'npm install -g @anthropic-ai/claude-code',
  codex: 'npm install -g @openai/codex'
}
