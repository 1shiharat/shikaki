import { useEffect, useState, useSyncExternalStore } from 'react'
import { limits } from '../../core/skills/paths'
import { namesIn } from '../../core/text/attached'
import type { ChatMessage } from '../../shared/model'
import type { SkillCard } from '../../shared/skills'
import { tr } from '../i18n'
import { preferencesStore as storage } from '../shell/preferences'
import { toast } from '../shell/toast'

export type Chosen = { ref: string; name: string }
/** The skills that go with the next message of a conversation. They wait there, like the words do. */
const kept = new Map<number, Chosen[]>()
const listeners = new Set<() => void>()
const none: Chosen[] = []
export function readChosen(sid: number) {
  let list = kept.get(sid)
  if (list) return list
  list = none
  try {
    const saved: unknown = JSON.parse(storage.getItem(`skills:${sid}`) ?? '[]')
    if (Array.isArray(saved))
      list = saved
        .filter(
          (x: Partial<Chosen>): x is Chosen => !!x && typeof x.ref === 'string' && typeof x.name === 'string'
        )
        .slice(0, limits.chosen)
  } catch {
    storage.removeItem(`skills:${sid}`)
  }
  kept.set(sid, list)
  return list
}
export function changeChosen(sid: number, change: (old: Chosen[]) => Chosen[]) {
  const next = change(readChosen(sid))
  kept.set(sid, next)
  if (next.length) storage.setItem(`skills:${sid}`, JSON.stringify(next))
  else storage.removeItem(`skills:${sid}`)
  for (const listener of listeners) listener()
}
/** Returns whether it goes along now. More than an agent can follow at once is refused aloud. */
export function choose(sid: number, { ref, name }: Chosen) {
  const old = readChosen(sid)
  if (old.some((x) => x.ref === ref)) return true
  if (old.length >= limits.chosen) {
    toast(tr('skillsMost').replace('{n}', String(limits.chosen)))
    return false
  }
  changeChosen(sid, () => [...old, { ref, name }])
  return true
}
/** A way of working may name the skills it needs. Those that are here go along with it. */
export async function chooseNamed(sid: number, names: string[]) {
  if (!names.length) return
  const { list } = await window.shikaki.call('skills', { do: 'list' }).catch(() => ({ list: undefined }))
  for (const name of names) {
    const skill = list?.find((x) => x.usable && x.name === name)
    if (skill) choose(sid, skill)
  }
}
export const leave = (sid: number, ref: string) =>
  changeChosen(sid, (old) => old.filter((x) => x.ref !== ref))
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const useChosen = (sid: number) => useSyncExternalStore(subscribe, () => readChosen(sid))

/** Something was made, changed or deleted, so that what was read is no longer all there is. */
let round = 0
export function skillsChanged() {
  round++
  for (const listener of listeners) listener()
}
/**
 * What is there now, read when somebody needs it and again when that changes. A chosen skill is only gone when a
 * list says so that was read after it was chosen.
 */
export function useSkills(wanted: boolean, chosen: Chosen[]) {
  const now = useSyncExternalStore(subscribe, () => round)
  const refs = chosen.map((x) => x.ref).join('\n')
  const [read, setRead] = useState<{ list: SkillCard[]; refs: string }>()
  useEffect(() => {
    if (!wanted) return
    let live = true
    void window.shikaki
      .call('skills', { do: 'list' })
      .then((x) => {
        if (live) setRead(x.list && { list: x.list, refs })
      })
      .catch(() => {
        if (live) setRead(undefined)
      })
    return () => {
      live = false
    }
  }, [wanted, refs, now])
  return {
    skills: read?.list,
    /** Deleted since, or stopped by the organization. */
    gone: (ref: string) =>
      !!read?.refs.split('\n').includes(ref) && !read.list.some((x) => x.ref === ref && x.usable)
  }
}
/**
 * Puts an earlier request back to where it was written, with its skills and no others. Returns its words. A skill
 * that is not there any more still comes back, so that the person sees that it is missing. Beside ones that were
 * chosen already they are only added when the words did not take the place of others.
 */
export function recall(sid: number, { body, skills }: Pick<ChatMessage, 'body' | 'skills'>, beside = false) {
  const words = namesIn(body)
  // Requests of earlier versions only kept the names.
  const list: NonNullable<ChatMessage['skills']> =
    skills ?? words.skills.map((name) => ({ ref: '?' + name, name, version: 0 }))
  if (!beside) changeChosen(sid, () => none)
  for (const x of list) choose(sid, x)
  if (list.length)
    void window.shikaki
      .call('skills', { do: 'list' })
      .then(({ list: cards = [] }) => {
        const usable = cards.filter((x) => x.usable)
        const now = (x: Chosen) => {
          const was = list.find((y) => y.ref === x.ref)
          if (!was || usable.some((y) => y.ref === x.ref)) return x
          // An organization gives every version another reference. Anything else of that name is another skill.
          const same = usable.find(
            (y) => y.name === x.name && (was.shared ? y.group === 'shared' : x.ref === '?' + x.name)
          )
          return same ?? x
        }
        changeChosen(sid, (old) => {
          const next = old.map(now).map(({ ref, name }) => ({ ref, name }))
          return next.filter((x, i) => next.findIndex((y) => y.ref === x.ref) === i)
        })
      })
      .catch(() => undefined)
  return words.body === onlySkills(list) ? '' : words.body
}
/** The words that go along when only a skill was chosen. */
export const onlySkills = (list: Chosen[]) =>
  tr('skillOnly').replace('{names}', () => list.map((x) => x.name).join(', '))
