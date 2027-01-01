import { trustedRoot } from '../storage/trust'
import { unrestricted } from '../../shared/catalog'
import { currentMembership } from '../organization/membership'
import { readFileSync, lstatSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { decide, rules, type Layer } from '../../core/policy/rules'
import type { Store } from '../context'
import type { Payload } from '../../shared/ipc'
function repository(root: string) {
  const folder = join(root, '.shikaki')
  const path = join(folder, 'policy.json')
  if (!existsSync(path)) return
  const stat = lstatSync(path)
  if (lstatSync(folder).isSymbolicLink() || !stat.isFile() || stat.size > 65536) throw Error('Policy')
  return rules.parse(JSON.parse(readFileSync(path, 'utf8')))
}
export function evaluate(
  s: Store,
  root: string,
  provider: string,
  model: string,
  write = false,
  tool?: string,
  preview?: string,
  personal = false,
  uncontrolled = unrestricted(provider),
  cached?: { org?: ReturnType<typeof currentMembership>; trusted?: string; full?: boolean }
) {
  const org = cached && 'org' in cached ? cached.org : currentMembership(s)
  const sources: Layer[] = []
  const user = s.read('personalPolicy')
  if (user) sources.push({ name: 'personal', rules: rules.parse(user) })
  const repo = cached?.trusted
    ? repository(cached.trusted)
    : root && existsSync(join(root, '.shikaki', 'policy.json'))
      ? repository(trustedRoot(s, root))
      : undefined
  if (repo) sources.push({ name: '.shikaki/policy.json', rules: repo })
  if (preview) sources.push({ name: 'preview', rules: rules.parse(JSON.parse(preview)) })
  if (org) {
    const p = org.policy
    sources.push(...(org.layers ?? []), {
      name: org.name,
      rules: rules.parse({
        version: 1,
        providers: p.providers?.length ? p.providers : undefined,
        models: p.models?.length ? p.models : undefined,
        budget: p.budget || undefined
      })
    })
  }
  const intent = {
    provider,
    model,
    write: uncontrolled || write,
    uncontrolled,
    tool,
    personal,
    full: cached?.full,
    network: !['offline', 'local'].includes(provider),
    spent: Number(org?.spent || 0)
  }
  return { ...decide(sources, intent), sources }
}
export function simulate(s: Store, p: Payload<'simulate'>) {
  const t = s.thread(p.sid)
  const result = evaluate(s, t.root, p.provider || t.provider, p.model || t.model, p.write, p.tool, p.preview)
  if (p.save) s.set('personalPolicy', p.preview ? rules.parse(JSON.parse(p.preview)) : null)
  return result
}
