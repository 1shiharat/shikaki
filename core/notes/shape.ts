import { z } from 'zod'

/** How much there can be of everything, so that neither a page nor a slip of the hand grows without end. */
export const most = {
  notes: 60,
  comment: 2000,
  targets: 24,
  /** What one drag with Shift can take in. */
  dragged: 20,
  strokes: 12,
  points: 400,
  words: 300,
  /** From the second target on, little is enough to recognize it by. */
  fewWords: 120,
  html: 1500,
  selector: 700,
  css: 700,
  value: 120,
  styles: 60,
  styleValue: 80,
  pictures: 6,
  /** Bytes of text for the conversation, which takes 200000 characters with what is there already. */
  handed: 180 * 1024
} as const
/** From here on a press that moves is a drag, and this is the least a part of a page measures. */
export const dragFrom = 5
export const leastPart = 6

const far = z.number().finite().min(-1e7).max(1e7)
const long = z.number().finite().min(0).max(1e7)
const text = (n: number) => z.string().max(n)
export const box = z.strictObject({ x: far, y: far, width: long, height: long })
export type Box = z.infer<typeof box>
export const size = z.strictObject({ width: long, height: long })
export type Size = z.infer<typeof size>
export const ink = z.string().regex(/^#[0-9a-f]{6}$/i)

export const element = z.strictObject({
  kind: z.literal('element'),
  /** The number it has in the page while it is being written about. */
  ref: z.number().int().positive().optional(),
  selector: text(most.selector),
  tag: text(60),
  words: text(most.words),
  html: text(most.html),
  attributes: text(most.html),
  css: text(most.css),
  /** Where it is in the document, and where it was in the window. */
  at: box,
  seen: box
})
/** A part of a page, found again by something that stays near it. */
export const part = z.strictObject({
  kind: z.literal('part'),
  at: box,
  seen: box,
  near: z
    .strictObject({
      selector: text(most.selector),
      tag: text(60),
      words: text(most.words),
      seen: box,
      x: far,
      y: far
    })
    .optional()
})
export const target = z.discriminatedUnion('kind', [element, part])
export type Target = z.infer<typeof target>
export type ElementTarget = z.infer<typeof element>
export type PartTarget = z.infer<typeof part>

export const shapes = ['free', 'line', 'arrow', 'rect'] as const
export const stroke = z.strictObject({
  shape: z.enum(shapes),
  color: ink,
  points: z
    .array(z.tuple([far, far]))
    .min(1)
    .max(most.points)
})
export type Stroke = z.infer<typeof stroke>

export const styleNames = [
  'font-size',
  'font-weight',
  'line-height',
  'opacity',
  'border-radius',
  'border-width',
  'gap',
  'color',
  'background-color',
  'border-color',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left'
] as const
export type StyleName = (typeof styleNames)[number]
export const styles = z.partialRecord(z.enum(styleNames), text(most.styleValue))
export type Styles = z.infer<typeof styles>
export const change = z.strictObject({
  name: text(40),
  from: text(most.styleValue),
  to: text(most.styleValue)
})
export type Change = z.infer<typeof change>

export const facts = z.strictObject({
  title: text(300),
  width: long,
  height: long,
  ratio: z.number().finite().min(0).max(20),
  x: far,
  y: far,
  /** Shown by the viewer for documents, which lets nobody look inside. */
  pdf: z.boolean()
})
export type Facts = z.infer<typeof facts>

/** What the person writes, and what it is about. */
export const draft = z.strictObject({
  comment: z.string().trim().min(1).max(most.comment),
  targets: z.array(target).min(1).max(most.targets),
  /** There are only strokes, and the target is the part they cover. */
  drawn: z.boolean(),
  strokes: z.array(stroke).max(most.strokes),
  styles: z.array(change).max(most.styles)
})
export type Draft = z.infer<typeof draft>
export const note = draft.extend({
  id: z.uuid(),
  made: z.number().int().positive(),
  url: z.string().max(4096),
  facts,
  /** The size it was seen in, when sizes stand side by side. */
  screen: size.optional()
})
export type Note = z.infer<typeof note>
/** What is still being written, with all that is needed to go on with it at another time. */
export const opened = z.strictObject({
  id: z.uuid(),
  /** One that was kept before, of which the words are changed. */
  note: z.uuid().optional(),
  comment: text(most.comment),
  targets: z.array(target).max(most.targets),
  strokes: z.array(stroke).max(most.strokes),
  styles,
  /** What the first element looked like before. */
  before: z.partialRecord(z.enum(styleNames), text(200)),
  /** The part under the strokes, and the page as it was when this began. */
  part: part.optional(),
  facts: facts.optional(),
  /** Which pictures of the kept note stay, by their place. */
  keep: z.array(z.number().int().min(0).max(most.pictures)).max(most.pictures)
})
export type Opened = z.infer<typeof opened>
/** With everything the list needs to show it. */
export type NoteRow = Note & {
  thumb?: string
  pictures: number
  /** The app took one of where it is. */
  cut: boolean
}
export const kindOf = ({ targets, drawn }: Pick<Draft, 'targets' | 'drawn'>) =>
  targets.length > 1 ? 'several' : drawn ? 'drawn' : targets[0]?.kind === 'part' ? 'part' : 'element'
/** Two addresses are the same page when only the place in it differs. */
export const pageOf = (url: string) => url.split('#')[0]
/** In the order in which each page was first written about. */
export function byPage<N extends Note>(notes: N[]) {
  const pages = new Map<string, N[]>()
  for (const x of notes) pages.set(pageOf(x.url), [...(pages.get(pageOf(x.url)) ?? []), x])
  return pages
}
/** All of them, page by page. Their place in it is the number each one has everywhere. */
export const inOrder = <N extends Note>(notes: N[]) => [...byPage(notes).values()].flat()
export const numbersOf = (notes: Note[]): ReadonlyMap<string, number> =>
  new Map(inOrder(notes).map((x, i) => [x.id, i + 1]))
export const sameSize = (a?: Size, b?: Size) => a?.width === b?.width && a?.height === b?.height
