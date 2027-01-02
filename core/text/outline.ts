import { namesIn } from './attached'

/** Every so many of a long list, but always the first, the last and the one being read. */
export function thinned<T extends { id: number }>(list: T[], now: number, room: number) {
  if (list.length <= room) return list
  const step = (list.length - 1) / (room - 1)
  const chosen = new Set(Array.from({ length: room }, (_, i) => Math.round(i * step)))
  const at = list.findIndex((x) => x.id === now)
  if (at >= 0) chosen.add(at)
  return list.filter((_, i) => chosen.has(i))
}
/** The words of a line of text without the signs that shape it. */
export const plainLine = (text: string) =>
  namesIn(text)
    .body.replace(/[#*`>|]+|(?<=^|\n)\s*-\s/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
