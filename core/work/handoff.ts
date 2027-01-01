import { z } from 'zod'
import { evidence } from './model'
const id = z.string().uuid()
const text = z.string().trim().max(4000)
// PHP and the editor both enforce these limits in UTF-16 code units.
export const artifact = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1)
    .refine((value) => value.length <= 120),
  language: z.string().regex(/^[a-z0-9_+.-]{1,32}$/i),
  body: z.string().refine((value) => value.length <= 32000),
  version: z.number().int().min(1).max(1000000)
})
export type DocumentVersion = z.output<typeof artifact>
export const packet = z.strictObject({
  version: z.literal(1),
  id,
  work: id,
  from: text,
  goal: text.min(1),
  progress: text,
  decisions: text,
  unresolved: text,
  files: text,
  agent: text,
  // What the sender recorded as checked, newest last. Absent when there is nothing, or nothing to share.
  evidence: z.array(evidence).min(1).max(20).optional(),
  artifact: artifact.optional()
})
export type Packet = z.output<typeof packet>
const revision = z.number().int().positive()
export const exchange = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('exchange') }),
  z.strictObject({ action: z.literal('offer'), id, packet, to: id, approver: id }),
  z.strictObject({ action: z.literal('accept'), id, revision }),
  z.strictObject({ action: z.literal('cancel'), id, revision }),
  z.strictObject({
    action: z.literal('deliver'),
    id,
    packet: id,
    revision,
    result: text.min(1),
    evidence: z.array(evidence).min(1)
  }),
  z.strictObject({ action: z.literal('decide'), id, revision, approved: z.boolean() })
])
export const sharedWork = z.object({
  id,
  packet,
  owner: id,
  from: id,
  to: id,
  approver: id,
  revision,
  state: z.enum(['pending', 'open', 'review', 'done', 'cancelled']),
  result: text,
  evidence: z.array(evidence),
  sent: z.number(),
  accepted: z.number().optional()
})
export type SharedWork = z.output<typeof sharedWork>
