import { z } from 'zod'
import { release, type Release } from '../../core/playbooks/library'
import { rules, type Issue, type Layer } from '../../core/policy/rules'
import { kinds as accountKinds, storedAccount } from '../../shared/aiAccounts'
import { apis } from '../../shared/apis'
import { ability } from '../../shared/abilities'
import { commands, unrestricted, type Access } from '../../shared/catalog'
import { gateCodes, type Gate, type Thread } from '../../shared/model'
import type { Store } from '../context'
import { installed } from '../playbooks/library'
import { accessOf } from '../policy/access'
import { evaluate } from '../policy/evaluate'
import type { RunPolicy } from '../sessions/runner'
import { trustedRoot } from '../storage/trust'
import { currentMembership, loginBlocked, usageBlocked } from './membership'

type Membership = NonNullable<ReturnType<typeof currentMembership>>
type OrgPolicy = Membership['policy']
export type GateReason = Gate['reasons'][number]
export type GateInput = Pick<Thread, 'root' | 'provider'> & Partial<Pick<Thread, 'id' | 'model' | 'effort'>>
export type GateOptions = {
  pendingModel?: Pick<Thread, 'provider' | 'model' | 'effort'>
  trustedPath?: string
}
export type GateDecision = {
  gate: Gate
  error?: Error
  sources?: Layer[]
}
export function pendingThread<T extends GateInput>(t: T, pendingModel?: GateOptions['pendingModel']): T {
  return pendingModel
    ? { ...t, provider: pendingModel.provider, model: pendingModel.model, effort: pendingModel.effort }
    : t
}

const codeOrder = new Map<GateReason['code'], number>(gateCodes.map((code, index) => [code, index]))
const accountRecords = z.array(storedAccount).default([])
const supportsAccount = (provider: string) =>
  Object.hasOwn(apis, provider) || Object.hasOwn(commands, provider)

function folderChain(s: Store, root: string) {
  const paths = root ? [root] : []
  for (
    let parent = root ? s.read('parent:' + root, '') : '';
    parent && !paths.includes(parent);
    parent = s.read('parent:' + parent, '')
  )
    paths.push(parent)
  return paths
}

function checkAccount(s: Store, t: GateInput, policy: OrgPolicy, terminal: boolean) {
  if (!supportsAccount(t.provider) && !terminal) return null
  const global = s.read('ai.global:' + t.provider, 'default')
  const chain = folderChain(s, t.root || '')
  const folder = chain.map((root) => s.read('ai.folder:' + t.provider + ':' + root, '')).find(Boolean) || ''
  const thread = t.id ? s.read('ai.thread:' + t.provider + ':' + t.id, '') : ''
  const selected = thread || folder || global
  let kind: (typeof accountKinds)[number] = 'default'
  if (selected !== 'default') {
    const record = s
      .load('ai.registrations', accountRecords)
      .find((r) => r.id === selected && r.provider === t.provider && !r.removed)
    if (!record) return Error('Choose account')
    kind = record.kind
  }
  const workOnly = chain.some((root) => s.read('ai.work:' + root, false))
  const kinds = policy.accountKinds
  if ((workOnly && kind !== 'work') || (kinds?.length && !kinds.includes(kind))) return Error('Policy')
  return null
}

/** Names the file to repair. Everything else is explained by the reason itself. */
function brokenPolicy(s: Store) {
  try {
    if (rules.safeParse(s.read('personalPolicy') || { version: 1 }).success) return '.shikaki/policy.json'
  } catch {
    return undefined
  }
}

function mapIssue(
  issue: Issue,
  info: Membership | null,
  model: string,
  uncontrolled: boolean,
  add: (code: GateReason['code'], detail?: string) => void
) {
  switch (issue.kind) {
    case 'providers':
      add('provider', info && issue.source === info.name ? undefined : issue.source)
      return
    case 'models':
      add('model', model)
      return
    case 'tools':
      add('plugin')
      return
    case 'permissions':
      add(uncontrolled ? 'cli' : 'write')
      return
    case 'cli':
      add(uncontrolled ? 'cli' : 'full')
      return
    case 'network':
      add('rule', 'network')
      return
    case 'personal':
      add('account')
      return
    case 'full':
      add('full')
      return
    case 'budget':
      add('usage')
      return
  }
}

