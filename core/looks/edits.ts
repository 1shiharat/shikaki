import { z } from 'zod'

const sides = ['top', 'right', 'bottom', 'left'] as const
const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const
/** What can be changed about how something on a page looks. Everything else is left to the source. */
export const styleKeys = [
  'color',
  'background-color',
  'background-image',
  'background-size',
  'background-position',
  'background-repeat',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration-line',
  'text-transform',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'row-gap',
  'column-gap',
  'width',
  'height',
  'min-width',
  'max-width',
  'min-height',
  'max-height',
  'overflow',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-right-style',
  'border-bottom-style',
  'border-left-style',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
  'box-shadow',
  'filter',
  'backdrop-filter',
  'opacity',
  'mix-blend-mode',
  'object-fit',
  'object-position',
  'display',
  'flex-direction',
  'flex-wrap',
  'justify-content',
  'align-items',
  'align-content',
  'flex-grow',
  'flex-basis',
  'align-self',
  'justify-self',
  'rotate',
  'transform-origin',
  /** Only on a page of the browser: how much larger it is drawn, together with everything in it. */
  'scale',
  /** Only there as well: how far it should be from where it is. */
  'translate'
] as const
export type StyleKey = (typeof styleKeys)[number]
export type Styles = Partial<Record<StyleKey, string>>
export const styleKey = z.enum(styleKeys)
export const longestText = 5000
export const mostPicks = 40
export const mostEdits = 300
/** Longer values are neither changed nor written down, because half of one means something else. */
export const longestValue = 4000

const words = (most: number) => z.string().max(most)
const styleValue = words(longestValue)
const size = z.object({ width: z.number(), height: z.number() })
/** One element that was changed, and what it was before. */
export const edit = z.object({
  id: z.number().int(),
  /** Leads to it from the outside: `main > h1.title`. */
  name: words(400),
  /** The first words in it, for people to recognize it by. */
  words: words(120),
  /** The number it was given in a copy of a file. */
  mark: z.number().int().optional(),
  at: size.extend({ x: z.number(), y: z.number() }),
  styles: z
    .array(
      z.object({
        key: styleKey,
        /** For people to read. Long ones are cut, and pictures only named. */
        from: styleValue,
        to: styleValue,
        strong: z.boolean(),
        /** For a file: the whole value, and the one it had, with numbers for pictures. */
        css: styleValue.optional(),
        was: styleValue.optional()
      })
    )
    .max(styleKeys.length),
  /** `part` counts the texts right inside of it. */
  texts: z
    .array(
      z.object({
        part: z.number().int(),
        from: words(20000),
        to: words(longestText),
        /** Line ends and spaces around it count, as in `pre`. */
        whole: z.boolean().optional()
      })
    )
    .max(mostPicks),
  /** The picture it shows instead, by the name of its file. */
  picture: z.object({ from: words(300), to: words(4096) }).optional(),
  gone: z.boolean().optional()
})
export type Edit = z.infer<typeof edit>
/** What a person hid for a while, by the section it belongs to. */
const kept = z.record(words(20), words(20000))
export type Kept = z.infer<typeof kept>
export const picked = z.object({
  id: z.number().int(),
  name: words(400),
  words: words(120),
  up: z.boolean(),
  down: z.boolean(),
  /** It has words of its own that can be written over. */
  text: z.boolean(),
  /** It is a picture, or something else that brings its own size along. */
  replaced: z.boolean(),
  /** Whether it can be written back into the file. */
  fixed: z.boolean().optional(),
  /** Of itself. `width` and `height` are as they are written, such as `auto`. */
  values: z.partialRecord(styleKey, styleValue),
  /** What the changed ones were. */
  was: z.partialRecord(styleKey, styleValue),
  kept,
  box: size,
  /** What edges and padding take of its width and height, where they come on top. */
  less: size,
  /** Out of the flow, or beside other words. */
  loose: z.boolean(),
  /** The room it stands in, and how things are placed there. */
  parent: size.extend({
    display: words(60),
    direction: words(20),
    align: words(60),
    justify: words(60),
    /** How large its letters are. */
    font: z.number()
  }),
  /** What a share of its width or height is a share of, or 0 where that cannot be told. */
  block: size,
  /** The room inside of it. */
  inner: size,
  /** How its children stand now, and how many there are. */
  flow: z.enum(['row', 'column']),
  children: z.number().int(),
  photo: size
    .extend({
      name: words(300),
      kind: z.enum(['image', 'background']),
      changed: z.boolean(),
      src: words(60000),
      broken: z.boolean()
    })
    .optional()
})
export type Picked = z.infer<typeof picked>
/** Everything the panel beside the page needs to know. */
export const looked = z.object({
  /** Counts up, so that an old answer that comes late is known as one. */
  turn: z.number().int(),
  picks: z.array(picked).max(mostPicks),
  edits: z.array(edit).max(mostEdits),
  undo: z.boolean(),
  redo: z.boolean(),
  typing: z.boolean(),
  /** The page is shown the way it was. */
  before: z.boolean(),
  /** Colors the page uses most. */
  colors: z.array(words(40)).max(24),
  /** Typefaces the page uses. */
  fonts: z.array(words(200)).max(40),
  /** How large the window of the page is, and the size letters are counted from there. */
  view: size.extend({ rem: z.number() }),
  /** What the numbers in `css` stand for, each of them once. */
  images: z
    .array(z.object({ n: z.number().int().min(0), src: words(3_000_000) }))
    .max(1000)
    .optional(),
  /** A key for the panel rather than for the page. */
  key: z.enum(['save', 'leave', 'scale']).optional()
})
export type Looked = z.infer<typeof looked>
export const nothing: Looked = {
  turn: 0,
  picks: [],
  edits: [],
  undo: false,
  redo: false,
  typing: false,
  before: false,
  colors: [],
  fonts: [],
  view: { width: 0, height: 0, rem: 16 }
}
const id = z.number().int()
const run = z.number().int().optional()
export const alignments = ['left', 'center', 'right', 'top', 'middle', 'bottom'] as const
export type Alignment = (typeof alignments)[number]
export const lookCommand = z.discriminatedUnion('do', [
  /** Changes with the same `run` are taken back together. */
  z.strictObject({
    do: z.literal('style'),
    sets: z
      .array(z.strictObject({ id, set: z.partialRecord(styleKey, styleValue), kept: kept.optional() }))
      .max(mostPicks),
    run
  }),
  /** Takes back what a run did, as if it had never been. */
  z.strictObject({ do: z.literal('drop'), run: z.number().int() }),
  /** Single things of one element become what they were. */
  z.strictObject({
    do: z.literal('back'),
    id,
    keys: z.array(styleKey).max(styleKeys.length),
    what: z.enum(['texts', 'picture', 'gone']).optional()
  }),
  z.strictObject({ do: z.literal('align'), to: z.enum(alignments) }),
  z.strictObject({ do: z.literal('picture'), id, src: words(14_000_000), name: words(4096) }),
  z.strictObject({ do: z.literal('pick'), id }),
  /** Frames something the pointer is on in the list of changes. */
  z.strictObject({ do: z.literal('point'), id: id.optional() }),
  z.strictObject({ do: z.literal('before'), on: z.boolean() }),
  /** How much larger the frames have to be drawn, because the page is shown smaller than it is. */
  z.strictObject({ do: z.literal('scale'), by: z.number().min(1).max(10) }),
  /** The color of the frames, and whether width and height hold together. */
  z.strictObject({
    do: z.literal('tune'),
    accent: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .optional(),
    ratio: z.boolean().optional()
  }),
  z.strictObject({ do: z.enum(['undo', 'redo', 'up', 'down', 'remove', 'reset', 'clear', 'write', 'none']) })
])
export type LookCommand = z.infer<typeof lookCommand>

