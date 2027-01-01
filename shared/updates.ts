import { z } from 'zod'
export const feedURL = z
  .string()
  .max(2000)
  .url()
  .refine((value) => {
    try {
      const u = new URL(value)
      return u.protocol === 'https:' && !u.username && !u.password && !u.hash
    } catch {
      return false
    }
  })
export const channel = z
  .object({
    url: feedURL,
    publicKey: z.string().regex(/^[A-Za-z0-9+/]{59}=$/)
  })
  .strict()
export type Channel = z.infer<typeof channel>
export const updateAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('check'), url: feedURL.optional() }).strict(),
  z.object({ action: z.literal('auto'), enabled: z.boolean() }).strict(),
  z
    .object({ action: z.enum(['status', 'import', 'reset', 'open', 'download', 'cancel', 'install']) })
    .strict()
])
export type UpdateAction = z.infer<typeof updateAction>
export type UpdateState = {
  current: string
  platform: string
  url: string
  auto: boolean
  fingerprint?: string
  managed: boolean
  phase:
    | 'idle'
    | 'checking'
    | 'latest'
    | 'available'
    | 'scheduled'
    | 'downloading'
    | 'ready'
    | 'installing'
    | 'failed'
  error?: 'updateNetwork' | 'updateInvalid' | 'updateInstallError' | 'updateConfigError' | 'updateStorage'
  version?: string
  notes?: string
  checked?: number
  starts?: number
  bytes?: number
  size?: number
  canReplace: boolean
}
