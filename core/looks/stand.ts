type Size = { width: number; height: number }
export type Side = 'left' | 'right'
export type Rect = Size & { x: number; y: number }

export const widths = { least: 260, usual: 280, most: 460 }
/** Room around the panel for its shadow. */
export const edge = 12
const gap = 10
const barRoom = 54
export const heldWidth = (n: number) => Math.round(Math.max(widths.least, Math.min(widths.most, n)))
/** What the place leaves of the panel: it becomes a sheet in a narrow one, and closes up in a low one. */
export function shapeOf({ width, height }: Size) {
  const sheet = width <= 510
  const low = height <= 480
  const top = low ? 4 : gap
  return {
    sheet,
    low,
    top,
    room: Math.max(
      120,
      sheet ? Math.round(height * 0.51) : height - (low || width <= 830 ? barRoom + top + gap : 2 * gap)
    )
  }
}
const held = (n: number, most: number) => Math.round(Math.max(0, Math.min(most, n)))
/** Where the panel stands over the page. `moved` is how far a hand has carried it. */
export function panelAt(
  page: Size,
  {
    side,
    width,
    height,
    moved
  }: { side: Side; width: number; height: number; moved?: { x: number; y: number } }
): Rect {
  const { sheet, top } = shapeOf(page)
  if (sheet) {
    const size = { width: page.width - 16, height }
    return { ...size, x: 8, y: side === 'left' ? 8 : Math.max(0, page.height - height - barRoom) }
  }
  const size = { width: Math.min(heldWidth(width), page.width - 2 * gap), height }
  const x = side === 'left' ? gap : page.width - size.width - gap
  return {
    ...size,
    x: held(x + (moved?.x ?? 0), page.width - size.width),
    y: held(top + (moved?.y ?? 0), Math.max(0, page.height - Math.min(height, 48)))
  }
}
/** Under the middle of the page. */
export const barAt = (page: Size, size: Size): Rect => ({
  ...size,
  x: Math.max(0, Math.round((page.width - size.width) / 2)),
  y: Math.max(0, page.height - size.height - (page.width <= 510 ? 8 : 16))
})
/** Beside the panel, on the side that has room, and at the height of what it was opened from. */
export function popAt(page: Size, panel: Rect, size: Size, from: number): Rect {
  const left = panel.x - size.width - 8
  const right = panel.x + panel.width + 8
  const x =
    left >= 0 ? left : right + size.width <= page.width ? right : panel.x + (panel.width - size.width) / 2
  return {
    ...size,
    x: held(x, page.width - size.width),
    y: held(panel.y + from, Math.max(0, page.height - size.height - 8))
  }
}
/** With the room for its shadow, as far as the page has it. */
export function shaded({ x, y, width, height }: Rect, page: Size): Rect {
  const left = Math.max(0, x - edge)
  const top = Math.max(0, y - edge)
  return {
    x: left,
    y: top,
    width: Math.min(page.width, x + width + edge) - left,
    height: Math.min(page.height, y + height + edge) - top
  }
}
