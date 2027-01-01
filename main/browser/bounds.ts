export type Rect = { x: number; y: number; width: number; height: number }
export type Size = { width: number; height: number }

export const MIN_VIEW_SIZE = 24
/** Each keeps a whole page running. The others are let go and come back with their history. */
export const MAX_VIEWS = 8

export function clampBounds(rect: Rect, content: Size, zoom = 1): Rect | null {
  if (
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    !Number.isFinite(content.width) ||
    !Number.isFinite(content.height) ||
    !Number.isFinite(zoom) ||
    zoom <= 0 ||
    rect.width <= 0 ||
    rect.height <= 0
  )
    return null
  const maxWidth = Math.floor(content.width)
  const maxHeight = Math.floor(content.height)
  if (maxWidth < MIN_VIEW_SIZE || maxHeight < MIN_VIEW_SIZE) return null
  // Round edges rather than x and width independently so adjacent panes do not gap or overlap.
  const x1 = Math.max(0, Math.min(maxWidth, Math.round(rect.x * zoom))) || 0
  const y1 = Math.max(0, Math.min(maxHeight, Math.round(rect.y * zoom))) || 0
  const x2 = Math.max(0, Math.min(maxWidth, Math.round((rect.x + rect.width) * zoom))) || 0
  const y2 = Math.max(0, Math.min(maxHeight, Math.round((rect.y + rect.height) * zoom))) || 0
  const width = x2 - x1
  const height = y2 - y1
  if (width < MIN_VIEW_SIZE || height < MIN_VIEW_SIZE) return null
  return { x: x1, y: y1, width, height }
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const record = err as { errno?: unknown; code?: unknown; message?: unknown }
  if (record.errno === -3 || record.code === 'ERR_ABORTED') return true
  return typeof record.message === 'string' && record.message.includes('ERR_ABORTED')
}

/** Which page may be let go: the one nobody looked at for the longest time, and what still does something goes last. */
export function pickEviction<T extends { visible: boolean; busy: boolean; lastPlaced: number }>(
  entries: readonly T[]
): T | undefined {
  return entries
    .filter((x) => !x.visible)
    .sort((a, b) => Number(a.busy) - Number(b.busy) || a.lastPlaced - b.lastPlaced)[0]
}
