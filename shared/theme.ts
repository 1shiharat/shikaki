import { z } from 'zod'
const color = z.string().regex(/^#[a-f0-9]{6}$/i)
export const theme = z
  .object({
    bg: color,
    panel: color,
    fg: color,
    sub: color,
    rule: color,
    accent: color,
    soft: color,
    size: z.number().int().min(12).max(22).optional(),
    space: z.number().int().min(4).max(28),
    font: z.string().regex(/^[\w ,\-]{1,80}$/),
    terminal: z.partialRecord(
      z.enum([
        'background',
        'foreground',
        'cursor',
        'green',
        'red',
        'yellow',
        'blue',
        'black',
        'white',
        'cyan',
        'magenta'
      ]),
      color
    )
  })
  .strict()
export const settings = z.object({
  theme: theme.optional(),
  keys: z.record(z.string(), z.string().max(32)).optional(),
  notify: z.boolean().optional(),
  reduce: z.boolean().optional(),
  /** Proposes what one may say next. It costs a small request for each answer, so it starts turned off. */
  nextWords: z.boolean().optional(),
  /** Stays next to the clock, and goes on when the window is closed. */
  tray: z.boolean().optional(),
  /** Keeps the computer awake while an answer is being written. */
  awake: z.boolean().optional(),
  /** The key that opens the small window from any program. */
  quick: z.string().max(60).optional(),
  /** Use the light or dark theme, whichever the computer is using now. */
  system: z.boolean().optional(),
  terminal: z
    .object({
      size: z.number().min(9).max(24).optional(),
      cursor: z.enum(['block', 'bar', 'underline']).optional(),
      blink: z.boolean().optional(),
      /** How much the terminals beside the chosen one step back, from 0 to 1. */
      dim: z.number().min(0).max(0.8).optional(),
      /** Tells about terminals nobody is looking at. Only turned off on purpose. */
      tell: z.boolean().optional()
    })
    .optional(),
  url: z.string().max(4000).optional()
})
export type TerminalLook = NonNullable<z.output<typeof settings>['terminal']>
export const usualSize = 12.5
export const usualDim = 0.35
export type Preferences = z.output<typeof settings> & {
  theme: z.output<typeof theme>
  keys: Record<string, string>
}

export const light = {
  bg: '#ffffff',
  panel: '#edf3f0',
  fg: '#232824',
  sub: '#5a615c',
  rule: '#d5dad7',
  accent: '#216442',
  soft: '#dfe9e3',
  size: 14,
  space: 12,
  font: 'system-ui',
  terminal: {
    background: '#ffffff',
    foreground: '#232a26',
    cursor: '#216442',
    green: '#11654e',
    red: '#982c39',
    blue: '#334ea3',
    yellow: '#855000',
    cyan: '#086472',
    magenta: '#953678',
    black: '#1b1e2e',
    white: '#5f6863'
  }
}
export const dark = {
  ...light,
  bg: '#181818',
  panel: '#1e1e1e',
  fg: '#ededed',
  sub: '#acacac',
  rule: '#363636',
  accent: '#8bc4a7',
  soft: '#2f3b35',
  terminal: {
    background: '#181818',
    foreground: '#ededed',
    cursor: '#8bc4a7',
    green: '#94dfa4',
    red: '#ff9181',
    blue: '#9cbdff',
    yellow: '#ffd980',
    cyan: '#74d6e1',
    magenta: '#e3a6f9',
    black: '#8c8c8c',
    white: '#fafafa'
  }
}
/** The chosen spacing as a factor of the usual one: 0.6 at the tightest, 1.6 at the widest. */
export const density = (space: number = light.space) =>
  1 + (space - light.space) * (space < light.space ? 0.05 : 0.0375)

const contrast = {
  ...dark,
  bg: '#000000',
  panel: '#000000',
  fg: '#ffffff',
  sub: '#ffffff',
  rule: '#ffffff',
  accent: '#ffff00',
  soft: '#003373',
  terminal: { ...dark.terminal, background: '#000000', foreground: '#ffffff', cursor: '#f2c14e' }
}
export const themes = { light, dark, contrast }

type Theme = z.output<typeof theme>
/** What the light and the dark theme were before. A copy of them stands in saved preferences. */
export const former = [
  {
    bg: '#ffffff',
    panel: '#f4f7f5',
    fg: '#18241e',
    sub: '#59685f',
    rule: '#dfe6e2',
    accent: '#087a55',
    soft: '#dfefe6',
    terminal: {
      ...light.terminal,
      background: '#fcfaf4',
      foreground: '#242538',
      cursor: '#5933ad',
      white: '#646479'
    }
  },
  {
    bg: '#151a18',
    panel: '#1c2421',
    fg: '#f1f6f3',
    sub: '#a7bcb1',
    rule: '#394b43',
    accent: '#7dd3a7',
    soft: '#254938',
    terminal: {
      ...dark.terminal,
      background: '#15172a',
      foreground: '#f1f0ff',
      cursor: '#f2c14e',
      black: '#9393aa',
      white: '#fafaff'
    }
  }
]
const colors = ({ bg, panel, fg, sub, rule, accent, soft, terminal }: Omit<Theme, 'space' | 'font'>) =>
  [
    bg,
    panel,
    fg,
    sub,
    rule,
    accent,
    soft,
    ...Object.entries(terminal)
      .map((pair) => pair.join())
      .sort()
  ]
    .join()
    .toLowerCase()
/** Whoever never chose colors gets the present ones. A single changed color makes the theme their own. */
export function renewed(saved: Theme): Theme {
  const at = former.findIndex((x) => colors(x) === colors(saved))
  if (at < 0) return saved
  const { size, space, font } = saved
  return { ...[light, dark][at], size, space, font }
}
