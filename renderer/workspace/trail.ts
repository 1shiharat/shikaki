import { tabsOf, type Area } from './model'

const longest = 50
/** The tabs that were in front, the oldest first, per conversation. It lasts as long as the window. */
const trails = new Map<number, { items: string[]; at: number }>()

export function visit(sid: number, id: string) {
  const trail = trails.get(sid) ?? { items: [], at: -1 }
  if (trail.items[trail.at] === id) return
  const items = [...trail.items.slice(0, trail.at + 1), id].slice(-longest)
  trails.set(sid, { items, at: items.length - 1 })
}
/** The tab before or after this one in the order of use. Those that are closed by now are passed. */
export function along(sid: number, area: Area, by: number) {
  const trail = trails.get(sid)
  if (!trail) return
  const open = new Set(tabsOf(area).map((t) => t.id))
  const now = trail.items[trail.at]
  for (let at = trail.at + by; at >= 0 && at < trail.items.length; at += by) {
    const id = trail.items[at]
    if (id === now || !open.has(id)) continue
    trail.at = at
    return id
  }
}
/** The tab that was used right before this one. Asked twice, it leads back. */
export function before(sid: number, area: Area) {
  const trail = trails.get(sid)
  if (!trail) return
  const open = new Set(tabsOf(area).map((t) => t.id))
  const now = trail.items[trail.at]
  return trail.items.slice(0, trail.at).findLast((id) => id !== now && open.has(id))
}
export const forgetTrail = (sid: number) => trails.delete(sid)
