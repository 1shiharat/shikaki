import { z } from 'zod'
export const axes = [
  'org',
  'department',
  'team',
  'person',
  'project',
  'provider',
  'model',
  'tool',
  'skill',
  'plugin',
  'playbook',
  'outcome',
  'day'
] as const
const date = z.string().regex(/^\d{4}-\d\d-\d\d$/)
export const query = z.object({
  from: date,
  until: date,
  axis: z.enum(axes),
  mine: z.boolean(),
  filters: z.partialRecord(z.enum(axes), z.string().max(256))
})
const measure = z.number().nullable()
export const statistics = z.object({
  rows: z.array(
    z.object({
      value: z.string(),
      name: z.string(),
      active: z.number(),
      calls: z.number(),
      failures: z.number(),
      denials: z.number(),
      retries: z.number().optional(),
      cost: measure,
      tokens: measure,
      ms: measure,
      retained: measure,
      prior: measure
    })
  ),
  attention: z
    .object({
      pending: z.number(),
      reviews: z.number(),
      older: z.number(),
      failed: measure,
      inbox: z.object({ volume: z.number(), remaining: z.number(), response: measure }).nullable()
    })
    .nullish(),
  hidden: z.boolean(),
  inactive: measure
})
export type Query = z.output<typeof query>
export type Statistics = z.output<typeof statistics>
