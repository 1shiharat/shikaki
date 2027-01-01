import type { PhoneList, PhoneTalk } from '../shared/phone'
import { folderName, threadState } from '../renderer/sidebar/rows'

type Group = { label: string; talks: PhoneTalk[] }
/** What waits for the person comes first, then what moves, then what is new, then the rest by day. */
export function groupsOf(list: PhoneList, query: string, now: number): Group[] {
  const words = query.trim().toLowerCase()
  const folders = new Map(list.projects.map((p) => [p.id, folderName(p.root)]))
  const names = new Map(list.bots.map((b) => [b.id, b.name]))
  const homes = new Set(list.bots.map((b) => b.home))
  const day = 86400000,
    today = new Date(now).setHours(0, 0, 0, 0)
  const groups = new Map<string, PhoneTalk[]>(
    ['needed', 'running', 'unread', 'pinned', 'aiToday', 'yesterday', 'lastWeek', 'earlier'].map((x) => [
      x,
      []
    ])
  )
  const place = (t: PhoneTalk) => {
    const state = threadState(t, list)
    if (state === 'waiting' || state === 'failed') return 'needed'
    if (state === 'running' || state === 'beside') return 'running'
    if (state === 'unread') return 'unread'
    // The bots have a row of their own above. Their quiet conversations are found by searching.
    if (t.bot && !words) return
    if (t.pinned) return 'pinned'
    if (t.updated >= today) return 'aiToday'
    if (t.updated >= today - day) return 'yesterday'
    return t.updated >= today - 7 * day ? 'lastWeek' : 'earlier'
  }
  for (const t of list.talks) {
    // An empty one is only a place to write.
    if (!t.last && !homes.has(t.id) && !list.running.includes(t.id)) continue
    const said = [t.title, t.line, folders.get(t.project), t.provider, t.bot ? names.get(t.bot) : '']
    if (words && !said.some((x) => x?.toLowerCase().includes(words))) continue
    const label = place(t)
    if (label) groups.get(label)!.push(t)
  }
  // Questions stand above what failed.
  groups.get('needed')!.sort((a, b) => +list.waiting.includes(b.id) - +list.waiting.includes(a.id))
  return [...groups].flatMap(([label, talks]) => (talks.length ? [{ label, talks }] : []))
}