export function assessGate(
  s: Store,
  info: Membership | null,
  policy: OrgPolicy,
  t: GateInput,
  task: RunPolicy = {},
  trustedPath?: string
): GateDecision {
  const reasons: GateReason[] = []
  const seen = new Set<string>()
  let error: Error | undefined
  const fail = (err: unknown) => {
    if (!error) error = err instanceof Error ? err : Error(String(err))
  }
  const add = (code: GateReason['code'], detail?: string) => {
    const clean = detail || undefined
    const key = code + '\0' + (clean ?? '')
    if (seen.has(key)) return
    seen.add(key)
    reasons.push(clean ? { code, detail: clean } : { code })
  }
  let verifiedRoot = trustedPath
  if (!verifiedRoot) {
    try {
      verifiedRoot = trustedRoot(s, t.root)
    } catch (err) {
      fail(err)
      add('rule', 'trust')
      return { gate: { allowed: false, approval: false, reasons }, error }
    }
  }
  let blockedByUsage = false
  try {
    blockedByUsage = usageBlocked(s, info)
  } catch (err) {
    fail(err)
    add('rule')
  }
  if (info?.halt) {
    fail(Error('Policy'))
    add('halted')
  }
  if (blockedByUsage) {
    fail(Error('Policy'))
    // A role without AI use and an unconfirmed sign-in need different people to act. Neither is a limit.
    add(loginBlocked(s, info) ? 'login' : 'role')
  }
  if (info?.schema && !blockedByUsage) {
    try {
      const packages: Release[] = s.load('library:' + info.org, release.array().default([]))
      const required = packages.filter((v) => v.mode === 'required' && v.eligible)
      if (required.length) {
        const active = installed(s)
        for (const item of required) {
          if (!active.some((x) => x.digest === item.digest)) {
            fail(Error('Policy'))
            add('package', item.name)
          }
        }
      }
    } catch (err) {
      fail(err)
      add('rule')
    }
  }
  const uncontrolled = !!task.terminal || unrestricted(t.provider)
  // Some of these can be held to reading, and then they only need what the rules say about such programs.
  const loose = uncontrolled && (!!task.terminal || !ability(t.provider).reads)
  if (uncontrolled && task.job && (loose || task.act)) {
    fail(Error('CLI cannot run scheduled tasks without read-only isolation'))
    add('cli')
  }
  let access: Access = 'read'
  try {
    access = accessOf(s, t, { org: info, trusted: verifiedRoot })
  } catch (err) {
    fail(err)
    add('rule')
  }
  const enabled = access !== 'read'
  // Nothing asks before a step any more, so the rules treat it like a program that never asks.
  const reads = !!task.job && !task.act
  const full = access === 'full' && !reads
  const model = t.model || 'default'
  let sources: Layer[] | undefined
  let review = false
  try {
    const decision = evaluate(
      s,
      t.root || '',
      t.provider,
      t.model || '',
      enabled && !reads,
      t.provider === 'MCP' || t.provider.startsWith('@') ? t.provider : undefined,
      undefined,
      false,
      uncontrolled || full,
      { org: info, trusted: verifiedRoot, full }
    )
    sources = decision.sources
    review = decision.approvals.includes('write')
    if (uncontrolled && !decision.allowed)
      fail(Error('CLI requires write access · ' + decision.conflicts.join(', ')))
    if (loose && !task.terminal && !enabled) fail(Error('CLI requires write access'))
    if (!decision.allowed) fail(Error('Policy · ' + decision.conflicts.join(', ')))
    for (const issue of decision.issues) mapIssue(issue, info, model, uncontrolled, add)
  } catch (err) {
    fail(err)
    add('rule', brokenPolicy(s))
  }
  if (loose && !task.terminal && !enabled) {
    fail(Error('CLI requires write access'))
    add('cli')
  }
  if (info) {
    if (task.job && !policy.schedule) {
      fail(Error('Policy'))
      add('rule', 'schedule')
    }
    if (!policy.plugins && t.provider.startsWith('@')) {
      fail(Error('Policy'))
      add('plugin')
    }
    if (policy.providers.length && !policy.providers.includes(t.provider)) {
      fail(Error('Policy'))
      add('provider')
    }
    if (policy.models.length && !policy.models.includes(model)) {
      fail(Error('Policy'))
      add('model', model)
    }
    if (policy.budget > 0 && Number(info.known ?? info.spent) >= policy.budget) {
      fail(Error('Policy'))
      add('usage')
    }
  }
  try {
    const accountError = checkAccount(s, t, policy, !!task.terminal)
    if (accountError) {
      fail(accountError)
      add('account')
    }
  } catch (err) {
    fail(err)
    add('rule')
  }
  reasons.sort((a, b) => codeOrder.get(a.code)! - codeOrder.get(b.code)!)
  const allowed = reasons.length === 0
  return {
    gate: { allowed, approval: allowed && review, reasons },
    error,
    sources
  }
}
