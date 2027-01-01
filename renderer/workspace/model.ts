import { openable } from '../../core/browser/address'
import { shellPanes } from '../../core/work/commands'
import { pageLimit } from '../../shared/browser'
import { asFrame, maxFrames, type Frame } from '../../shared/frames'
import { leaves, readSplit, single, without, type Split } from '../files/panes'

/** Pure state of the tabs next to one conversation. Rendering and storage live elsewhere. */
export const kinds = [
  'file',
  'changes',
  'terminal',
  'browser',
  'pull',
  'chat',
  'search',
  'work',
  'turn'
] as const
export type Kind = (typeof kinds)[number]
export type Tab = {
  id: string
  kind: Kind
  title?: string
  pinned?: boolean
  file?: string
  /** Owner of a terminal, or the conversation shown beside the current one. */
  sid?: number
  pane?: number
  /** Several terminals in this tab. `pane` is one of them, and the agent and the team belong to that one. */
  split?: Split
  agent?: string
  /** The first words to a team of agents. */
  team?: string
  /** The request whose changes are shown. */
  message?: number
  /** Which page of the browser it is, its address and what the page calls itself. */
  page?: number
  url?: string
  name?: string
  /** The agent opened this page and keeps its own sign-ins in it. */
  agentPage?: boolean
  /** Nothing of it is kept. The tab itself goes with the window. */
  secret?: boolean
  /** The page is loaded again when files of the project change. */
  follow?: boolean
  /** The tab it was opened from, which is shown again once this one is closed. */
  from?: string
  /** What it belongs together with. */
  cluster?: string
  /** The sizes a page is shown in side by side. */
  stage?: { apart: boolean; linked: boolean; frames: Frame[] }
}
export const hues = ['green', 'blue', 'violet', 'pink', 'red', 'orange', 'yellow', 'gray'] as const
export type Hue = (typeof hues)[number]
/** Tabs that belong together. They stand next to each other, and can be put away without being closed. */
export type Cluster = { id: string; name: string; hue: Hue; folded?: boolean }
export type Group = { tabs: Tab[]; active: string }
export type Area = {
  open: boolean
  tree: boolean
  ratio: number
  /** Two panes stand beside each other, or one above the other. */
  way?: 'column'
  focus: number
  groups: Group[]
  closed: Tab[]
  clusters: Cluster[]
}
export const limit = 40
/** A document that an answer made has no file. Its tab is named by this and the number of it. */
export const docPrefix = '\0doc:'
export const empty = (): Area => ({
  open: false,
  tree: false,
  ratio: 0.5,
  focus: 0,
  groups: [{ tabs: [], active: '' }],
  closed: [],
  clusters: []
})
export const fileTab = (file: string, title?: string): Tab => ({
  id: 'file:' + file,
  kind: 'file',
  file,
  title
})
export const toolTab = (kind: 'changes' | 'browser' | 'pull' | 'search' | 'work'): Tab => ({ id: kind, kind })
/** A conversation can have several pages. The first one keeps the name it had when it was the only one. */
export const webTab = (page: number, url?: string): Tab =>
  page ? { id: 'browser:' + page, kind: 'browser', page, url } : { ...toolTab('browser'), url }
export const webTabs = (area: Area) => tabsOf(area).filter((t) => t.kind === 'browser')
/** What is written down. A secret tab is not, and neither is anything that would tell of it. */
export function lasting(area: Area): Area {
  if (!webTabs(area).some((t) => t.secret)) return area
  const groups = area.groups.map((g) => ({
    ...g,
    tabs: g.tabs
      .filter((t) => !t.secret)
      .map((t) => (webTabs(area).some((x) => x.secret && x.id === t.from) ? { ...t, from: undefined } : t))
  }))
  return normalize({ ...area, groups })
}
export const freshPage = (area: Area) =>
  webTabs(area).some((t) => !t.page) ? 1 + Math.floor(Math.random() * 1e9) : 0
