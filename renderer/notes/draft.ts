import { useRef, useState } from 'react'
import {
  most,
  type Facts,
  type Note,
  type Opened,
  type PartTarget,
  type Stroke,
  type Styles,
  type Target
} from '../../core/notes/shape'
import type { Found } from '../../shared/notes'

/** What can be taken back while a note is written. The text has its own way to do that. */
type Shaped = { strokes: Stroke[]; styles: Styles }
export type Open = Shaped & {
  id: string
  /** The page it is written about, by its number. */
  doc: number
  targets: Target[]
  comment: string
  /** Those that are new. */
  pictures: string[]
  /** One that was kept before, of which only the words are changed, and its pictures. */
  note?: Note
  old: { src: string; at: number }[]
  had: number
  /** What the first element looked like before. */
  before: Styles
  /** The page as it was at the beginning, and what lies under the strokes. */
  facts?: Facts
  part?: PartTarget
  /** Counts what the person does. */
  steps: number
}
/** Changes of one field that follow each other closely are taken back together. */
const together = 600
const plain = ({ strokes, styles }: Shaped): Shaped => ({ strokes, styles })
/** The way it is kept outside of the layer, where it outlives the page. */
export const openedOf = ({ note, old, ...x }: Open): Opened => ({
  id: x.id,
  note: note?.id,
  comment: x.comment,
  targets: x.targets,
  strokes: x.strokes,
  styles: x.styles,
  before: x.before,
  part: x.part,
  facts: x.facts,
  keep: old.map(({ at }) => at)
})
export const openOf = ({ draft, pictures, old, note }: Found, doc: number): Open => {
  const { keep, note: _, ...x } = draft
  return {
    ...x,
    doc,
    pictures,
    note,
    old: old.flatMap((src, at) => (keep.includes(at) ? [{ src, at }] : [])),
    had: old.length,
    steps: 0
  }
}
/** Something would be lost by closing it. */
export const isFilled = (open: Open) =>
  open.pictures.length > 0 ||
  (open.note
    ? open.comment !== open.note.comment || open.old.length < open.had
    : !!open.comment.trim() ||
      open.targets.length + open.strokes.length > 1 ||
      Object.keys(open.styles).length > 0)

/** The note that is being written. */
export function useDraft() {
  const [open, setOpen] = useState<Open>()
  const [past, setPast] = useState<Shaped[]>([])
  const [future, setFuture] = useState<Shaped[]>([])
  const last = useRef({ key: '', at: 0 })

  function forget() {
    setPast([])
    setFuture([])
    last.current = { key: '', at: 0 }
  }
  /** Something the person did, which also answers an open question whether to throw it away. */
  const act = (then: (old: Open) => Partial<Open>) =>
    setOpen((old) => old && { ...old, ...then(old), steps: old.steps + 1 })
  /** Something the page told later about the same note. */
  const know = (id: string, more: Partial<Pick<Open, 'facts' | 'part' | 'before' | 'doc' | 'targets'>>) =>
    setOpen((old) => (old?.id === id ? { ...old, ...more } : old))
  function begin(doc: number, first: Partial<Open>) {
    forget()
    const next: Open = {
      id: crypto.randomUUID(),
      doc,
      targets: [],
      strokes: [],
      styles: {},
      before: {},
      comment: '',
      pictures: [],
      old: [],
      had: 0,
      steps: 0,
      ...first
    }
    setOpen(next)
    return next.id
  }
  function change(next: Partial<Shaped>, key = '') {
    if (!open) return
    const now = Date.now()
    const same = key && last.current.key === key && now - last.current.at < together
    if (!same) setPast((old) => [...old, plain(open)].slice(-100))
    last.current = { key, at: now }
    setFuture([])
    act(() => next)
  }
  function travel(from: Shaped[], setFrom: typeof setPast, setTo: typeof setPast) {
    const next = from.at(-1)
    if (!open || !next) return false
    setFrom(from.slice(0, -1))
    setTo((old) => [...old, plain(open)])
    last.current = { key: '', at: 0 }
    act(() => next)
    return true
  }
  return {
    open,
    filled: !!open && isFilled(open),
    begin,
    close() {
      forget()
      setOpen(undefined)
    },
    know,
    change,
    write: (comment: string) => act(() => ({ comment: comment.slice(0, most.comment) })),
    setPictures: (then: (old: string[]) => string[]) =>
      act((old) => ({ pictures: then(old.pictures).slice(0, most.pictures - old.old.length) })),
    dropOld: (at: number) => act(({ old }) => ({ old: old.filter((x) => x.at !== at) })),
    aim: (targets: Target[]) => act(() => ({ targets: targets.slice(0, most.targets) })),
    undo: () => travel(past, setPast, setFuture),
    redo: () => travel(future, setFuture, setPast),
    canUndo: past.length > 0,
    canRedo: future.length > 0
  }
}
export type DraftNow = ReturnType<typeof useDraft>
