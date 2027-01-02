import { z } from 'zod'
import { projectRef } from './invitation'

const site = 'https://supabase.com/dashboard'
/** Where the person goes at Supabase. Nothing a service answers ever becomes an address to open. */
export const supabasePages = {
  tokens: site + '/account/tokens',
  organizations: site + '/organizations'
}
export const projectPage = (ref: string) => site + '/project/' + projectRef.parse(ref)
export const projectKeysPage = (ref: string) => projectPage(ref) + '/settings/api-keys'
export const dataApiPage = (ref: string) => projectPage(ref) + '/integrations/data_api/overview'

/** Names as the page for new tokens shows them, in its order of levels. */
export const permissions = {
  organizations: ['Organizations', 'read'],
  projects: ['Projects (account-wide)', 'read'],
  make: ['Organization projects', 'write'],
  project: ['Project settings', 'read'],
  database: ['Database', 'write'],
  keys: ['API keys', 'read']
} as const
export type Permission = keyof typeof permissions

const slug = z.string().regex(/^[\w-]{1,100}$/)
const name = z.string().trim().min(1).max(100)
const people = { company: name, person: name, team: z.string().trim().max(100) }
/** A general area, or one place. */
export const region = z.string().regex(/^(?:americas|emea|apac|[a-z]{2}-[a-z]+-\d)$/)
export const foundingCommand = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('look') }),
  /** The one way in for a token so far. A sign-in at Supabase would become another. */
  z.strictObject({ do: z.literal('token'), token: z.string().max(400) }),
  /** What making a project in this organization would mean. */
  z.strictObject({ do: z.literal('plan'), organization: slug }),
  z.strictObject({ do: z.literal('inspect'), ref: projectRef }),
  z.strictObject({
    do: z.literal('create'),
    organization: slug,
    project: name,
    region,
    ...people
  }),
  /** `into` is an organization that is already there. Empty makes a new one. */
  z.strictObject({
    do: z.literal('use'),
    ref: projectRef,
    into: z.string().uuid().or(z.literal('')),
    ...people
  }),
  /** Brings the tables of a project up to date and changes nothing else. */
  z.strictObject({ do: z.literal('renew'), ref: projectRef }),
  z.strictObject({ do: z.literal('resume') }),
  z.strictObject({ do: z.literal('stop') }),
  /** Forgets what was begun. What exists at Supabase stays, and so does the key of a finished one. */
  z.strictObject({ do: z.literal('drop') }),
  z.strictObject({ do: z.literal('open') }),
  /** Gives up the key of this computer, which is the only thing that leads to what was made. */
  z.strictObject({ do: z.literal('forget') })
])
export type FoundingCommand = z.infer<typeof foundingCommand>

/** Why it stopped, as far as the person can do something about it. */
export const foundingProblems = [
  'token',
  'permission',
  'limit',
  'full',
  'billing',
  'refused',
  'slow',
  'paused',
  'broken',
  'network',
  'server',
  'sql',
  'foreign',
  'key',
  'closed',
  'owner',
  'lost',
  'gone',
  'store'
] as const
export type FoundingProblem = (typeof foundingProblems)[number]
export const foundingSteps = ['create', 'wait', 'tables', 'key', 'owner'] as const
export type FoundingStep = (typeof foundingSteps)[number]

export type FoundingState = {
  phase: 'token' | 'choose' | 'running' | 'done'
  /** Only with a token. */
  organizations?: { slug: string; name: string }[]
  projects?: { ref: string; name: string; organization: string; paused: boolean }[]
  plan?: {
    organization: string
    /** Unknown when the token may not read it. */
    free?: boolean
    active: number
    regions: { code: string; name: string }[]
    near: string
  }
  found?: { ref: string; organizations: { id: string; name: string; mine: boolean }[] }
  step?: FoundingStep
  /** Something was begun and can go on. */
  begun?: { project: string; ref?: string; renew: boolean }
  trouble?: { problem: FoundingProblem; permission?: Permission; seconds?: number }
  renewed?: boolean
}