/** Opens another page. An empty one that is already there is used instead. */
export function openWeb(area: Area, target?: number, secret = false): Area {
  const blank = webTabs(area).find((t) => !t.url && !!t.secret === secret)
  if (blank) return select(area, blank.id)
  return open(area, secret ? secretTab() : webTab(freshPage(area)), target)
}
/** Its number is never one that an ordinary page had before. */
export const secretTab = (url?: string, page = 1 + Math.floor(Math.random() * 1e9)): Tab => ({
  ...webTab(page, url),
  secret: true
})
/** Puts a page next to the one it came from, in front of it or behind. */
export function openBeside(area: Area, tab: Tab, from: string, front: boolean): Area {
  if (find(area, tab.id) >= 0) return front ? select(area, tab.id) : area
  const index = Math.max(0, find(area, from))
  const active = area.groups[index].active
  const near = find(area, from) >= 0 ? from : active
  const placed = area.groups.map((g, i) => (i === index ? { ...g, active: near } : g))
  const next = open({ ...area, groups: placed }, { ...tab, from }, index)
  if (front) return next
  const groups = next.groups.map((g, i) => (i === index ? { ...g, active } : g))
  return normalize({ ...next, groups, focus: area.focus, open: area.open })
}
/** A page the agent opened comes to the front, unless the person looks at something else beside the talk. */
export function openByAgent(area: Area, tab: Tab): Area {
  const seen = area.open ? current(area) : undefined
  const mine = { ...tab, agentPage: true }
  if (!seen) return open(area, mine)
  return openBeside(area, mine, seen.id, seen.kind === 'browser')
}
export const turnTab = (message: number, file?: string): Tab => ({
  id: 'turn:' + message,
  kind: 'turn',
  message,
  file
})
export const chatTab = (sid: number): Tab => ({ id: 'chat:' + sid, kind: 'chat', sid })
export const terminalTab = (sid: number, pane: number, agent?: string, team?: string): Tab => ({
  id: `terminal:${sid}:${pane}`,
  kind: 'terminal',
  sid,
  pane,
  agent,
  team
})
/** The terminals a tab shows. */
export const panesOf = (t: Tab) => (t.split ? leaves(t.split.shape) : t.pane != null ? [t.pane] : [])
export const holder = (area: Area, sid: number, pane: number) =>
  tabsOf(area).find((t) => t.kind === 'terminal' && t.sid === sid && panesOf(t).includes(pane))
/** Changes how the terminals of a tab stand. The last one is an ordinary tab again. */
export function resplit(area: Area, id: string, update: (split: Split) => Split | undefined): Area {
  const tab = tabsOf(area).find((t) => t.id === id)
  if (tab?.pane == null) return area
  const split = update(tab.split ?? single(tab.pane))
  if (!split) return area
  const panes = leaves(split.shape)
  const known = panes.includes(tab.pane)
  return patch(area, id, {
    split: panes.length > 1 ? split : undefined,
    pane: known ? tab.pane : panes[0],
    // What it was opened for is gone, and shells are left.
    ...(!known && { agent: undefined, team: undefined })
  })
}
/** Gives a terminal of a group a tab of its own. */
export function detach(area: Area, id: string, pane: number): Area {
  const tab = tabsOf(area).find((t) => t.id === id)
  if (!tab?.split) return area
  const own = pane === tab.pane
  const rest = resplit(area, id, (split) => without(split, pane))
  // The name of a tab stays with the tab, also when the terminal it was named after has gone.
  const alone = terminalTab(tab.sid!, pane, own ? tab.agent : undefined, own ? tab.team : undefined)
  const taken = tabsOf(rest).some((t) => t.id === alone.id)
  return open(
    rest,
    taken ? { ...alone, id: `${alone.id}:${crypto.randomUUID().slice(0, 8)}` } : alone,
    find(area, id)
  )
}
/** Remembers something about one tab without moving it or opening the area. */
export function patch(area: Area, id: string, more: Partial<Tab>): Area {
  const tab = tabsOf(area).find((t) => t.id === id)
  if (!tab || Object.entries(more).every(([key, value]) => tab[key as keyof Tab] === value)) return area
  return {
    ...area,
    groups: area.groups.map((g) => ({ ...g, tabs: g.tabs.map((t) => (t === tab ? { ...t, ...more } : t)) }))
  }
}
export const tabsOf = (area: Area) => area.groups.flatMap((g) => g.tabs)
export const find = (area: Area, id: string) => area.groups.findIndex((g) => g.tabs.some((t) => t.id === id))
/** The tab that currently has the person's attention. */
export const current = (area: Area) => {
  const group = area.groups[area.focus]
  return group?.tabs.find((t) => t.id === group.active)
}
export const visible = (area: Area, id: string) => area.open && area.groups.some((g) => g.active === id)

