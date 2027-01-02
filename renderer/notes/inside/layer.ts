import { strokeWidth, pathOf } from '../../../core/notes/draw'
import type { Box, Stroke } from '../../../core/notes/shape'
import { findAll, make, makeDrawn, root as rootOf } from './dom'

const look = `
:host { all: initial !important; position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important;
  overflow: hidden !important; pointer-events: none !important; z-index: 2147483647 !important; background: none !important; border: 0 !important; }
* { box-sizing: border-box; }
div, i, b, span { position: absolute; display: block; }
[hidden] { display: none; }
.sheet { inset: 0; }
.over { border: calc(1.5px * var(--k)) solid var(--ink); border-radius: 3px; background: color-mix(in srgb, var(--ink) 8%, transparent); }
.margin, .padding { border-style: solid; }
.margin { border-color: rgb(255 159 10 / .26); }
.padding { inset: 0; border-color: rgb(48 209 88 / .24); }
.label { left: calc(-1.5px * var(--k)); bottom: 100%; display: flex; gap: 6px; max-width: min(420px, 90vw); padding: 3px 7px; border-radius: 6px;
  color: var(--on); background: var(--ink); font: 500 11px/1.25 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; white-space: nowrap;
  box-shadow: 0 4px 14px rgb(0 0 0 / .22); transform: translateY(-4px) scale(var(--k)); transform-origin: left bottom; }
.label[data-below] { top: 100%; bottom: auto; transform: translateY(4px) scale(var(--k)); transform-origin: left top; }
.label span { position: static; overflow: hidden; text-overflow: ellipsis; }
.label span + span { flex: none; opacity: .78; }
.box { border: calc(1.5px * var(--k)) solid var(--ink); border-radius: 3px; background: color-mix(in srgb, var(--ink) 8%, transparent); }
.box[data-part] { border-style: dashed; border-radius: 2px; }
.box[data-kept] { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.box[data-more] { border-style: dashed; border-radius: 2px; background: none; }
.box b { left: calc(-1.5px * var(--k)); top: calc(-1.5px * var(--k)); min-width: 16px; height: 16px; padding: 0 4px; border-radius: 3px 0 3px 0;
  color: var(--on); background: var(--ink); font: 700 10px/16px system-ui, sans-serif; text-align: center; transform: scale(var(--k)); transform-origin: left top; }
.mark { min-width: 22px; height: 22px; padding: 0 5px; border: 2px solid #fff; border-radius: 11px 11px 11px 3px; color: var(--on); background: var(--ink);
  font: 700 11px/18px system-ui, sans-serif; font-variant-numeric: tabular-nums; text-align: center; box-shadow: 0 4px 14px rgb(0 0 0 / .28);
  transform: translate(-4px, calc(-100% + 2px)) scale(calc(var(--k) * var(--big, 1))); transform-origin: left bottom; transition: transform .12s ease; }
.mark[data-over] { --big: 1.12; }
.mark[data-flash] { animation: flash .9s ease; }
@keyframes flash { 40% { box-shadow: 0 0 0 8px color-mix(in srgb, var(--ink) 35%, transparent); } }
svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
[data-calm] * { transition: none !important; animation: none !important; }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }`

export const put = (el: HTMLElement, { x, y, width, height }: Box) => {
  el.style.left = x + 'px'
  el.style.top = y + 'px'
  el.style.width = width + 'px'
  el.style.height = height + 'px'
}
export const made = (tag: 'div' | 'b' | 'span' | 'i', name = '', text = '') => {
  const el = make(tag)
  if (name) el.className = name
  if (text) el.textContent = text
  return el
}
export function lines(strokes: { stroke: Stroke; dx: number; dy: number }[]) {
  const sheet = makeDrawn('svg')
  for (const { stroke, dx, dy } of strokes) {
    const path = makeDrawn('path')
    path.setAttribute('d', pathOf(stroke, dx, dy))
    path.setAttribute('stroke', stroke.color)
    path.setAttribute('stroke-width', String(strokeWidth))
    sheet.append(path)
  }
  return sheet
}
/** Frames, lines and numbers on top of the page. Its scripts find nothing but an empty element there. */
export function layer() {
  const host = make('div')
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(look)
  root.adoptedStyleSheets = [sheet]
  const [over, kept, draft] = [made('div', 'over'), made('div', 'sheet'), made('div', 'sheet')]
  over.hidden = true
  root.append(kept, draft, over)
  let opened = 0
  const dialogs = () => findAll('dialog[open],[popover]').length
  function raise() {
    if (!host.isConnected) Element.prototype.append.call(rootOf(), host)
    host.popover = 'manual'
    if (host.matches(':popover-open')) host.hidePopover()
    host.showPopover()
    opened = dialogs()
  }
  raise()
  return {
    host,
    over,
    kept,
    draft,
    /** What the page opens later would lie above. */
    keepUp() {
      if (!host.isConnected || dialogs() !== opened) raise()
    },
    scale: (k: number) => host.style.setProperty('--k', String(k)),
    paint(ink: string, on: string, calm: boolean) {
      kept.toggleAttribute('data-calm', calm)
      host.style.setProperty('--ink', ink)
      host.style.setProperty('--on', on)
    },
    remove: () => host.remove()
  }
}
