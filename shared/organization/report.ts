import { z } from 'zod'
import type { Payload } from '../ipc'
const label = z.string()
const total = z.number().nonnegative()
const usage = z.object({
  day: label,
  team: label,
  person: label,
  project: label,
  provider: label,
  model: label,
  outcome: label,
  calls: total,
  failures: total,
  ms: total.nullable(),
  cost: total.nullable(),
  tokens: total.nullable()
})
const device = z.object({
  id: label,
  person: label,
  access: label,
  team: label,
  revoked: z.boolean(),
  own: z.boolean().optional(),
  lastUse: label.nullish()
})
const invite = z.object({
  id: z.string().uuid(),
  person: label,
  team: label,
  access: label,
  expires: label
})
const audit = z.object({ ts: label, actor: label, action: label, target: label.nullish() })
export const report = z.object({
  rows: z.array(usage),
  devices: z.array(device).nullish(),
  /** Those nobody has used yet. Tables from before do not list them. */
  invites: z.array(invite).nullish(),
  audit: z.array(audit).nullish()
})
export type Report = z.output<typeof report>
export type Usage = z.output<typeof usage> & Record<string, string | number | null>
export type Device = z.output<typeof device>
export type OrganizationState = {
  org: string
  name: string
  person: string
  team: string
  self: string
  access: string
  login?: import('./login').LoginState
  schema?: number
  rights: string[]
  blocked?: boolean
  skipped?: number
  pending: number
  offline: boolean
  consent: boolean
  known: number
  spent: number | null
  minimum: number
  turn?: number
  policy: Payload<'policy'>['policy']
  latest?: { id: string; value: Payload<'outcome'>['value'] }
  funds: { unit: string; name: string; spent: number; budget: number; warning: number; unknown: boolean }[]
}