const pinnedFirst = (tabs: Tab[]) => [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)]
/** Everything of a cluster stands where the first of it stands. */
function gather(tabs: Tab[]) {
  const placed = new Set<string>()
  return tabs.flatMap((t) => {
    if (!t.cluster) return [t]
    if (placed.has(t.cluster)) return []
    placed.add(t.cluster)
    return tabs.filter((x) => x.cluster === t.cluster)
  })
}
export function normalize(area: Area): Area {
  const known = new Set(area.clusters.map((c) => c.id))
  const homes = new Map<string, number>()
  /** A cluster is in one pane, and what is pinned stands apart from all of them. */
  const settled = (t: Tab, index: number) => {
    if (!t.cluster) return t
    const home = homes.get(t.cluster) ?? index
    if (t.pinned || !known.has(t.cluster) || home !== index) return { ...t, cluster: undefined }
    homes.set(t.cluster, index)
    return t
  }
  let groups = area.groups.map((g, index) => {
    const tabs = gather(pinnedFirst(g.tabs).map((t) => settled(t, index)))
    return { tabs, active: tabs.some((t) => t.id === g.active) ? g.active : tabs.at(-1)?.id || '' }
  })
  if (groups.length > 1) groups = groups.filter((g) => g.tabs.length)
  if (!groups.length) groups = [{ tabs: [], active: '' }]
  const focus = Math.min(Math.max(0, area.focus), groups.length - 1)
  const clusters = area.clusters.filter((c) => homes.has(c.id))
  return {
    ...area,
    groups,
    clusters,
    way: groups.length > 1 ? area.way : undefined,
    focus,
    open: area.open && (area.tree || groups.some((g) => g.tabs.length > 0))
  }
}
const change = (area: Area, index: number, update: (g: Group) => Group) =>
  normalize({ ...area, groups: area.groups.map((g, i) => (i === index ? update(g) : g)) })

