import { z } from 'zod'

export const provider = z.enum(['google', 'microsoft', 'oidc'])
export const joinPolicy = z.enum(['approval', 'invite', 'auto'])
const method = provider.or(z.literal('none'))
const id = z.string().uuid()
const days = z.number().int().min(1).max(30)
const stamp = z.number().int().nonnegative()
const text = z.string().trim().min(1).max(512)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const loginState = z.object({
  method,
  required: z.boolean(),
  days,
  mode: joinPolicy,
  until: stamp,
  recovery: stamp
})
export const loginSettings = z.strictObject({
  method: provider,
  mode: joinPolicy,
  required: z.boolean(),
  days,
  issuer: z.string().trim().max(512),
  domain: text,
  clientId: text,
  secret: z.string().min(1).max(2048)
})
const target = z.union([
  z.strictObject({ url: z.string().trim().min(1).max(1024), code: id.or(digest) }),
  z.strictObject({ profile: id }),
  z.strictObject({ active: z.literal(true) })
])
export const loginCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('discover'), target }),
  z.strictObject({ action: z.literal('signin'), target }),
  z.strictObject({ action: z.literal('test'), settings: loginSettings }),
  z.strictObject({ action: z.literal('enable'), proof: digest }),
  z.strictObject({ action: z.literal('admin') }),
  z.strictObject({ action: z.literal('suspend'), id }),
  z.strictObject({ action: z.literal('restore'), id, confirmed: z.literal(true) }),
  z.strictObject({ action: z.literal('transfer'), id, confirmed: z.literal(true) }),
  z.strictObject({ action: z.literal('approve'), id: digest }),
  z.strictObject({ action: z.literal('reject'), id: digest }),
  z.strictObject({ action: z.literal('drop'), id: id.or(digest) }),
  z.strictObject({ action: z.literal('cancel') })
])
export const adminView = z.object({
  login: loginState,
  pending: z.array(z.object({ id: digest, display: text, invitee: text.optional(), member: id.nullable() })),
  sessions: z.array(
    z.object({
      id: id.or(digest),
      member: id,
      current: z.boolean(),
      valid: z.boolean(),
      created: stamp,
      until: stamp
    })
  ),
  claim: digest.optional(),
  members: z.array(
    z.object({
      id,
      person: text,
      access: text,
      revoked: z.boolean().optional(),
      eligible: z.boolean().optional()
    })
  )
})
export const loginReply = z.discriminatedUnion('status', [
  adminView.extend({ status: z.literal('admin'), callback: z.string() }),
  z.object({ status: z.literal('info'), method }),
  z.object({ status: z.literal('tested'), proof: digest, display: text }),
  z.object({ status: z.literal('joined') }),
  z.object({ status: z.literal('transferred') }),
  z.object({ status: z.literal('pending') }),
  z.object({ status: z.literal('cancelled') })
])
export type LoginReply = z.infer<typeof loginReply>
export type LoginCommand = z.infer<typeof loginCommand>
export type LoginTarget = z.infer<typeof target>
export type LoginState = z.infer<typeof loginState>
