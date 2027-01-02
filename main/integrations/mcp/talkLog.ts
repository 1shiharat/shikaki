import { z } from 'zod'
import { reader } from '../../../shared/integrations/mcp'
import type { TalkItem } from '../../../shared/integrations/talk'

/** What the AI is told of the conversation, as it remembers nothing itself. Secrets were taken out before. */
const line = z.object({ from: z.enum(['person', 'you', 'tool', 'app']), text: z.string() })
export type Line = z.output<typeof line>
const id = z.string()
const item = z.discriminatedUnion('by', [
  z.object({ id, by: z.enum(['person', 'ai']), text: z.string() }),
  z.object({
    id,
    by: z.literal('step'),
    tool: z.string(),
    state: z.enum(['busy', 'done', 'failed']),
    count: z.number().optional(),
    about: z.string().optional()
  }),
  z.object({
    id,
    by: z.literal('card'),
    rev: z.number(),
    over: z.enum(['done', 'dropped']).optional(),
    card: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('linked'), feed: z.string(), name: z.string(), count: z.number() }),
      z.object({ kind: z.literal('past') })
    ])
  })
])
export const kept = z
  .object({
    items: z.array(item).transform((x): TalkItem[] => x),
    log: line.array(),
    ai: reader.optional()
  })
  .catch(() => ({ items: [], log: [] }))
  .default(() => ({ items: [], log: [] }))
export const cut = (text: string, most: number) => (text.length > most ? text.slice(0, most) + '…' : text)
const room = 60000
/** Cards hold whole commands and letters, and what they would do is forgotten by then. So they stay out. */
export const forGood = (items: TalkItem[]) =>
  items
    .slice(-120)
    .map((x) =>
      x.by === 'card' && x.card.kind !== 'linked' ? { ...x, busy: undefined, card: { kind: 'past' } } : x
    )
/** The newest lines that have room, each as data of its own, so that no text can pass for another line. */
export function forAI(log: Line[], before: string) {
  const taken: string[] = []
  let size = 0
  for (const x of log.toReversed()) {
    const text = JSON.stringify(x)
    size += text.length
    if (size > room && taken.length) break
    taken.unshift(text)
  }
  return [before, 'The conversation so far, one line for each part. Go on from the last one.', ...taken]
    .filter(Boolean)
    .join('\n\n')
}