export function select(area: Area, id: string): Area {
  const index = find(area, id)
  if (index < 0) return area
  return { ...change(area, index, (g) => ({ ...g, active: id })), focus: index, open: true }
}
export function open(area: Area, tab: Tab, target = area.focus): Area {
  const held = tab.kind === 'terminal' && tab.sid && holder(area, tab.sid, tab.pane!)
  if (held) return resplit(select(area, held.id), held.id, (split) => ({ ...split, chosen: tab.pane! }))
  const shown = find(area, tab.id)
  if (shown >= 0) {
    if (tab.kind !== 'turn') return select(area, tab.id)
    // One tab per request, turned to whichever file was asked for last.
    const turned = change(area, shown, (g) => ({
      ...g,
      tabs: g.tabs.map((t) => (t.id === tab.id ? { ...t, file: tab.file } : t))
    }))
    return select(turned, tab.id)
  }
  const index = Math.min(target, area.groups.length - 1)
  const group = area.groups[index]
  const at = group.tabs.findIndex((t) => t.id === group.active) + 1
  const tabs = [...group.tabs]
  tabs.splice(at || tabs.length, 0, tab)
  // What comes out of a tab stays with it, and so does what is opened in the middle of a cluster.
  const place = tabs.indexOf(tab)
  const [left, right] = [tabs[place - 1], tabs[place + 1]]
  if (left?.cluster && (right?.cluster === left.cluster || tab.from === left.id))
    tabs[place] = { ...tab, cluster: left.cluster }
  let next = { ...area, open: true, focus: index }
  // Drop the oldest tab that is neither kept nor showing instead of growing without a bound.
  if (tabsOf(area).length >= limit) {
    const old = tabs.find((t) => !t.pinned && t.id !== tab.id && t.id !== group.active)
    if (old) tabs.splice(tabs.indexOf(old), 1)
  }
  next = { ...next, groups: area.groups.map((g, i) => (i === index ? { tabs, active: tab.id } : g)) }
  return normalize(next)
}
export function close(area: Area, ids: string[]): Area {
  const gone = tabsOf(area).filter((t) => ids.includes(t.id))
  if (!gone.length) return area
  const groups = area.groups.map((g) => {
    const at = g.tabs.findIndex((t) => t.id === g.active)
    const tabs = g.tabs.filter((t) => !ids.includes(t.id))
    if (tabs.some((t) => t.id === g.active)) return { ...g, tabs }
    // Back to where it came from, or else to the neighbour on the right, as editors do.
    const next =
      tabs.find((t) => t.id === g.tabs[at]?.from) ||
      g.tabs.slice(at + 1).find((t) => tabs.includes(t)) ||
      g.tabs
        .slice(0, at)
        .reverse()
        .find((t) => tabs.includes(t))
    return { tabs, active: next?.id || '' }
  })
  const kept = gone.filter((t) => t.kind !== 'terminal' && !t.secret)
  return normalize({ ...area, groups, closed: [...area.closed, ...kept].slice(-20) })
}
/** Brings back what was closed last, or the one that is asked for. */
export function reopen(area: Area, tab = area.closed.at(-1)): Area {
  return tab ? open({ ...area, closed: area.closed.filter((t) => t !== tab) }, tab) : area
}
export function pin(area: Area, id: string): Area {
  const index = find(area, id)
  if (index < 0) return area
  return change(area, index, (g) => ({
    ...g,
    tabs: g.tabs.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t))
  }))
}
export function rename(area: Area, id: string, title: string): Area {
  const index = find(area, id)
  if (index < 0) return area
  return change(area, index, (g) => ({
    ...g,
    tabs: g.tabs.map((t) => (t.id === id ? { ...t, title: title.trim().slice(0, 110) || undefined } : t))
  }))
}
/** Move a tab before another one, or to the end of a group. A second group is created on demand. */
export function move(area: Area, id: string, group: number, before?: string): Area {
  const from = find(area, id)
  if (from < 0 || id === before) return area
  const tab = area.groups[from].tabs.find((t) => t.id === id)!
  if (group >= area.groups.length && area.groups[from].tabs.length === 1) return area
  const groups = area.groups.map((g) => ({ ...g, tabs: g.tabs.filter((t) => t.id !== id) }))
  if (group >= groups.length) groups.push({ tabs: [], active: '' })
  const target = groups[Math.min(group, 1)]
  const at = before ? target.tabs.findIndex((t) => t.id === before) : -1
  const place = at < 0 ? target.tabs.length : at
  const [left, right] = [target.tabs[place - 1]?.cluster, target.tabs[place]?.cluster]
  const alone = !tabsOf(area).some((t) => t !== tab && t.cluster === tab.cluster)
  // Between two of a cluster it becomes one of them. At its edge it stays what it was.
  const cluster =
    left && left === right
      ? left
      : tab.cluster && (alone || left === tab.cluster || right === tab.cluster)
        ? tab.cluster
        : undefined
  target.tabs.splice(place, 0, { ...tab, cluster })
  target.active = id
  return select(normalize({ ...area, groups }), id)
}
/** Puts a tab, or a whole cluster, into a pane of its own: beside the others or below them. */
export function split(area: Area, id: string, way: Area['way'], cluster = false): Area {
  const next = (cluster ? moveCluster : move)(area, id, 1)
  return next === area ? area : normalize({ ...next, way })
}
/** Puts a tab on the other side of a whole cluster, or of the one tab that stands there. */
function passed(area: Area, group: number, id: string, cluster: string | undefined, by: 1 | -1): Area {
  const tabs = area.groups[group].tabs.slice()
  const [tab] = tabs.splice(
    tabs.findIndex((t) => t.id === id),
    1
  )
  const at = area.groups[group].tabs.findIndex((t) => t.id === id)
  const size = cluster ? tabs.filter((t) => t.cluster === cluster).length : 1
  tabs.splice(at + by * size, 0, tab)
  return change(area, group, (g) => ({ ...g, tabs }))
}
/** Moves a tab one place within its group, for people who do not drag. */
export function nudge(area: Area, id: string, by: 1 | -1): Area {
  const group = find(area, id)
  const tabs = area.groups[group]?.tabs ?? []
  const at = tabs.findIndex((t) => t.id === id)
  const other = tabs[at + by]
  if (at < 0) return area
  if (!other || !!other.pinned !== !!tabs[at].pinned)
    return tabs[at].cluster && tabs.some((t) => t.id !== id && t.cluster === tabs[at].cluster)
      ? patch(area, id, { cluster: undefined })
      : area
  const [own, near] = [tabs[at].cluster, other.cluster]
  if (own !== near) {
    const set = (cluster?: string) => patch(area, id, { cluster })
    // It leaves its cluster where it stands, and enters the next one the same way. One that is put away is passed.
    if (own)
      return tabs.some((t) => t.id !== id && t.cluster === own) ? set() : passed(area, group, id, near, by)
    return area.clusters.find((c) => c.id === near)?.folded ? passed(area, group, id, near, by) : set(near)
  }
  const next = tabs.with(at, other).with(at + by, tabs[at])
  return { ...area, groups: area.groups.map((g, i) => (i === group ? { ...g, tabs: next } : g)) }
}
/** Which tabs belong together, and in which pane they are. */
export const membersOf = (area: Area, cluster: string) => tabsOf(area).filter((t) => t.cluster === cluster)
/** Begins a cluster with some tabs. They come from one pane and stand where the first of them stood. */
export function bundle(area: Area, ids: string[], cluster: Cluster): Area {
  const index = find(area, ids[0])
  if (index < 0) return area
  return change({ ...area, clusters: [...area.clusters, cluster] }, index, (g) => ({
    ...g,
    tabs: g.tabs.map((t) => (ids.includes(t.id) && !t.pinned ? { ...t, cluster: cluster.id } : t))
  }))
}
/** Takes a tab into a cluster, at its end. */
export function join(area: Area, id: string, cluster: string): Area {
  const tab = tabsOf(area).find((t) => t.id === id)
  const members = membersOf(area, cluster)
  const pane = find(area, members[0]?.id)
  if (!tab || pane < 0 || tab.cluster === cluster) return area
  const last = members.at(-1)!.id
  const groups = area.groups.map((g, i) => {
    const tabs = g.tabs.filter((t) => t.id !== id)
    if (i !== pane) return { ...g, tabs }
    tabs.splice(tabs.findIndex((t) => t.id === last) + 1, 0, { ...tab, pinned: undefined, cluster })
    return { ...g, tabs }
  })
  return normalize({ ...area, groups })
}
/** Takes a tab out of its cluster. It stands behind it afterwards. */
export function leave(area: Area, id: string): Area {
  const tab = tabsOf(area).find((t) => t.id === id)
  if (!tab?.cluster) return area
  const last = membersOf(area, tab.cluster).at(-1)!.id
  return change(area, find(area, id), (g) => {
    const rest = g.tabs.filter((t) => t.id !== id)
    const at = last === id ? g.tabs.findIndex((t) => t.id === id) : rest.findIndex((t) => t.id === last) + 1
    rest.splice(at, 0, { ...tab, cluster: undefined })
    return { ...g, tabs: rest }
  })
}
/** Names, colors, puts away and brings back. Putting it away shows what stands beside it, if there is something. */
export function reshape(area: Area, id: string, more: Partial<Omit<Cluster, 'id'>>): Area {
  const next = { ...area, clusters: area.clusters.map((c) => (c.id === id ? { ...c, ...more } : c)) }
  const pane = find(area, membersOf(area, id)[0]?.id)
  const group = area.groups[pane]
  if (!more.folded || group?.tabs.find((t) => t.id === group.active)?.cluster !== id) return next
  const last = group.tabs.findLastIndex((t) => t.cluster === id)
  const free = (t: Tab) => t.cluster !== id && !next.clusters.find((c) => c.id === t.cluster)?.folded
  const beside = group.tabs.slice(last + 1).find(free) ?? group.tabs.slice(0, last).findLast(free)
  return beside ? change(next, pane, (g) => ({ ...g, active: beside.id })) : next
}
/** The tabs stay, and nothing holds them together any more. */
export const unbundle = (area: Area, id: string): Area =>
  normalize({ ...area, clusters: area.clusters.filter((c) => c.id !== id) })
