import { z } from 'zod'
const labels = z.array(z.string().trim().min(1).max(128)).max(500)
export const rules = z.strictObject({
  version: z.literal(1),
  providers: labels.optional(),
  models: labels.optional(),
  tools: labels.optional(),
  permissions: z.enum(['read', 'review', 'write']).optional(),
  network: z.boolean().optional(),
  approvals: labels.optional(),
  budget: z.number().positive().optional(),
  personal: z.boolean().optional(),
  /** Whether an agent may run without asking a person before each step. */
  full: z.boolean().optional(),
  /** Whether an agent may use the browser beside its conversation. */
  browser: z.boolean().optional()
})
export type Rules = z.output<typeof rules>
export const layers = z.array(z.strictObject({ name: z.string(), rules }))
export type Layer = z.output<typeof layers>[number]
export type Intent = {
  provider: string
  model: string
  tool?: string
  uncontrolled?: boolean
  write: boolean
  network: boolean
  spent: number
  personal?: boolean
  full?: boolean
}
export type IssueKind =
  'providers' | 'models' | 'tools' | 'permissions' | 'cli' | 'network' | 'personal' | 'full' | 'budget'
export type Issue = { source: string; kind: IssueKind }
export function decide(sources: Layer[], intent: Intent) {
  const conflicts: string[] = []
  const issues: Issue[] = []
  const approvals = new Set<string>()
  const caps: number[] = []
  for (const { name, rules: r } of sources) {
    const deny = (reason: string, kind: IssueKind) => {
      conflicts.push(name + ' / ' + reason)
      issues.push({ source: name, kind })
    }
    if (r.providers && !r.providers.includes(intent.provider)) deny('providers', 'providers')
    if (r.models && !r.models.includes(intent.model || 'default')) deny('models', 'models')
    if (intent.tool && r.tools && !r.tools.includes(intent.tool)) deny('tools', 'tools')
    if ((intent.uncontrolled || intent.write) && r.permissions === 'read') deny('permissions', 'permissions')
    if (intent.uncontrolled && r.permissions === 'review') deny('CLI requires write access', 'cli')
    else if (intent.write && r.permissions === 'review') approvals.add('write')
    if (intent.network && r.network === false) deny('network', 'network')
    if (intent.personal && r.personal === false) deny('personal', 'personal')
    if (intent.full && r.full === false) deny('full', 'full')
    for (const role of r.approvals || []) approvals.add(role)
    if (r.budget) {
      caps.push(r.budget)
      if (intent.spent >= r.budget) deny('budget', 'budget')
    }
  }
  return {
    allowed: !conflicts.length,
    conflicts,
    issues,
    approvals: [...approvals],
    budget: caps.length ? Math.min(...caps) : null
  }
}
