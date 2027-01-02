import { z } from 'zod'
import { lookCommand, type Looked } from '../core/looks/edits'

/** The panel over a page, the bar below it, and the small window for colors. Each is a view of its own. */
export const panelParts = ['panel', 'bar', 'pop'] as const
export type PanelPart = (typeof panelParts)[number]
const length = z.number().finite().min(0).max(20000)
/** Everything the panel can ask for. Only its own window is listened to. */
export const panelAsk = z.discriminatedUnion('ask', [
  z.strictObject({ ask: z.literal('ready') }),
  z.strictObject({ ask: z.literal('look'), command: lookCommand }),
  /** Where a part lies over the page, or nowhere. `front` lets the keys go there. */
  z.strictObject({
    ask: z.literal('place'),
    part: z.enum(panelParts),
    spot: z.strictObject({ x: length, y: length, width: length, height: length }).nullable(),
    front: z.boolean().optional()
  }),
  /** Puts the words into the draft of the conversation. Nothing is sent. */
  z.strictObject({ ask: z.literal('attach'), text: z.string().min(1).max(200000) }),
  /** `settled` says that nothing typed is waiting in a field any more. */
  z.strictObject({ ask: z.enum(['leave', 'save', 'page', 'settled']) }),
  /** Pictures of the project whose name has this in it. */
  z.strictObject({ ask: z.literal('files'), q: z.string().max(200) }),
  z.strictObject({ ask: z.literal('image'), file: z.string().min(1).max(4096) })
])
export type PanelAsk = z.infer<typeof panelAsk>
export type PanelNews = {
  state?: Looked
  /** The page went elsewhere, and what was changed can only still be handed on. */
  over?: boolean
  /** Whether something was changed that is neither handed on nor given up. Only main decides about this. */
  pending?: boolean
  /** Where the changes belong to. */
  url?: string
  /** How large the page is shown, in the pixels of the panel. */
  page?: { width: number; height: number }
  /** A file that is shown the way it looks, by its name, which is empty where it has none. */
  paper?: string
  /** The person went on in the page. */
  left?: boolean
  /** What is being typed has to count now. */
  settle?: boolean
}
export type PanelBridge = {
  ask: (ask: PanelAsk) => Promise<unknown>
  listen: (then: (news: PanelNews) => void) => void
}
