import { z } from 'zod'
import { artifact, release, type Release } from '../../core/playbooks/library'
const hash = z.string().regex(/^[a-f0-9]{64}$/)
export const libraryCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['list', 'library', 'discover']) }),
  z.strictObject({ action: z.enum(['validate', 'save', 'propose']), artifact }),
  z.strictObject({
    action: z.literal('publish'),
    hash,
    mode: release.shape.mode,
    audience: release.shape.audience,
    target: z.string().max(100),
    rollout: release.shape.rollout,
    stop: z.boolean()
  }),
  z.strictObject({
    action: z.literal('feedback'),
    hash,
    rating: z.union([z.literal(0), z.literal(1), z.literal(-1)])
  }),
  z.strictObject({ action: z.enum(['enable', 'disable', 'export', 'forget']), hash }),
  z.strictObject({
    action: z.literal('use'),
    hash,
    input: z.string().max(16000),
    key: z.string().max(8000).optional()
  })
])
export type LibraryState = {
  damaged: number
  entries: Release[]
  active: string[]
  output?: string
  preview?: Release
  files?: string[]
  local: string[]
}
