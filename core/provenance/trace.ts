import { z } from 'zod'
const positive = z.number().int().positive().max(10_000_000)
export const trace = z
  .strictObject({
    path: z
      .string()
      .min(1)
      .max(2048)
      .refine((p) => !/[\0\r\n\\]|(^|\/)\.\.?($|\/)|^\/|^:/.test(p)),
    start: positive,
    end: positive,
    action: z.enum(['lookup', 'preview', 'record']),
    expected: z.string().length(64).optional()
  })
  .refine((v) => v.end >= v.start)
export const attribution = z.strictObject({
  version: z.literal(1),
  work: z.string().uuid(),
  revision: z.number(),
  commit: z.string().regex(/^[0-9a-f]{40,64}$/),
  path: z.string(),
  start: positive,
  end: positive,
  requester: z.string(),
  agent: z.string(),
  model: z.string().nullable(),
  policy: z.string().nullable(),
  playbook: z.string().nullable(),
  skill: z.string().nullable().optional(),
  tests: z.array(z.string()),
  approver: z.string()
})
export type TraceResult = {
  status: 'unknown' | 'invalid' | 'saved' | 'check' | 'preview'
  record?: z.infer<typeof attribution>
  digest?: string
}
export function includesRange(diff: string, start: number, end: number) {
  return Array.from(diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)).some((m) => {
    const first = Number(m[1])
    return first <= start && first + Number(m[2] ?? 1) > end
  })
}
