import type { Box, Size } from './shape'
import { overlap } from './draw'

const gap = 10
const edge = 12
const between = (n: number, from: number, to: number) => Math.max(from, Math.min(to, n))

/** Next to what it is about: below, above, right, left. Where none of them fits it goes into the corner. */
export function beside(card: Size, about: Box | undefined, room: Size): { x: number; y: number } {
  const right = Math.max(edge, room.width - card.width - edge)
  const bottom = Math.max(edge, room.height - card.height - edge)
  if (!about) return { x: right, y: bottom }
  const spots = [
    { x: about.x, y: about.y + about.height + gap },
    { x: about.x, y: about.y - card.height - gap },
    { x: about.x + about.width + gap, y: about.y },
    { x: about.x - card.width - gap, y: about.y }
  ].map(({ x, y }) => ({ x: between(x, edge, right), y: between(y, edge, bottom) }))
  return spots.find((spot) => !overlap({ ...spot, ...card }, about)) ?? { x: right, y: bottom }
}
/** Keeps something that was moved by hand inside the window. */
export const within = (spot: { x: number; y: number }, card: Size, room: Size, least = 8) => ({
  x: between(spot.x, least, Math.max(least, room.width - card.width - least)),
  y: between(spot.y, least, Math.max(least, room.height - card.height - least))
})
