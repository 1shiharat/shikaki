import { z } from 'zod'

/** What can be changed about how something on a page looks. Everything else is left to the source. */
export const styleKeys = [
  'color',
  'background-color',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration-line',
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
  'border-width',
  'border-style',
  'border-color',
  'border-radius',
  'box-shadow',
  'opacity',
  'object-fit',
  'flex-direction',
  'flex-wrap',
  'justify-content',
  'align-items',
  'display',
  /** Only on a page of the browser, where it stands for "it should be over there". */
  'translate'
] as const
export type StyleKey = (typeof styleKeys)[number]
export const styleKey = z.enum(styleKeys)
export const longestText = 5000
export const mostPicks = 40
export const mostEdits = 300

const words = (most: number) => z.string().max(most)
const styleValue = words(300)
/** One element that was changed, and what it was before. */
export const edit = z.object({
  id: z.number().int(),
  /** Leads to it from the outside: `main > h1.title`. */
  name: words(400),
  /** The first words in it, for people to recognize it by. */
  words: words(120),
  /** The number it was given in a copy of a file. */
  mark: z.number().int().optional(),
  at: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
  styles: z.array(z.object({ key: styleKey, from: styleValue, to: styleValue, strong: z.boolean() })).max(60),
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
export const picked = z.object({
  id: z.number().int(),
  name: words(400),
  words: words(120),
  up: z.boolean(),
  down: z.boolean(),
  /** It has words of its own that can be written over. */
  text: z.boolean(),
  picture: z.boolean(),
  /** Its children stand in a row or a column. */
  row: z.boolean(),
  /** Whether it can be written back into the file. */
  fixed: z.boolean().optional()
})
export type Picked = z.infer<typeof picked>
/** Everything the bar below the page needs to know. */
export const looked = z.object({
  picks: z.array(picked).max(mostPicks),
  /** Of the first one that was picked. Empty where the others differ. */
  values: z.partialRecord(styleKey, words(600)),
  changed: z.array(styleKey).max(styleKeys.length),
  edits: z.array(edit).max(mostEdits),
  undo: z.boolean(),
  redo: z.boolean(),
  typing: z.boolean(),
  /** The page is shown the way it was. */
  before: z.boolean(),
  /** Colors the page uses most. */
  colors: z.array(words(40)).max(16),
  /** A key for the window rather than for the page. */
  key: z.enum(['save', 'leave']).optional()
})
export type Looked = z.infer<typeof looked>
export const lookCommand = z.discriminatedUnion('do', [
  /** Changes with the same `run` are taken back together. */
  z.strictObject({
    do: z.literal('style'),
    set: z.partialRecord(styleKey, styleValue),
    /** What was picked when the person began with it. By now it may be something else. */
    on: z.array(z.number().int()).max(mostPicks).optional(),
    run: z.number().int().optional()
  }),
  z.strictObject({ do: z.literal('picture'), src: words(14_000_000), name: words(4096) }),
  z.strictObject({ do: z.literal('pick'), id: z.number().int() }),
  z.strictObject({ do: z.literal('before'), on: z.boolean() }),
  /** How much larger the frames have to be drawn, because the page is shown smaller than it is. */
  z.strictObject({ do: z.literal('scale'), by: z.number().min(1).max(10) }),
  z.strictObject({ do: z.enum(['undo', 'redo', 'up', 'down', 'remove', 'reset', 'clear', 'write', 'none']) })
])
export type LookCommand = z.infer<typeof lookCommand>

export const changedCount = (edits: Edit[]) => edits.length
type Line = { name: string; from: string; to: string }
const sides = ['top', 'right', 'bottom', 'left'] as const
/** The changes of one element the way people write them: four equal sides are one. */
export function linesOf({ styles }: Edit): Line[] {
  const left = new Map<string, Line>(styles.map(({ key, from, to }) => [key, { name: key, from, to }]))
  function join(parts: string[], name: string) {
    const found = parts.map((x) => left.get(x))
    const [first] = found
    if (!first || !found.every((x) => x && x.from === first.from && x.to === first.to)) return
    for (const part of parts) left.delete(part)
    left.set(name, { ...first, name })
  }
  for (const box of ['padding', 'margin']) {
    join(
      sides.map((x) => `${box}-${x}`),
      box
    )
    join([`${box}-top`, `${box}-bottom`], `${box}-block`)
    join([`${box}-left`, `${box}-right`], `${box}-inline`)
  }
  join(['row-gap', 'column-gap'], 'gap')
  return [...left.values()]
}
