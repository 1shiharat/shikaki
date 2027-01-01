import { loginState } from '../../shared/organization/login'
import { z } from 'zod'
import { layers } from '../../core/policy/rules'
import { policy } from '../../shared/ipc'
import type { Store } from '../context'

export const defaults = {
  providers: [],
  models: [],
  budget: 0,
  warning: 0,
  days: 90,
  content: false,
  plugins: true,
  schedule: true,
  prices: {},
  instructions: '',
  skills: '',
  pluginsUrl: '',
  themeUrl: ''
}

export const membership = z.object({
  org: z.string().uuid(),
  version: z.literal(1),
  login: loginState.optional(),
  schema: z.number().optional(),
  name: z.string(),
  person: z.string(),
  team: z
    .string()
    .nullish()
    .transform((team) => team ?? ''),
  access: z.string(),
  self: z.string().uuid().optional(),
  rights: z.array(z.string()).optional(),
  units: z.array(z.string()).optional(),
  turn: z.number().int().optional(),
  spent: z.number().nullish(),
  known: z.number().optional(),
  halt: z.boolean().optional(),
  funds: z
    .array(
      z.object({
        unit: z.string(),
        name: z.string(),
        spent: z.number(),
        budget: z.number(),
        warning: z.number(),
        unknown: z.boolean()
      })
    )
    .optional(),
  minimum: z.number().optional(),
  layers: layers.optional(),
  policy: z.preprocess(
    (value) => (value && typeof value === 'object' ? { ...defaults, ...value } : value),
    policy
  )
})

const cachedMembership = membership.nullish().transform((value) => value ?? null)
export function currentMembership(store: Store) {
  return store.load('org', cachedMembership)
}

export function loginBlocked(store: Store, state: ReturnType<typeof currentMembership>) {
  if (!state) return false
  const now = Date.now()
  if (
    store.read('loginDenied:' + state.org, false) ||
    (state.login?.until && now >= state.login.until * 1000)
  )
    return true
  // Gateway memberships carry the portable storage schema. Direct connections do not.
  if (!state.schema) return false
  const checked = store.read('loginChecked:' + state.org, 0)
  return !Number.isFinite(checked) || now < checked || now - checked >= 86400000
}

export function usageBlocked(store: Store, state = currentMembership(store)) {
  if (!state) return false
  return (
    loginBlocked(store, state) ||
    state.access === 'viewer' ||
    state.access === 'auditor' ||
    (state.rights ? !state.rights.includes('use') : !!state.schema)
  )
}
