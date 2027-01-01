import { z } from 'zod'
const id = z.string().uuid()
const share = z.strictObject({
  scope: z.enum(['team', 'department', 'org']),
  kind: z.enum(['conversation', 'instructions', 'playbook', 'policy', 'schedule', 'inbox']),
  unit: z.string(),
  owner: id,
  notify: id,
  due: z.number().int(),
  body: z.string().min(1).max(8000)
})
const revision = z.number().int().positive()
export const operationCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['history', 'shared']) }),
  share.extend({ action: z.literal('share') }),
  z.strictObject({
    action: z.literal('resolve'),
    id,
    schedule: z.boolean(),
    owner: z.string(),
    revision,
    state: z.enum(['done', 'failed'])
  })
])
export const operations = z.object({
  shared: z
    .array(
      share.extend({
        id,
        author: id,
        state: z.string(),
        created: z.number(),
        revision,
        resolved: z.number().optional()
      })
    )
    .default([]),
  history: z
    .array(
      z.object({
        ts: z.string(),
        action: z.string(),
        actor: z.string(),
        target: z.string(),
        hash: z.string()
      })
    )
    .default([]),
  valid: z.boolean().optional()
})
