import { z } from 'zod'
const id = z.string().uuid()
const label = z.string().trim().min(1).max(128)
const assignment = { access: label, units: z.array(id).max(16) }
const rights = z.array(z.enum(['invite', 'manage', 'read', 'publish', 'govern', 'use']))
export const directoryCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('directory') }),
  z.strictObject({
    action: z.literal('unit'),
    name: label,
    parent: id.or(z.literal('')),
    kind: z.enum(['team', 'department'])
  }),
  z.strictObject({ action: z.literal('role'), name: label, rights }),
  z
    .strictObject({
      action: z.literal('assign'),
      ids: z.array(id).min(1).max(200),
      access: label.optional(),
      units: assignment.units.optional()
    })
    .refine((p) => p.access !== undefined || p.units !== undefined),
  z.strictObject({ action: z.literal('retire'), id, successor: id }),
  z.strictObject({
    action: z.literal('bulk'),
    entries: z
      .array(
        z.strictObject({
          person: label,
          ttl: z.number().int().positive(),
          seats: z.number().int().positive(),
          ...assignment
        })
      )
      .min(1)
      .max(200)
  })
])
export const directoryResult = z.object({
  people: z
    .array(
      z.object({
        id,
        person: label,
        revoked: z.boolean(),
        editable: z.boolean(),
        connections: z.number().int().nonnegative().optional(),
        ...assignment
      })
    )
    .default([]),
  roles: z.array(z.object({ id: label, name: label, rights: z.array(label) })).default([]),
  departments: z.array(z.object({ id, name: label, path: z.array(id), kind: label })).default([]),
  links: z.array(z.string()).default([])
})
export type DirectoryResult = z.output<typeof directoryResult>
