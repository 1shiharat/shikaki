import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { around, boundsOf, boxOf, overlap, thinned, type Point } from '../../core/notes/draw'
import { changesOf } from '../../core/notes/styles'
import {
  dragFrom,
  leastPart,
  most,
  numbersOf,
  pageOf,
  sameSize,
  type Box,
  type Facts,
  type NoteRow,
  type Stroke,
  type StyleName,
  type Styles,
  type Target
} from '../../core/notes/shape'
import type { Found, Handed, NoteState, Saved } from '../../shared/notes'
import { tr } from '../i18n'
import { ask, onPage, room } from './bridge'
import { Composer } from './composer'
import { openOf, useDraft, type Open } from './draft'
import { useHeld } from './held'
import { Lightbox, NoteList } from './list'
import { Stage, type Press } from './stage'
import { Toast, toast } from './toast'
import { Toolbar, toolKeys, type Pen, type Tool } from './toolbar'
import { Sure } from './sure'
import { filled } from './words'

const hints = {
  select: 'noteHintSelect',
  part: 'noteHintPart',
  draw: 'noteHintDraw',
  erase: 'noteHintErase'
} as const
const scrolls: Record<string, 'up' | 'down' | 'left' | 'right' | 'pageUp' | 'pageDown' | 'home' | 'end'> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  PageUp: 'pageUp',
  PageDown: 'pageDown',
  ' ': 'pageDown',
  Home: 'home',
  End: 'end'
}
const refOf = (x: Target) => (x.kind === 'element' ? x.ref : undefined)
const isMod = (e: KeyboardEvent) => e.metaKey || e.ctrlKey
/** What came of handing something over, in words. */
export function handedWords({ to, count, rest, stay, left, blind }: Handed) {
  if (to === 'late') return tr('noteNotTaken')
  if (!count) return tr(blind ? 'noteBlind' : 'noteNoRoom')
  const told = [
    [to === 'chat' ? 'noteHanded' : 'noteCopied', count],
    ['noteWordsOnly', Number(blind)],
    ['noteRest', rest],
    ['noteStay', stay],
    ['noteLeftOut', left]
  ] as const
  return told.flatMap(([key, n]) => (n ? [filled(tr(key), { n })] : [])).join(' ')
}
const troubles = { full: 'noteFull', sites: 'noteSites', pictures: 'noteNoPictures' } as const
/** What the strokes lie on, also when the page cannot be asked any more. */
function underStrokes({ strokes, part, facts }: Open): Target | undefined {
  const box = around(strokes.map(boundsOf))
  if (!box) return
  if (part) return part
  return { kind: 'part', at: box, seen: { ...box, x: box.x - (facts?.x ?? 0), y: box.y - (facts?.y ?? 0) } }
}

