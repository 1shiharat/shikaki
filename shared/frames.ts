/** Screen sizes a page is looked at side by side, and how they share one area. */
export type Frame = { width: number; height: number }
export type Box = { x: number; y: number; width: number; height: number }
export type Spot = {
  /** The part that shows the page, below its heading. */
  page: Box
  /** How much smaller than life the page is drawn. */
  scale: number
}
export const maxFrames = 3
export const frameLimits = { least: 200, most: 3840 }
export const screens = [
  { id: 'wide', width: 1920, height: 1080 },
  { id: 'desktop', width: 1440, height: 900 },
  { id: 'laptop', width: 1280, height: 800 },
  { id: 'tablet', width: 768, height: 1024 },
  { id: 'phone', width: 390, height: 844 },
  { id: 'smallPhone', width: 375, height: 667 }
] as const
export type Screen = (typeof screens)[number]['id']
export const firstFrames = (): Frame[] => [
  { width: 1440, height: 900 },
  { width: 390, height: 844 }
]
/** The named screen of a size, whichever way it is held. */
export const screenOf = (frame: Frame): Screen | undefined =>
  screens.find(
    (s) =>
      (s.width === frame.width && s.height === frame.height) ||
      (s.width === frame.height && s.height === frame.width)
  )?.id
/** Phones ask servers for their own pages, also when held sideways. */
export const isPhone = (frame: Frame) => Math.min(frame.width, frame.height) <= 480
export const turned = (frame: Frame): Frame => ({ width: frame.height, height: frame.width })
export const asFrame = (value: unknown): Frame | undefined => {
  const { width, height } = (value && typeof value === 'object' ? value : {}) as Partial<Frame>
  const fits = (n: unknown): n is number =>
    Number.isInteger(n) && (n as number) >= frameLimits.least && (n as number) <= frameLimits.most
  return fits(width) && fits(height) ? { width, height } : undefined
}
/** The next size worth adding: a screen of a kind that is not there yet. */
export const nextFrame = (frames: Frame[]): Frame => {
  const wanted: Screen[] = ['phone', 'desktop', 'tablet', 'laptop']
  const id = wanted.find((x) => !frames.some((f) => screenOf(f) === x)) ?? 'phone'
  const { width, height } = screens.find((s) => s.id === id)!
  return { width, height }
}

/**
 * Shares a length by the square root of what each frame wants, so that a phone stays readable next to a
 * desktop. What one frame cannot use goes to the others.
 */
function share(wants: number[], most: number[], length: number) {
  const given = wants.map(() => 0)
  let open = wants.map((_, i) => i)
  let left = length
  while (open.length) {
    const total = open.reduce((n, i) => n + Math.sqrt(wants[i]), 0)
    const part = (i: number) => (left * Math.sqrt(wants[i])) / total
    const full = open.filter((i) => part(i) >= most[i])
    for (const i of full.length ? full : open) given[i] = full.length ? most[i] : part(i)
    if (!full.length) break
    left -= full.reduce((n, i) => n + most[i], 0)
    open = open.filter((i) => !full.includes(i))
  }
  return given
}
export function arrange(
  frames: Frame[],
  area: { width: number; height: number },
  { head = 30, gap = 12 } = {}
): Spot[] {
  if (!frames.length) return []
  const inner = { width: area.width - gap * 2, height: area.height - gap * 2 }
  const spare = gap * (frames.length - 1)
  const row = share(
    frames.map((f) => f.width),
    frames.map((f) => f.width * Math.min(1, Math.max(0, (inner.height - head) / f.height))),
    Math.max(0, inner.width - spare)
  ).map((width, i) => width / frames[i].width)
  const column = share(
    frames.map((f) => f.height),
    frames.map((f) => f.height * Math.min(1, Math.max(0, inner.width / f.width))),
    Math.max(0, inner.height - spare - head * frames.length)
  ).map((height, i) => height / frames[i].height)
  // Side by side is what people asked for, so one above the other has to be clearly larger.
  const least = (scales: number[]) => Math.min(...scales)
  const down = frames.length > 1 && least(column) > least(row) * 1.6
  const scales = down ? column : row
  const size = frames.map((f, i) => ({ width: f.width * scales[i], height: f.height * scales[i] }))
  const used = down
    ? size.reduce((n, s) => n + s.height + head, spare)
    : size.reduce((n, s) => n + s.width, spare)
  let at = gap + Math.max(0, ((down ? inner.height : inner.width) - used) / 2)
  return size.map((s, i) => {
    const page = down
      ? { x: gap + (inner.width - s.width) / 2, y: at + head, ...s }
      : { x: at, y: gap + head, ...s }
    at += (down ? s.height + head : s.width) + gap
    return { page, scale: scales[i] }
  })
}
