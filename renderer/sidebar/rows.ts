import type { Snapshot, ThreadSummary } from '../../shared/model'
import type { Checkout, Checkouts, Unopened } from '../../shared/worktree'
import type { Order } from './order'

export const states = ['waiting', 'running', 'beside', 'failed', 'unread', 'done', 'new'] as const
export type State = (typeof states)[number]
export type Row =
  | { type: 'section'; key: string; label: string; count: number; folded: boolean }
  | {
      type: 'repo'
      key: string
      name: string
      repo: string
      project: number
      count: number
      folded: boolean
      git: boolean
    }
  | {
      type: 'checkout'
      key: string
      checkout: Checkout
      name: string
      state: State
      sid?: number
      count: number
      folded: boolean
      /** A folder without Git needs no separate row for its repository. */
      top?: boolean
    }
  | { type: 'thread'; key: string; thread: ThreadSummary; state: State; folder?: string; depth: number }
  | { type: 'unopened'; key: string; project: number; item: Unopened }
export type Source = Pick<Snapshot, 'threads' | 'projects' | 'running' | 'waiting'> & {
  checkouts: Checkouts
  alias: (project: number) => string | null
}
export type Options = { query: string; folded: ReadonlySet<string>; archived: boolean; order?: Order }

/** Every conversation there is, with those of the bots and the rooms. */
export const everyTalk = ({
  threads,
  bots,
  rooms
}: Pick<Snapshot, 'threads' | 'bots' | 'rooms'>): ThreadSummary[] => [
  ...threads,
  ...rooms,
  ...bots.flatMap((x) => x.chats)
]
export const folderName = (root: string) => root.split(/[\\/]/).filter(Boolean).pop() || root
export function threadState(
  t: Pick<ThreadSummary, 'id' | 'last' | 'unread' | 'beside'>,
  { waiting, running }: Pick<Snapshot, 'waiting' | 'running'>
): State {
  if (waiting.includes(t.id)) return 'waiting'
  if (running.includes(t.id)) return 'running'
  if (t.beside) return 'beside'
  if (t.last === 'failed') return 'failed'
  if (t.unread) return 'unread'
  return t.last ? 'done' : 'new'
}
export const worst = (list: State[]): State => states.find((s) => list.includes(s)) || 'new'
const matches = (query: string, ...text: (string | null | undefined)[]) =>
  !query || text.some((x) => x?.toLowerCase().includes(query))

function prepare(source: Source, options: Options) {
  const query = options.query.trim().toLowerCase()
  const info = new Map(source.checkouts.list.map((x) => [x.project, x]))
  const names = new Map(source.projects.map((p) => [p.id, source.alias(p.id) || folderName(p.root)]))
  const threads = source.threads.filter((t) => !!t.archived === options.archived)
  const folder = (t: ThreadSummary) => names.get(t.project) || ''
  const hit = (t: ThreadSummary) =>
    matches(
      query,
      t.title,
      t.line,
      folder(t),
      info.get(t.project)?.branch,
      info.get(t.project)?.name,
      t.provider
    )
  return { query, info, names, threads, folder, hit }
}
/** Numbers inside a name count as numbers. */
const letters = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const named = (a: ThreadSummary, b: ThreadSummary) =>
  Number(!a.title) - Number(!b.title) || letters.compare(a.title, b.title) || b.id - a.id
const dayStart = (now: number) => new Date(now).setHours(0, 0, 0, 0)

