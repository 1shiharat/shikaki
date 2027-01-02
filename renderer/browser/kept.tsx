import { useEffect, useSyncExternalStore } from 'react'
import { Laptop } from 'lucide-react'
import { bare } from '../../core/browser/suggest'
import { local, siteName } from '../../core/browser/address'
import type { Mark, MarkChange } from '../../shared/browser'
import { tr } from '../i18n'
import { preferencesStore as storage } from '../shell/preferences'
import { toast } from '../shell/toast'

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const tell = () => {
  for (const listener of listeners) listener()
}

// ── Bookmarks ──────────────────────────────────────────────────────────────────────────

let marks: Mark[] = []
let asked = false
export function begin() {
  if (asked) return
  asked = true
  const { call, listen } = window.shikaki
  const take = (list: Mark[]) => {
    marks = list
    tell()
  }
  listen((...[kind, data]) => {
    if (kind === 'marks') take(data)
  })
  call('marks')
    .then(take)
    .catch(() => {
      asked = false
    })
}
export function useMarks() {
  useEffect(begin, [])
  return useSyncExternalStore(subscribe, () => marks)
}
export const childrenOf = (list: Mark[], parent: number) => list.filter((x) => x.parent === parent)
/** Every bookmark in a folder and in the folders within it. */
export function allWithin(list: Mark[], parent: number): Mark[] {
  return childrenOf(list, parent).flatMap((x) => (x.url ? [x] : allWithin(list, x.id)))
}
/** The same page, whatever part of it was linked to. */
const pageOf = (url: string) => bare(url).replace(/#.*$/, '').replace(/\/$/, '')
export const markOf = (list: Mark[], url: string) => list.find((x) => x.url && pageOf(x.url) === pageOf(url))
export async function changeMark(change: MarkChange) {
  try {
    return (await window.shikaki.call('mark', change)) ?? 0
  } catch (e) {
    toast(tr(e instanceof Error && /Full$/.test(e.message) ? 'marksFull' : 'failed'), { kind: 'error' })
  }
}
/** Puts back what was taken away, in the same order and with everything that was in it. */
async function restore(list: Mark[], mark: Mark, before?: number) {
  const again = async (x: Mark, parent: number) => {
    const id = await changeMark({ do: 'add', title: x.title, url: x.url, parent })
    if (id && !x.url) for (const inner of childrenOf(list, x.id)) await again(inner, id)
    return id
  }
  const id = await again(mark, mark.parent)
  if (id && before !== undefined) await changeMark({ do: 'move', id, parent: mark.parent, before })
}
export async function removeMark(mark: Mark) {
  const old = marks
  const beside = childrenOf(old, mark.parent)
  const next = beside[beside.findIndex((x) => x.id === mark.id) + 1]?.id
  if ((await changeMark({ do: 'remove', id: mark.id })) === undefined) return
  toast(
    tr('markRemoved').replace('{name}', () => mark.title || siteName(mark.url ?? '')),
    {
      kind: 'done',
      action: { label: tr('undoRemove'), run: () => void restore(old, mark, next) }
    }
  )
}

// ── The row of bookmarks below the address ─────────────────────────────────────────────

export const useMarkBar = () => useSyncExternalStore(subscribe, () => storage.getItem('markBar') === '1')
export function showMarkBar(on: boolean) {
  storage.setItem('markBar', on ? '1' : '0')
  tell()
}
/** Letters go to the search service only after the person agreed to that. */
export const useIdeas = () => useSyncExternalStore(subscribe, () => storage.getItem('ideas') === '1')
export function allowIdeas(on: boolean) {
  storage.setItem('ideas', on ? '1' : '0')
  tell()
}

// ── The pictures of sites ──────────────────────────────────────────────────────────────

const icons = new Map<string, string>()
const wanted = new Set<string>()
/** Sites whose picture came while the answer was on its way. */
const late = new Set<string>()
let soon = 0
/** Many lines ask at the same time, so that they are answered together. */
function want(site: string) {
  if (icons.has(site) || wanted.has(site)) return
  wanted.add(site)
  soon ||= window.setTimeout(() => {
    soon = 0
    const sites = [...wanted].slice(0, 100)
    void window.shikaki
      .call('siteIcons', { sites })
      .then((found) => {
        for (const site of sites) {
          wanted.delete(site)
          if (late.delete(site) && !found[site]) want(site)
          else icons.set(site, found[site] ?? '')
        }
        // Sites without one are asked about again later, as they may have been visited since.
        setTimeout(() => {
          for (const site of sites) if (!icons.get(site)) icons.delete(site)
        }, 30000)
        tell()
      })
      .catch(() => {
        for (const site of sites) wanted.delete(site)
      })
  }, 10)
}
/** A page that has its picture now answers for a site that had none when it was asked about. */
export function seenIcon(url: string) {
  const site = siteName(url)
  if (wanted.has(site)) late.add(site)
  if (icons.get(site) !== '') return
  icons.delete(site)
  tell()
}
export function SiteIcon({ url }: { url: string }) {
  const site = siteName(url)
  const icon = useSyncExternalStore(subscribe, () => icons.get(site))
  useEffect(() => {
    if (site) want(site)
  }, [site, icon])
  if (icon) return <img className="siteIcon" src={icon} alt="" />
  if (local(url)) return <Laptop className="siteIcon" />
  return (
    <i className="siteLetter" aria-hidden="true">
      {[...site][0]?.toUpperCase()}
    </i>
  )
}

// ── How addresses and names are written ────────────────────────────────────────────────

export function decode(text: string) {
  try {
    return decodeURI(text)
  } catch {
    return text
  }
}
/** The words that were typed stand out in what was found. */
export function Lit({ text, words }: { text: string; words: string }) {
  const found = words
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => [text.toLowerCase().indexOf(word), word.length])
    .filter(([at]) => at >= 0)
    .sort(([a], [b]) => a - b)
  const parts: React.ReactNode[] = []
  let done = 0
  for (const [at, length] of found) {
    if (at < done) continue
    parts.push(text.slice(done, at), <mark key={at}>{text.slice(at, at + length)}</mark>)
    done = at + length
  }
  return (
    <>
      {parts}
      {text.slice(done)}
    </>
  )
}
