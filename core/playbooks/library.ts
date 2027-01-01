import { z } from 'zod'
const text = z.string().trim().min(1).max(120)
export const artifact = z.strictObject({
  name: text,
  version: z.number().int().positive(),
  kind: z.enum(['tool', 'skill', 'plugins', 'theme', 'playbook']),
  description: z.string().max(1200),
  body: z.string().trim().min(1).max(60000),
  permissions: z.array(text).max(20),
  work: z.string().max(64)
})
export type Artifact = z.output<typeof artifact>
export const release = artifact.extend({
  eligible: z.boolean(),
  author: text,
  digest: z.string().length(64),
  state: z.enum(['review', 'published', 'stopped']),
  mode: z.enum(['required', 'recommended', 'optional', 'blocked']),
  rollout: z.number().int().min(0).max(100),
  audience: z.enum(['all', 'department', 'accessRole', 'person']),
  target: z.string(),
  installs: z.number().default(0),
  rating: z.number().nullable().default(null)
})
export type Release = z.output<typeof release>
export const playbook = z.strictObject({
  steps: z.array(text).min(1),
  tools: z.array(text),
  skills: z.array(text)
})
export const tool = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('http'), url: z.string().url(), method: z.enum(['GET', 'POST']) }),
  z.strictObject({ kind: z.literal('mcp'), url: z.string().url() }),
  z.strictObject({ kind: z.literal('stdio'), command: text, args: z.array(text).max(40) })
])
export function compareVersions(samples: { ok: boolean; redo: boolean; cost: number | null }[]) {
  return summarize({
    calls: samples.length,
    failures: samples.filter((v) => !v.ok).length,
    retries: samples.filter((v) => v.redo).length,
    cost: samples.some((v) => v.cost === null) ? null : samples.reduce((sum, v) => sum + (v.cost ?? 0), 0)
  })
}

export function summarize(stats: { calls: number; failures: number; retries?: number; cost: number | null }) {
  if (stats.calls < 5) return null
  return {
    rate: (stats.calls - stats.failures) / stats.calls,
    redo: stats.retries ?? null,
    cost: stats.cost === null ? null : stats.cost / stats.calls
  }
}
