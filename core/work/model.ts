import { z } from 'zod'
const text = z.string().trim().min(1).max(4000)
const link = z.strictObject({
  kind: z.enum(['conversation', 'tree', 'schedule', 'inbox', 'pr', 'commit']),
  ref: text
})
export const evidence = z.strictObject({ kind: z.enum(['testing', 'diff', 'capture']), value: text })
export const work = z
  .strictObject({
    id: z.string().uuid(),
    revision: z.number().int().nonnegative(),
    state: z.enum(['open', 'review', 'done']),
    request: z.string().max(4000),
    requester: text,
    owner: text,
    agent: text,
    model: z.string(),
    policy: z.string(),
    playbook: z.string(),
    skill: z.string().optional(),
    links: z.array(link).max(500),
    evidence: z.array(evidence).max(100),
    approver: z.string(),
    result: z.string().max(4000)
  })
  .refine(
    (value) =>
      value.state === 'open' ||
      (value.evidence.length > 0 &&
        !!value.result &&
        !!value.request &&
        (value.state === 'review' || !!value.approver))
  )
export type Work = z.infer<typeof work>
export const edit = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('describe'), request: text, owner: text }),
  z.strictObject({ kind: z.literal('link'), link }),
  z.strictObject({ kind: z.literal('evidence'), item: evidence }),
  z.strictObject({ kind: z.literal('review'), result: text }),
  z.strictObject({ kind: z.literal('approve') }),
  z.strictObject({ kind: z.literal('reopen') })
])
export function revise(current: Work, revision: number, action: z.infer<typeof edit>, actor: string): Work {
  if (current.revision !== revision) throw Error('File changed')
  const next = { ...current, revision: revision + 1 }
  if (action.kind === 'approve' && current.state === 'review')
    return work.parse({ ...next, state: 'done', approver: actor })
  if (action.kind === 'reopen' && current.state !== 'open')
    return work.parse({ ...next, state: 'open', evidence: [], approver: '', result: '' })
  if (current.state !== 'open') throw Error('File changed')
  switch (action.kind) {
    case 'describe':
      return work.parse({ ...next, request: action.request, owner: action.owner })
    case 'evidence':
      return work.parse({ ...next, evidence: [...current.evidence, action.item] })
    case 'link':
      return work.parse({ ...next, links: [...current.links, action.link] })
    case 'review':
      return work.parse({ ...next, state: 'review', result: action.result })
    default:
      throw Error('File changed')
  }
}