/** Writing notes on the parts of a page. */
export function Surface({
  state,
  inks
}: {
  state: NoteState
  inks: { ink: string; on: string; calm: boolean }
}) {
  const { notes, url, doc, screen, waiting } = state
  const draft = useDraft()
  const { open } = draft
  const saving = useRef(false)
  const held = useHeld(draft, saving, () => toast(tr('noteNoPictures')))
  const [tool, setTool] = useState<Tool>('select')
  const [pen, setPen] = useState<Pen>({ shape: 'free', color: '#3478f6' })
  const [pdf, setPdf] = useState(false)
  /** Where the draft is in the window. Not known for a moment, and `null` when it is nowhere. */
  const [area, setArea] = useState<Box | null>()
  const [listed, setListed] = useState(false)
  const [reading, setReading] = useState(false)
  const [styling, setStyling] = useState(false)
  /** Asked before it is thrown away, until the person does something else with it. */
  const [asked, setAsked] = useState<{ id: string; steps: number }>()
  const [clearing, setClearing] = useState(false)
  const [large, setLarge] = useState<string[]>()
  const [looks, setLooks] = useState<{ values: Styles; colors: string[] }>({ values: {}, colors: [] })
  const [refused, setRefused] = useState<StyleName[]>([])
  const [comparing, compare] = useState(false)
  const [busy, setBusy] = useState(false)
  const [locked, lock] = useState(false)
  const [shift, setShift] = useState(false)
  const [top, setTop] = useState(false)
  const [stands, stood] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const card = useRef<HTMLFormElement>(null)
  /** As it is when an answer comes, and not as it was when something was asked. */
  const latest = useRef(draft)
  latest.current = draft
  const asking = !!open && asked?.id === open.id && asked.steps === open.steps
  const aimless = !!open && !open.targets.length && !open.strokes.length
  const full = notes.length >= most.notes
  const here = notes.filter((x) => pageOf(x.url) === pageOf(url))

  // ── What the page shows ──────────────────────────────────────────────────────────────
  useEffect(() => {
    let current = true
    const { open: before, filled } = latest.current
    // What was being written stays with its page, and something may wait on this one.
    if (before && !filled) clear()
    void ask('arrived', { doc, open: before?.id }).then(async ({ found }) => {
      const now = latest.current.open
      if (!current) return
      if (found) await takeUp(found, () => current)
      else if (now && now.doc !== doc) clear()
    }, failed)
    void onPage({ do: 'facts' }).then((facts) => {
      if (!current) return
      setPdf(!!facts?.pdf)
      setTool((now) => (facts?.pdf && now === 'select' ? 'part' : now))
    })
    return () => {
      current = false
    }
  }, [doc])
  useEffect(() => {
    const numbers = numbersOf(notes)
    const marks = notes.flatMap((x) => {
      if (pageOf(x.url) !== pageOf(url) || !sameSize(x.screen, screen)) return []
      const { id, targets, drawn, strokes } = x
      return [{ id, number: numbers.get(id)!, targets, drawn, strokes }]
    })
    void onPage({ do: 'marks', marks, ...inks })
  }, [notes, url, doc, inks.ink, inks.on, inks.calm])
  useEffect(() => {
    let current = true
    const { targets = [], strokes = [] } = open ?? {}
    void onPage({ do: 'draft', targets, strokes, from: room() }).then((found) => {
      if (current) setArea(found ?? null)
    })
    return () => {
      current = false
    }
  }, [open?.targets, open?.strokes, doc])
  // Strokes alone are about the part they cover, which only the page of this moment can tell.
  useEffect(() => {
    const box = open && !open.note && !open.targets.length && around(open.strokes.map(boundsOf))
    if (!box) return
    void onPage({ do: 'partAt', box }).then((part) => part && draft.know(open.id, { part }))
  }, [open?.strokes, !open?.targets.length])
  const refs = open?.targets.flatMap((x) => refOf(x) ?? []) ?? []
  useEffect(() => {
    const styles = comparing ? {} : (open?.styles ?? {})
    void onPage({ do: 'wear', refs, styles }).then((names) => setRefused(names ?? []))
  }, [open?.styles, refs.join(), comparing, doc])
  // The bar makes way for what is being written, together with the pens that stand beside it.
  const drawing = tool === 'draw'
  useLayoutEffect(() => {
    const box = card.current?.getBoundingClientRect()
    const bar = document.querySelector('.noteBar')?.getBoundingClientRect()
    if (!open || !bar) return setTop(false)
    const { x, width } = bar
    const height = bar.height + (document.querySelector<HTMLElement>('.notePens')?.offsetHeight ?? -6) + 6
    const low = { x, y: innerHeight - 18 - height, width, height }
    const high = { ...low, y: 18 }
    // What is written on matters less than the card, whose buttons and the tools have to be reached.
    const covers = (at: Box) => (box && overlap(at, box) ? 2 : 0) + (area && overlap(at, area) ? 1 : 0)
    setTop(covers(high) < covers(low))
  }, [area, !!open, styling, drawing, stands])

  // ── The note that is being written ───────────────────────────────────────────────────
  function clear() {
    draft.close()
    held.forget(false)
    setArea(undefined)
    setStyling(false)
    compare(false)
  }
  /** Only the person does that, and only on purpose. */
  function discard() {
    held.forget(true)
    clear()
  }
  const focus = () => field.current?.focus()
  /** What is being written goes on with another tool in hand. */
  const choose = (next: Tool) => {
    setTool(next)
    focus()
  }
  /** With the only stroke goes the note, unless something was written for it. */
  function undo() {
    if (draft.canUndo) return void draft.undo()
    if (open?.strokes.length !== 1 || open.targets.length || open.note) return
    if (open.comment.trim() || open.pictures.length) draft.change({ strokes: [] })
    else clear()
  }
  function shut() {
    if (open && draft.filled && !asking) return setAsked({ id: open.id, steps: open.steps })
    discard()
  }
  async function learn(id: string, target: Target | undefined, again = false) {
    const ref = target && refOf(target)
    const found = ref ? await onPage({ do: 'looks', ref }) : undefined
    setLooks(found ?? { values: {}, colors: [] })
    if (found && !again) draft.know(id, { before: found.values })
  }
  /** Goes on with what was begun before, on the page that is there now. */
  async function takeUp(found: Found, here = () => true) {
    const now = latest.current.open
    const same = now?.id === found.draft.id
    const targets = same ? now.targets : found.draft.targets
    const refs = await onPage({ do: 'again', targets })
    if (!here()) return
    const known = targets.map((x, i) => (x.kind === 'element' ? { ...x, ref: refs?.[i] ?? undefined } : x))
    if (same) draft.know(now.id, { doc, targets: known })
    else {
      const next = { ...openOf(found, doc), targets: known }
      clear()
      held.know(next)
      setListed(false)
      draft.begin(doc, next)
    }
    void learn(found.draft.id, known.find(refOf), true)
  }
  async function resume() {
    if (open && draft.filled) {
      toast(tr('noteFinishFirst'))
      return focus()
    }
    const found = await ask('resume', { id: waiting[0].id }).catch(() => undefined)
    if (found) await takeUp(found)
  }
  function begin(targets: Target[], strokes: Stroke[] = []) {
    if (full) return toast(filled(tr('noteFull'), { n: most.notes }))
    clear()
    setListed(false)
    const id = draft.begin(doc, { targets, strokes })
    void onPage({ do: 'facts' }).then((facts) => facts && draft.know(id, { facts }))
    void learn(id, targets[0])
  }
  function aim(targets: Target[]) {
    if (targets.length > most.targets) toast(filled(tr('noteMostTargets'), { n: most.targets }))
    draft.aim(targets)
    if (open)
      void learn(
        open.id,
        targets.find((x) => x.kind === 'element')
      )
  }
  /** Writes about something new, or goes on with what has words already. */
  function start(targets: Target[], strokes: Stroke[] = []) {
    if (!open || !(draft.filled || open.comment.trim())) return begin(targets, strokes)
    // Everything it was about was rubbed out, so this is what it is about now.
    if (aimless && targets.length) aim(targets)
    else if (aimless) draft.change({ strokes })
    focus()
  }
  async function change(note: NoteRow) {
    if (open && draft.filled) return toast(tr('noteFinishFirst'))
    const all = await ask('pictures', { id: note.id }).catch(() => [])
    // The first one was taken by the app itself and stays what it is.
    const old = all.slice(note.cut ? 1 : 0).map((src, at) => ({ src, at }))
    clear()
    setListed(false)
    const { targets, strokes, comment } = note
    draft.begin(doc, { targets, strokes, comment, note, old, had: old.length })
  }
  /** What is written stays open until the app has it. */
  async function save() {
    if (!open || saving.current) return
    const comment = open.comment.trim()
    if (!comment) return focus()
    const { id, note, strokes } = open
    if (note && !draft.filled) return clear()
    const under = open.targets.length ? undefined : underStrokes(open)
    const targets = under ? [under] : open.targets
    if (!targets.length) {
      toast(tr('noteAimless'))
      return focus()
    }
    const facts: Facts = open.facts ?? {
      title: '',
      ...(screen ?? room()),
      ratio: devicePixelRatio,
      x: 0,
      y: 0,
      pdf
    }
    const styles = changesOf(open.before, open.styles)
    saving.current = true
    lock(true)
    try {
      if (!(await held.send(open))) return
      const { why, again }: Saved = note
        ? await ask('rewrite', { id })
        : await ask('save', { id, facts, draft: { comment, targets, drawn: !!under, strokes, styles } })
      if (why) toast(filled(tr(troubles[why]), { n: most.notes }))
      else {
        if (latest.current.open?.id === id) clear()
        toast(tr(again ? 'noteAgain' : note ? 'noteChanged' : 'noteKept'))
      }
    } catch {
      toast(tr('noteNotKept'))
    } finally {
      saving.current = false
      lock(false)
      focus()
    }
  }
  const failed = () => toast(tr('noteFailed'))
  /** Moves the one that was added last. */
  async function step(by: 'up' | 'down') {
    const ref = open?.targets.map(refOf).findLast(Boolean)
    if (!ref) return
    if (Object.keys(open!.styles).length) return toast(tr('noteStyledStays'))
    const next = await onPage({ do: 'step', ref, by })
    if (!next) return toast(tr(by === 'up' ? 'noteNoOuter' : 'noteNoInner'))
    const now = latest.current.open
    if (now?.id === open!.id) aim(now.targets.map((x) => (refOf(x) === ref ? next : x)))
    focus()
  }

  // ── The pointer ──────────────────────────────────────────────────────────────────────
  async function clicked({ x, y, shift: more }: Press) {
    const spot = { x, y, from: room() }
    const under = await onPage({ do: 'over', ...spot, frame: false })
    const known = under?.note && notes.find((n) => n.id === under.note)
    if (known && !more) return change(known)
    if (tool !== 'select') return open && focus()
    if (open && !more && !aimless && (draft.filled || open.comment.trim())) return focus()
    const target = await onPage({ do: 'pick', ...spot })
    if (!target) return toast(tr(pdf ? 'notePdf' : 'noteNoPick'))
    if (!open || !more || open.note) return start([target])
    const now = latest.current.open
    if (now?.id !== open.id) return
    const at = now.targets.findIndex((t) => refOf(t) === target.ref)
    if (at < 0) add(now.id, [target])
    else if (now.targets.length + now.strokes.length > 1) aim(now.targets.filter((_, i) => i !== at))
    focus()
  }
  async function framed(box: Box, more: boolean) {
    if (box.width < leastPart || box.height < leastPart) return
    const from = room()
    if (open && !open.note && more) {
      const left = Math.min(most.dragged, most.targets - open.targets.length)
      const known = new Set(open.targets.map(refOf))
      const inside = left > 0 ? await onPage({ do: 'inside', box, from, most: left }) : undefined
      const found = inside?.filter((x) => !known.has(x.ref)) ?? []
      if (found.length) add(open.id, found)
      else await addPart(box)
      return focus()
    }
    // The tool for parts adds to what is open already. A mere drag begins anew.
    if (open && !open.note && tool === 'part') return addPart(box).then(focus)
    const part = await onPage({ do: 'part', box, from })
    if (part) start([part])
  }
  async function addPart(box: Box) {
    const part = await onPage({ do: 'part', box, from: room() })
    if (part && open) add(open.id, [part])
  }
  /** The page needs a moment to answer, in which something else may have been added. */
  function add(id: string, more: Target[]) {
    const now = latest.current.open
    if (now?.id === id) aim([...now.targets, ...more])
  }
  async function drew(points: Point[]) {
    if (full && !open) return toast(filled(tr('noteFull'), { n: most.notes }))
    if (open && open.strokes.length >= most.strokes)
      return toast(filled(tr('noteMostStrokes'), { n: most.strokes }))
    const ends = pen.shape === 'free' ? thinned(points, most.points) : [points[0], points[points.length - 1]]
    const placed = await onPage({ do: 'points', points: ends, from: room() })
    if (!placed) return
    const stroke: Stroke = { ...pen, points: placed }
    const now = latest.current.open
    if (now && !now.note) {
      latest.current.change({ strokes: [...now.strokes, stroke] })
      focus()
    } else start([], [stroke])
  }
  async function rubbed({ x, y }: Press) {
    if (!open || open.note) return toast(tr('noteEraseHelp'))
    const found = await onPage({ do: 'touch', x, y, from: room() })
    // The answer counts through what was there when it was asked.
    const now = latest.current.open
    if (!found || now?.targets !== open.targets || now.strokes !== open.strokes) return
    if (found.stroke === undefined && found.target === undefined) return
    if (found.stroke !== undefined)
      draft.change({ strokes: open.strokes.filter((_, i) => i !== found.stroke) })
    else aim(open.targets.filter((_, i) => i !== found.target))
    focus()
  }

  // ── All of them ──────────────────────────────────────────────────────────────────────
  async function hand() {
    if (!notes.length || busy) return
    if (open && draft.filled) {
      toast(tr('noteFinishFirst'))
      return focus()
    }
    setBusy(true)
    const done = await ask('hand', {}).catch(() => undefined)
    setBusy(false)
    const now = latest.current
    if (!done) return failed()
    toast(handedWords(done))
    if (done.to === 'late') return
    if (now.open?.id === open?.id && !now.filled) clear()
    if (done.rest || done.stay) return
    setListed(false)
    setReading(false)
  }
  async function wipe() {
    setClearing(false)
    await ask('clear', {}).then(() => toast(tr('noteCleared')), failed)
  }
  const end = () => void ask('end', {}).catch(() => undefined)
  /** One thing after the other, and writing itself last. */
  function back() {
    if (large) return setLarge(undefined)
    if (clearing) return setClearing(false)
    if (reading && listed) return setReading(false)
    if (listed) return setListed(false)
    if (styling) {
      setStyling(false)
      return focus()
    }
    if (open) return shut()
    end()
  }
  const keyed = useRef<(e: KeyboardEvent) => void>(undefined)
  keyed.current = (e) => {
    if (e.isComposing || e.keyCode === 229) return
    const key = e.key.toLowerCase()
    const own = (work: () => void) => {
      e.preventDefault()
      work()
    }
    if (key === 'escape') return own(back)
    const inField = e.target instanceof HTMLElement && e.target.matches('input:not([type=color]),textarea')
    if (isMod(e)) {
      if (e.altKey) return
      if (e.shiftKey && key === 'e') return own(end)
      if (e.shiftKey && key === 'd') return own(() => void ask('swap', { mode: 'still' }))
      if (key === 'enter' && open) return own(() => void save())
      if (key === 'z' && open && !(inField && (e.target as HTMLInputElement).value))
        return own(() => void (e.shiftKey ? draft.redo() : undo()))
      if (key === 'c' && !open && !inField && !getSelection()?.toString()) return own(() => void hand())
      return
    }
    if (e.altKey || inField) {
      const empty = e.target === field.current && !open?.comment && !open?.note
      if (empty && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown'))
        own(() => void step(e.key === 'ArrowUp' ? 'up' : 'down'))
      return
    }
    if (Object.hasOwn(toolKeys, key) && !e.shiftKey) {
      const next = toolKeys[key as keyof typeof toolKeys]
      return own(() => (pdf && next === 'select' ? toast(tr('notePdf')) : choose(next)))
    }
    if (key === 'l' && !open) return own(() => setListed(!listed))
    const onButton = e.target instanceof Element && e.target.closest('button,.noteList,.noteCard')
    // Without a pointer it is what stands in the middle. The arrow keys go on from there.
    const middle = { x: innerWidth / 2, y: innerHeight / 2, shift: false }
    if (!onButton && key === 'enter' && !open && !listed && tool === 'select')
      return own(() => void clicked(middle))
    if (!onButton && Object.hasOwn(scrolls, e.key))
      own(() => void onPage({ do: 'scroll', by: scrolls[e.key] }))
  }
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      setShift(e.shiftKey)
      keyed.current?.(e)
    }
    const release = (e: KeyboardEvent) => setShift(e.shiftKey)
    window.addEventListener('keydown', press)
    window.addEventListener('keyup', release)
    return () => {
      window.removeEventListener('keydown', press)
      window.removeEventListener('keyup', release)
    }
  }, [])
  return (
    <>
      <Stage
        {...{ tool, pen }}
        frames={tool === 'select' && (!open || aimless || (shift && !open.note)) && !listed}
        dragFrom={dragFrom}
        clicked={(at) => void clicked(at)}
        framed={(a, b, more) => void framed(boxOf(a, b), more)}
        drew={drew}
        rubbed={(at) => void rubbed(at)}
      />
      {listed && (
        <NoteList
          {...{ state, reading, setReading, busy }}
          close={() => setListed(false)}
          show={({ id }) => void onPage({ do: 'show', id }).then((ok) => ok || toast(tr('noteGone')))}
          edit={(note) => void change(note)}
          remove={({ id }) => void ask('remove', { id }).then(() => toast(tr('noteRemoved')), failed)}
          copy={(text) => void ask('copy', { text }).then(() => toast(tr('copied')), failed)}
          open={(to) => void ask('open', { url: to }).catch(failed)}
          enlarge={({ id }) => void ask('pictures', { id }).then(setLarge, failed)}
          hand={() => void hand()}
          clear={() => setClearing(true)}
        />
      )}
      <Toolbar
        {...{ tool, pen, pdf, listed, top, busy }}
        setPen={(next) => {
          setPen(next)
          focus()
        }}
        choose={choose}
        undo={open?.strokes.length && !open.note ? undo : undefined}
        hint={full ? filled(tr('noteFull'), { n: most.notes }) : tr(hints[tool])}
        count={notes.length}
        waiting={waiting.length}
        resume={() => void resume()}
        here={here.length}
        list={() => setListed(!listed)}
        hand={() => void hand()}
        clear={() => setClearing(true)}
        end={end}
      />
      {open && (
        <Composer
          key={open.id}
          {...{
            draft,
            area,
            size: open.note?.facts ?? screen ?? room(),
            field,
            card,
            styling,
            looks,
            refused,
            asking,
            saving: locked,
            compare,
            stood
          }}
          setStyling={setStyling}
          keep={() => {
            setAsked(undefined)
            focus()
          }}
          discard={discard}
          close={shut}
          save={() => void save()}
          remove={() => {
            const { id } = open.note!
            discard()
            void ask('remove', { id }).then(() => toast(tr('noteRemoved')), failed)
          }}
          step={(by) => void step(by)}
        />
      )}
      {clearing && (
        <Sure
          text={filled(tr('noteClearSure'), { n: notes.length })}
          yes={tr('noteClear')}
          go={() => void wipe()}
          leave={() => setClearing(false)}
        />
      )}
      {large && <Lightbox sources={large} close={() => setLarge(undefined)} />}
      <Toast raised={tool === 'draw'} />
    </>
  )
}