export type Line = { name: string; from: string; to: string; keys: StyleKey[] }
/** The changes of one element the way people write them: four equal sides are one. */
export function linesOf({ styles }: Pick<Edit, 'styles'>): Line[] {
  const left = new Map<string, Line>(
    styles.map(({ key, from, to }) => [key, { name: key, from, to, keys: [key] }])
  )
  function join(names: string[], name: string) {
    const found = names.map((x) => left.get(x))
    const [first] = found
    if (!first || !found.every((x) => x && x.from === first.from && x.to === first.to)) return
    for (const part of names) left.delete(part)
    left.set(name, { ...first, name, keys: found.flatMap((x) => x!.keys) })
  }
  for (const box of ['padding', 'margin']) {
    join(
      sides.map((x) => `${box}-${x}`),
      box
    )
    join([`${box}-top`, `${box}-bottom`], `${box}-block`)
    join([`${box}-left`, `${box}-right`], `${box}-inline`)
  }
  for (const part of ['width', 'style', 'color'])
    join(
      sides.map((x) => `border-${x}-${part}`),
      'border-' + part
    )
  join(
    corners.map((x) => `border-${x}-radius`),
    'border-radius'
  )
  join(['row-gap', 'column-gap'], 'gap')
  // By itself this only says around which point something would grow.
  if (!left.has('scale') && !left.has('rotate')) left.delete('transform-origin')
  return [...left.values()]
}
/** The end of a path is what people know something by. */
export const shortName = (name: string) =>
  name
    .split(' > ')
    .pop()!
    .replace(/^[a-z][\w-]*(?=#)/, '')
