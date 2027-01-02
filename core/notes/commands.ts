import { z } from 'zod'
import { box, element, facts, ink, most, part, size, stroke, styleNames, styles, target } from './shape'

const ref = z.number().int().positive()
const spot = { x: z.number().finite(), y: z.number().finite(), from: size }
const points = z.array(z.tuple([z.number().finite(), z.number().finite()])).min(1)
/** What is drawn into the page for a note that was kept. */
export const mark = z.strictObject({
  id: z.uuid(),
  number: z.number().int().positive(),
  targets: z.array(target).min(1).max(most.targets),
  drawn: z.boolean(),
  strokes: z.array(stroke).max(most.strokes)
})
export type Mark = z.infer<typeof mark>
export const scrollKeys = ['up', 'down', 'left', 'right', 'pageUp', 'pageDown', 'home', 'end'] as const

/**
 * Everything the part inside of a page can be asked. `from` is the size of the window a spot was measured in,
 * because the page may be shown smaller or larger than it thinks it is.
 */
export const noteCommand = z.discriminatedUnion('do', [
  /** Draws the frame around what lies there, and tells whether it is the number of a note. */
  z.strictObject({ do: z.literal('over'), ...spot, frame: z.boolean() }),
  z.strictObject({ do: z.literal('away') }),
  z.strictObject({ do: z.literal('pick'), ...spot }),
  z.strictObject({ do: z.literal('part'), box, from: size }),
  /** The same for a box that is measured in the document, such as that of a drawing. */
  z.strictObject({ do: z.literal('partAt'), box }),
  /** The elements whose middle lies in a box. */
  z.strictObject({
    do: z.literal('inside'),
    box,
    from: size,
    most: z.number().int().min(1).max(most.dragged)
  }),
  /** Finds what was pointed at before, after the page was loaded anew. */
  z.strictObject({ do: z.literal('again'), targets: z.array(target).max(most.targets) }),
  z.strictObject({ do: z.literal('step'), ref, by: z.enum(['up', 'down']) }),
  /** From the window to the document. */
  z.strictObject({ do: z.literal('points'), points: points.max(most.points), from: size }),
  z.strictObject({
    do: z.literal('draft'),
    targets: z.array(target).max(most.targets),
    strokes: z.array(stroke).max(most.strokes),
    from: size
  }),
  z.strictObject({ do: z.literal('touch'), ...spot }),
  z.strictObject({ do: z.literal('looks'), ref }),
  z.strictObject({ do: z.literal('wear'), refs: z.array(ref).max(most.targets), styles }),
  z.strictObject({
    do: z.literal('marks'),
    marks: z.array(mark).max(most.notes),
    ink,
    on: ink,
    calm: z.boolean()
  }),
  z.strictObject({ do: z.literal('show'), id: z.uuid() }),
  z.strictObject({ do: z.literal('scroll'), by: z.enum(scrollKeys) }),
  /** Takes everything but the draft away for a picture, and tells where the draft is. */
  z.strictObject({ do: z.literal('still'), on: z.boolean() }),
  z.strictObject({ do: z.literal('facts') })
])
export type NoteCommand = z.infer<typeof noteCommand>
export type NoteDo = NoteCommand['do']

const nothing = z.null()
/** What comes out of a page is only believed as far as it has the right shape. */
export const noteReplies = {
  over: z.strictObject({ note: z.uuid().optional() }),
  away: nothing,
  pick: element.nullable(),
  part,
  partAt: part,
  inside: z.array(element).max(most.dragged),
  again: z.array(ref.nullable()).max(most.targets),
  step: element.nullable(),
  points: z.array(z.tuple([z.number().finite(), z.number().finite()])).max(most.points),
  draft: box.nullable(),
  touch: z.strictObject({ stroke: z.number().int().optional(), target: z.number().int().optional() }),
  looks: z.strictObject({
    values: z.partialRecord(z.enum(styleNames), z.string().max(200)),
    colors: z.array(z.string().max(40)).max(8)
  }),
  /** The names whose value the page does not understand. */
  wear: z.array(z.enum(styleNames)).max(styleNames.length),
  marks: nothing,
  show: z.boolean(),
  scroll: nothing,
  /** As parts of the window, from 0 to 1. */
  still: box.nullable(),
  facts
} satisfies Record<NoteDo, z.ZodType>
export type NoteReply<K extends NoteDo> = z.infer<(typeof noteReplies)[K]>
