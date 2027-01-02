import { rules } from '../../../core/policy/rules'
import type { Store } from '../../context'
import { currentMembership, usageBlocked } from '../../organization/membership'

/** Whether the rules of the person and of the organization let anything be read from a server of this name. */
export function mayUse(s: Store, name: string) {
  const org = currentMembership(s)
  if (org && (org.halt || usageBlocked(s, org) || !org.policy.plugins)) return false
  const own = rules.optional().safeParse(s.read('personalPolicy') ?? undefined)
  if (!own.success) return false
  return [own.data, ...(org?.layers ?? []).map((x) => x.rules)].every(
    (r) => r?.network !== false && (!r?.tools || r.tools.includes('MCP') || r.tools.includes(name))
  )
}