/** Moves everything of a cluster before a tab, or to the end of a pane. */
export function moveCluster(area: Area, id: string, group: number, before?: string): Area {
  const members = membersOf(area, id)
  const from = find(area, members[0]?.id)
  if (from < 0 || members.some((t) => t.id === before)) return area
  if (group >= area.groups.length && area.groups[from].tabs.length === members.length) return area
  const groups = area.groups.map((g) => ({ ...g, tabs: g.tabs.filter((t) => t.cluster !== id) }))
  if (group >= groups.length) groups.push({ tabs: [], active: '' })
  const index = Math.min(group, 1)
  const target = groups[index]
  const at = before ? target.tabs.findIndex((t) => t.id === before) : -1
  target.tabs.splice(at < 0 ? target.tabs.length : at, 0, ...members)
  if (index !== from)
    target.active = members.find((t) => t.id === area.groups[from].active)?.id ?? members[0].id
  return normalize({ ...area, groups, focus: index })
}
/** Whether a tab is out of sight because its cluster is put away. The open one always stays. */
export const tucked = (area: Area, tab: Tab, active: string) =>
  tab.id !== active && !!tab.cluster && !!area.clusters.find((c) => c.id === tab.cluster)?.folded
/** The tabs of a pane that can be seen, in their order. Keys only reach these. */
export const inSight = (area: Area, group: Group) => group.tabs.filter((t) => !tucked(area, t, group.active))
export function step(area: Area, by: number): Area {
  const group = area.groups[area.focus]
  if (!group?.tabs.length) return area
  const tabs = inSight(area, group)
  const at = tabs.findIndex((t) => t.id === group.active)
  return select(area, tabs[(at + by + tabs.length) % tabs.length].id)
}
/** The next tab of one kind, in both halves. Without a kind, of the one in front. */
export function stepKind(area: Area, by: number, kind?: Tab['kind']): Area {
  const front = current(area)
  const wanted = kind ?? front?.kind
  const tabs = area.groups.flatMap((g) => inSight(area, g)).filter((t) => t.kind === wanted)
  if (!tabs.length) return area
  const at = tabs.findIndex((t) => t.id === front?.id)
  const next = at < 0 ? (by > 0 ? 0 : tabs.length - 1) : (at + by + tabs.length) % tabs.length
  return select(area, tabs[next].id)
}
export function nextPane(area: Area, sid: number, live: number[] = []) {
  const used = new Set([
    ...live,
    // The name of a tab keeps the number it began with, whatever it shows by now.
    ...tabsOf(area).flatMap((t) =>
      t.kind === 'terminal' && t.sid === sid ? [...panesOf(t), Number(t.id.split(':')[2])] : []
    )
  ])
  for (let pane = 0; pane < shellPanes; pane++) if (!used.has(pane)) return pane
}
function readStage(value: unknown): Tab['stage'] {
  if (!value || typeof value !== 'object') return
  const { apart, linked, frames } = value as Record<string, unknown>
  const list = (Array.isArray(frames) ? frames : [])
    .map(asFrame)
    .filter((f): f is Frame => !!f)
    .slice(0, maxFrames)
  return list.length ? { apart: apart === true, linked: linked !== false, frames: list } : undefined
}
function readTab(value: unknown): Tab | undefined {
  if (!value || typeof value !== 'object') return
  const v = value as Record<string, unknown>
  if (v.secret) return
  if (!kinds.includes(v.kind as Kind)) return
  const title = typeof v.title === 'string' ? v.title.slice(0, 110) : undefined
  const whole = (x: unknown, min: number, max: number) =>
    typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max ? x : undefined
  let tab: Tab
  if (v.kind === 'file') {
    if (typeof v.file !== 'string' || !v.file || v.file.length > 4096) return
    tab = fileTab(v.file)
  } else if (v.kind === 'terminal') {
    const sid = whole(v.sid, 1, Number.MAX_SAFE_INTEGER),
      pane = whole(v.pane, 0, 63)
    if (sid === undefined || pane === undefined) return
    // An agent terminal has to be allowed again after a restart, so only the shell is restored.
    tab = { ...terminalTab(sid, pane), split: readSplit(v.split, pane, shellPanes) }
  } else if (v.kind === 'chat') {
    const sid = whole(v.sid, 1, Number.MAX_SAFE_INTEGER)
    if (sid === undefined) return
    tab = chatTab(sid)
  } else if (v.kind === 'turn') {
    const message = whole(v.message, 1, Number.MAX_SAFE_INTEGER)
    if (message === undefined) return
    tab = turnTab(message, typeof v.file === 'string' && v.file.length <= 4096 ? v.file : undefined)
  } else if (v.kind === 'browser') {
    tab = webTab(
      whole(v.page, 1, pageLimit) ?? 0,
      typeof v.url === 'string' && openable(v.url) ? v.url : undefined
    )
    if (typeof v.name === 'string') tab.name = v.name.slice(0, 200)
    if (v.agentPage === true) tab.agentPage = true
    if (v.follow === true) tab.follow = true
    const stage = readStage(v.stage)
    if (stage) tab.stage = stage
  } else tab = toolTab(v.kind as 'changes')
  const cluster = typeof v.cluster === 'string' && v.cluster ? v.cluster.slice(0, 24) : undefined
  return { ...tab, title, pinned: v.pinned === true || undefined, cluster }
}
function readClusters(list: unknown): Cluster[] {
  const seen = new Set<string>()
  return (Array.isArray(list) ? list : []).slice(0, limit).flatMap((value: unknown) => {
    const { id, name, hue, folded } = (value || {}) as Record<string, unknown>
    if (typeof id !== 'string' || !id || id.length > 24 || seen.has(id)) return []
    seen.add(id)
    return {
      id,
      name: typeof name === 'string' ? name.slice(0, 60) : '',
      hue: hues.find((x) => x === hue) ?? 'gray',
      ...(folded === true && { folded })
    }
  })
}
export function parse(raw: string | null): Area | undefined {
  try {
    return raw ? readArea(JSON.parse(raw)) : undefined
  } catch {
    return undefined
  }
}
export function readArea(v: unknown): Area | undefined {
  if (!v || typeof v !== 'object') return
  const data = v as Record<string, unknown>
  if (!Array.isArray(data.groups)) return
  const seen = new Set<string>()
  const tabs = (list: unknown) =>
    (Array.isArray(list) ? list : [])
      .map(readTab)
      .filter((t): t is Tab => !!t)
      .slice(0, limit)
  const groups = data.groups.slice(0, 2).map((g: unknown) => {
    const group = (g || {}) as Record<string, unknown>
    const shown = (Array.isArray(group.tabs) ? group.tabs : []).find((t) => t?.id === group.active)
    return {
      // A terminal is named anew by the one it shows now.
      active: readTab(shown)?.id ?? '',
      tabs: tabs(group.tabs).filter((t) => !seen.has(t.id) && !!seen.add(t.id))
    }
  })
  const ratio = Number(data.ratio)
  return normalize({
    open: data.open === true,
    tree: data.tree === true,
    ratio: ratio >= 0.2 && ratio <= 0.8 ? ratio : 0.5,
    way: data.way === 'column' ? 'column' : undefined,
    focus: data.focus === 1 ? 1 : 0,
    groups,
    closed: tabs(data.closed).slice(-20),
    clusters: readClusters(data.clusters)
  })
}
/** Tabs saved by versions that only had a file strip. */
export function adopt(documents: string | null, panel: string | null): Area {
  const area = empty()
  try {
    const list: unknown = JSON.parse(documents || '[]')
    if (Array.isArray(list))
      for (const x of list.slice(-limit)) {
        const tab = readTab(typeof x === 'string' ? { kind: 'file', file: x } : { ...x, kind: 'file' })
        if (tab && !area.groups[0].tabs.some((t) => t.id === tab.id)) area.groups[0].tabs.push(tab)
      }
  } catch {
    return area
  }
  if (panel === 'preview') area.groups[0].tabs.push(toolTab('browser'))
  area.groups[0].active = area.groups[0].tabs.at(-1)?.id || ''
  area.open = panel === 'files' || panel === 'preview'
  area.tree = panel === 'files'
  return normalize(area)
}
