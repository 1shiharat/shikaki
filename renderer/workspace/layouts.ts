import { useSyncExternalStore } from 'react'
import { shellPanes, taskOf } from '../../core/work/commands'
import { preferencesStore as storage } from '../shell/preferences'
import * as model from './model'
import type { Area, Tab } from './model'
import { mapped } from '../files/panes'

/** Which tabs are open where, kept under a name for one folder. */
export type Layout = { id: string; name: string; project: number; at: number; area: Area }
const most = 20
/** What another conversation of the folder can show as well. The rest belongs to the one it was made in. */
const shared = (t: Tab) =>
  !t.secret &&
  !t.agent &&
  !t.agentPage &&
  // What prepares, starts or tests is begun by its own command.
  !(t.kind === 'terminal' && taskOf(t.pane!)) &&
  t.kind !== 'turn' &&
  !(t.kind === 'file' && t.file!.startsWith(model.docPrefix)) &&
  !(t.kind === 'browser' && !t.url)
export function layoutOf(area: Area): Area {
  const groups = area.groups.map((g) => ({
    ...g,
    tabs: g.tabs.filter(shared).map((t) => ({ ...t, from: undefined }))
  }))
  return model.normalize({ ...area, open: true, groups, closed: [] })
}
/**
 * Shows the tabs of a layout. Nothing is lost by it: what `keep` names stays open, and everything else can be
 * brought back like any tab that was closed.
 */
export function arrange(
  area: Area,
  layout: Area,
  { sid, keep, live, talks }: { sid: number; keep: Set<string>; live: number[]; talks: Set<number> }
): Area {
  const now = model.tabsOf(area)
  const used = new Set<string>()
  const free = now.filter(
    (t) => t.kind === 'terminal' && t.sid === sid && !t.agent && t.team === undefined && !taskOf(t.pane!)
  )
  const panes = new Set([
    ...live,
    ...now.flatMap((t) => (t.kind === 'terminal' && t.sid === sid ? model.panesOf(t) : []))
  ])
  const another = () => {
    const pane = Array.from({ length: shellPanes }, (_, i) => i).find((i) => !panes.has(i))
    if (pane !== undefined) panes.add(pane)
    return pane
  }
  const fitting = (t: Tab): Tab | undefined => {
    const own = { title: t.title, pinned: t.pinned, cluster: t.cluster }
    if (t.kind === 'terminal') {
      // The shells that are open already are used first. A new one begins for each that is missing.
      const many = model.panesOf(t).length
      const same = free.findIndex((x) => model.panesOf(x).length === many)
      const [known] = free.splice(Math.max(0, same), 1)
      const here = known ? model.panesOf(known) : []
      // More shells than it had are never taken apart.
      if (known && here.length >= many) return { ...known, ...own }
      const list = model.panesOf(t).map((_, i) => here[i] ?? another())
      const whole = list.filter((x) => x !== undefined)
      if (!whole.length) return
      const base = known ?? model.terminalTab(sid, whole[0])
      return {
        ...base,
        ...own,
        split: t.split && whole.length === many ? mapped(t.split, whole) : base.split
      }
    }
    if (t.kind === 'browser') {
      const known = now.find((x) => x.kind === 'browser' && !x.secret && x.url === t.url && !used.has(x.id))
      if (known) return { ...known, ...own }
      const page = 1 + Math.floor(Math.random() * 1e9)
      return { ...t, id: model.webTab(page).id, page }
    }
    if (t.kind === 'chat' && (t.sid === sid || !talks.has(t.sid!))) return
    return { ...t }
  }
  const groups = layout.groups.map((g) => {
    let active = ''
    const tabs = g.tabs.flatMap((t) => {
      const next = fitting(t)
      if (!next || used.has(next.id)) return []
      used.add(next.id)
      if (t.id === g.active) active = next.id
      return next
    })
    return { tabs, active }
  })
  const rest = now.filter((t) => !used.has(t.id))
  const staying = rest.filter((t) => keep.has(t.id)).map((t) => ({ ...t, cluster: undefined }))
  const gone = rest.filter((t) => !keep.has(t.id) && t.kind !== 'terminal' && !t.secret)
  return model.normalize({
    ...layout,
    open: true,
    groups: groups.map((g, i) =>
      i ? g : { ...g, tabs: [...g.tabs.slice(0, Math.max(0, model.limit - staying.length)), ...staying] }
    ),
    closed: [...area.closed, ...gone].slice(-20)
  })
}
let all: Layout[] | undefined
const listeners = new Set<() => void>()
function read() {
  if (all) return all
  all = []
  try {
    const saved: unknown = JSON.parse(storage.getItem('layouts') ?? '[]')
    if (Array.isArray(saved))
      all = saved.flatMap((x: Partial<Layout> | null) => {
        const area = model.readArea(x?.area)
        return area && typeof x?.id === 'string' && typeof x.name === 'string' && Number.isInteger(x.project)
          ? [{ id: x.id, name: x.name.slice(0, 80), project: x.project!, at: Number(x.at) || 0, area }]
          : []
      })
  } catch {
    storage.removeItem('layouts')
  }
  return all
}
function write(next: Layout[]) {
  all = next
  if (next.length) storage.setItem('layouts', JSON.stringify(next))
  else storage.removeItem('layouts')
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function useLayouts(project: number) {
  return useSyncExternalStore(subscribe, read).filter((x) => x.project === project)
}
/** Keeps what is open now. The same name in the same folder is kept anew. */
export function keepLayout(project: number, name: string, area: Area) {
  const list = read()
  const known = list.find((x) => x.project === project && x.name === name)
  if (!known && list.filter((x) => x.project === project).length >= most) return false
  const layout = { id: known?.id ?? crypto.randomUUID(), name, project, at: Date.now(), area: layoutOf(area) }
  write(known ? list.map((x) => (x === known ? layout : x)) : [...list, layout])
  return true
}
export const renameLayout = (id: string, name: string) =>
  write(read().map((x) => (x.id === id ? { ...x, name } : x)))
export const dropLayout = (id: string) => write(read().filter((x) => x.id !== id))
export const restoreLayout = (layout: Layout) =>
  write([...read().filter((x) => x.id !== layout.id), layout].sort((a, b) => a.at - b.at))
