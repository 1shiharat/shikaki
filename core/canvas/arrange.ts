import type { Box } from './snap'

type Spot = { x: number; y: number }
type Placed = Box & { id: string }
type Link = { fromNode: string; toNode: string }
const gap = { step: 100, item: 36, part: 72 }
/** Which column each thing stands in. A way back to where one came from does not count. */
function columns(ids: string[], next: Map<string, string[]>) {
  const back = new Set<string>()
  const state = new Map<string, 1 | 2>()
  const order: string[] = []
  for (const start of ids) {
    if (state.has(start)) continue
    // Without recursion, because a chain can be as long as the file.
    const stack = [{ id: start, i: 0 }]
    state.set(start, 1)
    while (stack.length) {
      const top = stack[stack.length - 1]
      const to = next.get(top.id)?.[top.i++]
      if (to === undefined) {
        state.set(top.id, 2)
        order.push(top.id)
        stack.pop()
      } else if (state.get(to) === 1) back.add(top.id + '\n' + to)
      else if (!state.has(to)) {
        state.set(to, 1)
        stack.push({ id: to, i: 0 })
      }
    }
  }
  const at = new Map(ids.map((id) => [id, 0]))
  for (const id of order.reverse())
    for (const to of next.get(id) ?? [])
      if (!back.has(id + '\n' + to)) at.set(to, Math.max(at.get(to)!, at.get(id)! + 1))
  return at
}
/**
 * Puts things in order: what is connected runs from left to right along its lines, and what stands alone
 * makes rows below. The same input always ends up in the same places.
 */
export function arrange(items: Placed[], links: Link[], start: Spot): Map<string, Spot> {
  const out = new Map<string, Spot>()
  const byId = new Map(items.map((x) => [x.id, x]))
  const next = new Map<string, string[]>()
  const near = new Map<string, string[]>()
  const add = (map: Map<string, string[]>, a: string, b: string) => map.set(a, [...(map.get(a) ?? []), b])
  for (const { fromNode: a, toNode: b } of links) {
    if (a === b || !byId.has(a) || !byId.has(b)) continue
    add(next, a, b)
    add(near, a, b)
    add(near, b, a)
  }
  let top = start.y
  const seen = new Set<string>()
  for (const first of items) {
    if (seen.has(first.id) || !near.has(first.id)) continue
    const part = [first.id]
    seen.add(first.id)
    for (const id of part)
      for (const other of near.get(id)!)
        if (!seen.has(other)) {
          seen.add(other)
          part.push(other)
        }
    // In the order of the file, so that whoever wrote it finds it again.
    const inOrder = items.filter((x) => part.includes(x.id)).map((x) => x.id)
    const at = columns(inOrder, next)
    const rows: string[][] = []
    for (const id of inOrder) (rows[at.get(id)!] ??= []).push(id)
    // Each column follows the middle of what it is connected with, which keeps lines from crossing.
    for (let turn = 0; turn < 4; turn++) {
      const places = new Map(rows.flatMap((row) => row.map((id, i) => [id, (i + 0.5) / row.length] as const)))
      for (const row of turn % 2 ? [...rows].reverse() : rows) {
        const middle = (id: string) => {
          const all = near.get(id)!.filter((x) => at.get(x) !== at.get(id))
          return all.length ? all.reduce((n, x) => n + places.get(x)!, 0) / all.length : places.get(id)!
        }
        const wanted = new Map(row.map((id) => [id, middle(id)]))
        row.sort((a, b) => wanted.get(a)! - wanted.get(b)!)
        row.forEach((id, i) => places.set(id, (i + 0.5) / row.length))
      }
    }
    const heights = rows.map(
      (row) => row.reduce((n, id) => n + byId.get(id)!.height, 0) + (row.length - 1) * gap.item
    )
    const tallest = Math.max(...heights)
    let left = start.x
    rows.forEach((row, i) => {
      let y = top + (tallest - heights[i]) / 2
      for (const id of row) {
        out.set(id, { x: Math.round(left), y: Math.round(y) })
        y += byId.get(id)!.height + gap.item
      }
      left += Math.max(...row.map((id) => byId.get(id)!.width)) + gap.step
    })
    top += tallest + gap.part
  }
  const alone = items.filter((x) => !near.has(x.id))
  const across = Math.ceil(Math.sqrt(alone.length))
  for (let i = 0; i < alone.length; i += across) {
    const row = alone.slice(i, i + across)
    let left = start.x
    for (const x of row) {
      out.set(x.id, { x: Math.round(left), y: Math.round(top) })
      left += x.width + gap.item
    }
    top += Math.max(...row.map((x) => x.height)) + gap.item
  }
  return out
}