/** Conversations by recency. The folder is secondary information. */
export function recentRows(source: Source, options: Options, now: number): Row[] {
  const { threads, folder, hit } = prepare(source, options)
  const today = dayStart(now),
    day = 86400000
  const bucket = (t: ThreadSummary) =>
    t.pinned
      ? 'pinned'
      : t.updated >= today
        ? 'aiToday'
        : t.updated >= today - day
          ? 'yesterday'
          : t.updated >= today - 7 * day
            ? 'lastWeek'
            : 'earlier'
  if (options.order?.chats === 'name') {
    const list = threads.filter(hit).sort(named)
    return [
      ...section(
        'pinned',
        list.filter((t) => t.pinned),
        source,
        options,
        folder
      ),
      ...section(
        'conversation',
        list.filter((t) => !t.pinned),
        source,
        options,
        folder
      )
    ]
  }
  const groups = new Map<string, ThreadSummary[]>()
  for (const t of threads.filter(hit).sort((a, b) => b.updated - a.updated)) {
    const key = bucket(t)
    groups.set(key, [...(groups.get(key) || []), t])
  }
  return ['pinned', 'aiToday', 'yesterday', 'lastWeek', 'earlier'].flatMap((label) =>
    section(label, groups.get(label) || [], source, options, folder)
  )
}
function section(
  label: string,
  list: ThreadSummary[],
  source: Source,
  options: Options,
  folder: (t: ThreadSummary) => string
): Row[] {
  if (!list.length) return []
  const key = 'section:' + label,
    folded = options.folded.has(key) && !options.query
  return [
    { type: 'section', key, label, count: list.length, folded },
    ...(folded
      ? []
      : list.map((thread): Row => ({
          type: 'thread',
          key: 'thread:' + thread.id,
          thread,
          state: threadState(thread, source),
          folder: folder(thread),
          depth: 0
        })))
  ]
}
/** Everything that is moving or needs a person, across all repositories. */
export function activityRows(source: Source, options: Options, now: number): Row[] {
  const { threads, folder, hit } = prepare(source, options)
  const groups: Record<string, ThreadSummary[]> = { needed: [], running: [], unread: [], recent: [] }
  for (const t of threads.filter(hit).sort((a, b) => b.updated - a.updated)) {
    const state = threadState(t, source)
    if (state === 'waiting' || state === 'failed') groups.needed.push(t)
    else if (state === 'running' || state === 'beside') groups.running.push(t)
    else if (state === 'unread') groups.unread.push(t)
    else if (state === 'done' && now - t.updated < 7 * 86400000) groups.recent.push(t)
  }
  groups.running.sort((a, b) => (a.since || 0) - (b.since || 0))
  return Object.entries(groups).flatMap(([label, list]) =>
    section(label === 'recent' ? 'finished' : label, list.slice(0, 200), source, options, folder)
  )
}
/** Repository, then its worktrees, then the conversations running in each. */
export function treeRows(source: Source, options: Options): Row[] {
  const { query, info, names, threads, hit } = prepare(source, options)
  const byProject = new Map<number, ThreadSummary[]>()
  for (const t of threads) byProject.set(t.project, [...(byProject.get(t.project) || []), t])
  const plain = (id: number, root: string): Checkout => ({
    project: id,
    root,
    state: 'plain',
    repo: root,
    name: folderName(root),
    main: true,
    branch: '',
    changes: 0,
    conflicts: 0,
    ahead: 0,
    behind: 0,
    upstream: ''
  })
  const repos = new Map<string, Checkout[]>()
  for (const p of source.projects) {
    const item = info.get(p.id) || plain(p.id, p.root)
    // A removed worktree keeps its archived conversations but no longer needs a place in the list.
    if (item.state === 'missing' && !byProject.has(p.id)) continue
    repos.set(item.repo, [...(repos.get(item.repo) || []), item])
  }
  const order = (list: Checkout[]) =>
    Math.max(0, ...list.flatMap((c) => (byProject.get(c.project) || []).map((t) => t.updated)))
  const called = (list: Checkout[]) =>
    list.length === 1 || list[0].main ? names.get(list[0].project)! : list[0].name
  for (const list of repos.values())
    list.sort((a, b) => Number(b.main) - Number(a.main) || a.project - b.project)
  const sorted = [...repos].sort((a, b) => order(b[1]) - order(a[1]))
  if (options.order?.folders === 'name') sorted.sort((a, b) => letters.compare(called(a[1]), called(b[1])))
  if (options.order?.folders === 'hand') {
    const hand = new Map(options.order.hand.map((x, i) => [x, i]))
    sorted.sort((a, b) => (hand.get(a[0]) ?? hand.size) - (hand.get(b[0]) ?? hand.size))
  }
  const talks = {
    made: (a: ThreadSummary, b: ThreadSummary) => a.created - b.created || a.id - b.id,
    recent: (a: ThreadSummary, b: ThreadSummary) => b.updated - a.updated || b.id - a.id,
    name: named
  }[options.order?.talks ?? 'made']
  const rows: Row[] = []
  for (const [repo, list] of sorted) {
    const head = list[0]
    const name = called(list)
    const unopened = options.archived
      ? []
      : source.checkouts.unopened.filter((x) => x.repo === repo && matches(query, x.branch, x.path, name))
    const parts = list
      .map((checkout) => {
        const all = byProject.get(checkout.project) || []
        const own = matches(query, checkout.branch, names.get(checkout.project))
        return { checkout, all, shown: own ? all : all.filter(hit), own }
      })
      .filter((x) => (query || options.archived ? x.shown.length > 0 || (x.own && !options.archived) : true))
    if (!parts.length && !unopened.length) continue
    const key = 'repo:' + repo,
      folded = options.folded.has(key) && !query
    const top = list.length === 1 && !unopened.length && head.state !== 'ready'
    if (!top) {
      rows.push({
        type: 'repo',
        key,
        name,
        repo,
        project: head.project,
        count: parts.length,
        folded,
        git: list.some((x) => x.state === 'ready')
      })
      if (folded) continue
    }
    for (const { checkout, all, shown } of parts) {
      const id = 'checkout:' + checkout.project,
        hidden = options.folded.has(id) && !query
      const sorted = [...shown].sort((a, b) => b.pinned - a.pinned || talks(a, b))
      const latest = [...all].sort((a, b) => b.updated - a.updated)[0]
      rows.push({
        type: 'checkout',
        key: id,
        checkout,
        name: source.alias(checkout.project) || checkout.branch || folderName(checkout.root),
        state: worst(all.map((t) => threadState(t, source))),
        sid: latest?.id,
        count: all.length,
        folded: hidden,
        ...(top && { top })
      })
      if (!hidden)
        for (const thread of sorted)
          rows.push({
            type: 'thread',
            key: 'thread:' + thread.id,
            thread,
            state: threadState(thread, source),
            depth: 1
          })
    }
    for (const item of unopened)
      rows.push({ type: 'unopened', key: 'unopened:' + item.path, project: head.project, item })
  }
  return rows
}
