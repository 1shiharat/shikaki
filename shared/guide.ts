import { z } from 'zod'
export const guideMode = z.enum([
  'choose',
  'solo',
  'join',
  'admin',
  'library',
  'receive',
  'team',
  'policy',
  'hidden',
  'done'
])
export const trial = z.object({
  sid: z.number().int().positive(),
  kind: z.enum(['read', 'change', 'research']),
  evidence: z.string(),
  file: z.string(),
  revision: z.number().optional(),
  answer: z.string().optional(),
  provider: z.string()
})
export type Guide = { mode: z.infer<typeof guideMode>; trial?: z.infer<typeof trial> }
export const tutorial = z.object({
  sid: z.number().int().positive(),
  kind: z.enum(['read', 'change', 'research']),
  provider: z.enum(['offline', 'local', 'claude', 'codex']),
  request: z.string().trim().min(1).max(500)
})
