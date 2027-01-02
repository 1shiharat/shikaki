import type { Guide } from '../../core/canvas/snap'
import { round } from '../../core/looks/values'

type Rect = { x: number; y: number; width: number; height: number }
type Edges = { top: number; right: number; bottom: number; left: number }
export type Frame = { rect: DOMRect; fixed: boolean }
/** What lies over the page at one moment. */
export type Scene = {
  picks: Frame[]
  over?: DOMRect
  /** Around everything that is picked, when that is more than one. */
  all?: Rect
  guides: Guide[]
  /** How far it is from there to what the pointer is on, and the room it keeps itself. */
  apart?: { to?: DOMRect; margin: Edges; padding: Edges }
  /** Which sides can be pulled. */
  pulls: readonly string[]
  /** The corners and how round they are, where there is room to pull at that. */
  round?: number[]
  label?: string
}
export const corners = ['nw', 'ne', 'se', 'sw'] as const
export const pullNames = ['n', 'e', 's', 'w', ...corners] as const

/** Draws over the page, out of reach of its styles and its scripts. */
export function frames() {
  const host = document.createElement('div')
  const shade = host.attachShadow({ mode: 'closed' })
  let big = 1
  shade.innerHTML = `<style>
    :host{all:initial!important;position:fixed!important;inset:0!important;display:block!important;width:auto!important;height:auto!important;margin:0!important;padding:0!important;border:0!important;background:none!important;overflow:hidden!important;pointer-events:none!important;z-index:2147483647!important}
    div,span,i{position:absolute;box-sizing:border-box;font:500 11px/18px ui-sans-serif,system-ui,sans-serif;font-variant-numeric:tabular-nums}
    .over{outline:calc(1px*var(--big)) solid var(--accent);background:color-mix(in srgb,var(--accent) 6%,transparent)}
    .pick{outline:calc(1.5px*var(--big)) solid var(--accent)}
    .pick[data-fixed=false]{outline-color:#c07a1c;outline-style:dashed}
    .all{outline:calc(1px*var(--big)) dashed var(--accent)}
    .size{background:var(--accent);color:var(--on);border-radius:4px;padding:0 6px;white-space:nowrap;transform:translate(-50%,6px);zoom:var(--big)}
    .pull{pointer-events:auto;touch-action:none}
    .pull[data-pull=n],.pull[data-pull=s]{cursor:ns-resize}
    .pull[data-pull=e],.pull[data-pull=w]{cursor:ew-resize}
    .pull[data-pull=nw],.pull[data-pull=se]{cursor:nwse-resize}
    .pull[data-pull=ne],.pull[data-pull=sw]{cursor:nesw-resize}
    .corner{width:8px;height:8px;margin:-4px;background:#fff;outline:1.25px solid var(--accent);zoom:var(--big)}
    .corner:after{content:"";position:absolute;inset:-5px}
    .bend{width:9px;height:9px;margin:-4.5px;border-radius:50%;background:#fff;outline:1.25px solid var(--accent);zoom:var(--big);pointer-events:auto;touch-action:none;cursor:default}
    .bend:hover{background:var(--accent)}
    .bend:after{content:"";position:absolute;inset:-3px}
    .line{background:#f24822}
    .line[data-far=true]{background:none;border:0 dashed #f24822}
    .gap{background:#f24822;color:#fff;border-radius:4px;padding:0 5px;white-space:nowrap;transform:translate(-50%,-50%);zoom:var(--big)}
    .margin{background:rgba(255,154,61,.26)}
    .padding{background:rgba(64,181,112,.26)}
    [hidden]{display:none}
  </style><div class="bands"></div><div class="over" hidden></div><div class="boxes"></div>${pullNames
    .map((x) => `<i class="pull${x.length > 1 ? ' corner' : ''}" data-pull="${x}" hidden></i>`)
    .join(
      ''
    )}${corners.map((x) => `<i class="bend" data-bend="${x}" hidden></i>`).join('')}<div class="lines"></div>
  <span class="size" hidden></span>`
  const one = (name: string) => shade.querySelector<HTMLElement>(name)!
  const list = (name: string) => [...shade.querySelectorAll<HTMLElement>(name)]
  const over = one('.over')
  const size = one('.size')
  const pulls = list('.pull')
  const bends = list('.bend')
  const set = (
    el: HTMLElement,
    at: { x: number; y: number; width?: number; height?: number },
    /** It grows with the scale, which its place must not do. */
    by = 1
  ) => {
    el.style.left = at.x / by + 'px'
    el.style.top = at.y / by + 'px'
    if (at.width !== undefined) el.style.width = Math.max(0, at.width) + 'px'
    if (at.height !== undefined) el.style.height = Math.max(0, at.height) + 'px'
  }
  const made = (name: string, at: Rect) => {
    const el = document.createElement('div')
    el.className = name
    set(el, at)
    return el
  }
  const line = ({ axis, at, from, to }: Guide, far = false) => {
    const el = made(
      'line',
      axis === 'x'
        ? { x: at, y: from, width: big, height: to - from }
        : { x: from, y: at, width: to - from, height: big }
    )
    el.dataset.far = String(far)
    if (far) el.style[axis === 'x' ? 'borderLeftWidth' : 'borderTopWidth'] = big + 'px'
    return el
  }
  /** How far two things are from each other, on every side that says something. */
  function apart(a: DOMRect, b: DOMRect) {
    const found: HTMLElement[] = []
    const tell = (across: boolean, from: number, to: number, at: number) => {
      if (to - from < 1) return
      found.push(line({ axis: across ? 'y' : 'x', at, from, to }))
      // Where the two are not beside each other, the line goes on to where they would be.
      const other = across ? [b.y, b.bottom] : [b.x, b.right]
      if (at < other[0] || at > other[1]) {
        const [start, end] = at < other[0] ? [at, other[0]] : [other[1], at]
        const end2 = across ? (from === a.right ? to : from) : from === a.bottom ? to : from
        found.push(line({ axis: across ? 'x' : 'y', at: end2, from: start, to: end }, true))
      }
      const label = document.createElement('span')
      label.className = 'gap'
      label.textContent = String(round(to - from))
      set(label, across ? { x: (from + to) / 2, y: at } : { x: at, y: (from + to) / 2 }, big)
      found.push(label)
    }
    const midX = a.x + a.width / 2
    const midY = a.y + a.height / 2
    const holds = (o: DOMRect, i: DOMRect) =>
      o.x <= i.x + 0.5 && o.y <= i.y + 0.5 && o.right >= i.right - 0.5 && o.bottom >= i.bottom - 0.5
    if (holds(b, a) || holds(a, b)) {
      const [o, i] = holds(b, a) ? [b, a] : [a, b]
      tell(true, o.x, i.x, i.y + i.height / 2)
      tell(true, i.right, o.right, i.y + i.height / 2)
      tell(false, o.y, i.y, i.x + i.width / 2)
      tell(false, i.bottom, o.bottom, i.x + i.width / 2)
    } else {
      const x = Math.max(a.x, Math.min(a.right, b.x + b.width / 2, midX))
      tell(true, a.right, b.x, midY)
      tell(true, b.right, a.x, midY)
      tell(false, a.bottom, b.y, x)
      tell(false, b.bottom, a.y, x)
    }
    return found
  }
  function bands({ x, y, width, height }: DOMRect, { top, right, bottom, left }: Edges, name: string) {
    return [
      { x, y, width, height: top },
      { x, y: y + height - bottom, width, height: bottom },
      { x, y: y + top, width: left, height: height - top - bottom },
      { x: x + width - right, y: y + top, width: right, height: height - top - bottom }
    ]
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => made(name, r))
  }
  let drawn = ''
  return {
    host,
    pulls,
    bends,
    mount() {
      host.style.setProperty('--big', String(big))
      host.popover = 'manual'
      document.documentElement.append(host)
      // Above dialogs of the page as well, as far as they are open already.
      host.showPopover()
    },
    color(accent: string) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16))
      host.style.setProperty('--accent', accent)
      host.style.setProperty('--on', r * 0.299 + g * 0.587 + b * 0.114 > 160 ? '#111' : '#fff')
    },
    scale(by: number) {
      big = by
      host.style.setProperty('--big', String(by))
      drawn = ''
    },
    draw(scene: Scene) {
      const now = JSON.stringify(scene)
      if (now === drawn) return
      drawn = now
      const { picks, all } = scene
      over.hidden = !scene.over
      if (scene.over) set(over, scene.over)
      one('.boxes').replaceChildren(
        ...picks.map(({ rect, fixed }) => {
          const box = made('pick', rect)
          box.dataset.fixed = String(fixed)
          return box
        }),
        ...(all ? [made('all', all)] : [])
      )
      const first = all ?? picks[0]?.rect
      size.hidden = !first
      if (first) {
        size.textContent = scene.label ?? `${round(first.width)} × ${round(first.height)}`
        const bottom = first.y + first.height
        const fits = bottom + 28 * big < innerHeight
        const side = 34 * big
        set(
          size,
          {
            x: Math.max(side, Math.min(innerWidth - side, first.x + first.width / 2)),
            y: fits ? bottom : Math.max(0, Math.min(innerHeight, bottom) - 32 * big)
          },
          big
        )
      }
      const thick = 7 * big
      for (const pull of pulls) {
        const side = pull.dataset.pull!
        pull.hidden = !scene.pulls.includes(side) || !first
        if (!first) continue
        const x = side.includes('w') ? first.x : first.x + first.width
        const y = side.includes('n') ? first.y : first.y + first.height
        if (side.length > 1) set(pull, { x, y }, big)
        else if (side === 'n' || side === 's')
          set(pull, { x: first.x, y: y - thick / 2, width: first.width, height: thick })
        else set(pull, { x: x - thick / 2, y: first.y, width: thick, height: first.height })
      }
      bends.forEach((bend, i) => {
        bend.hidden = !scene.round || !first
        if (!scene.round || !first) return
        const most = Math.min(first.width, first.height) / 2
        const inset = Math.min(most, Math.max(14 * big, scene.round[i] * 0.3 + 10 * big))
        set(
          bend,
          {
            x: i === 0 || i === 3 ? first.x + inset : first.x + first.width - inset,
            y: i < 2 ? first.y + inset : first.y + first.height - inset
          },
          big
        )
      })
      const { apart: far } = scene
      const a = picks[0]?.rect
      one('.bands').replaceChildren(
        ...(far && a
          ? [
              ...bands(
                new DOMRect(
                  a.x - far.margin.left,
                  a.y - far.margin.top,
                  a.width + far.margin.left + far.margin.right,
                  a.height + far.margin.top + far.margin.bottom
                ),
                far.margin,
                'margin'
              ),
              ...bands(a, far.padding, 'padding')
            ]
          : [])
      )
      one('.lines').replaceChildren(
        ...scene.guides.map((x) => line(x)),
        ...(far?.to && a ? apart(a, far.to) : [])
      )
    }
  }
}
