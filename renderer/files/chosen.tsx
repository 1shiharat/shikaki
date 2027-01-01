import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Decoration, EditorView, type DecorationSet } from '@uiw/react-codemirror'
import { StateEffect, StateField, type Text } from '@codemirror/state'
import type { Remark } from '../../core/text/remarks'
import { fenced } from '../../core/text/terminal'
import { linesOf } from '../../core/text/remarks'
import { tr } from '../i18n'
import { PickTools } from '../conversation/pickTools'
import { addFileRemark, mostRemarks, readRemarks, useRemarks } from '../conversation/remarks'
import { toast } from '../shell/toast'

const remarked = StateEffect.define<Remark[]>()
const line = Decoration.mark({ class: 'cm-remarked' })
/** Where the words of a remark stand now. They are looked for near their line first, then anywhere. */
function find(doc: Text, { quote, from = 1 }: Remark) {
  const text = doc.toString()
  const near = doc.line(Math.max(1, Math.min(from, doc.lines))).from
  let at = text.indexOf(quote, Math.max(0, near - 2000))
  if (at < 0) at = text.indexOf(quote)
  return at < 0 ? undefined : { from: at, to: at + quote.length }
}
/** Marks what something was said about, for as long as it waits to be sent. */
const remarkedLines = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes)
    for (const effect of transaction.effects)
      if (effect.is(remarked))
        next = Decoration.set(
          effect.value.flatMap((x) => {
            const at = find(transaction.state.doc, x)
            return at ? line.range(at.from, at.to) : []
          }),
          true
        )
    return next
  },
  provide: (field) => EditorView.decorations.from(field)
})
/** Tells when the choice or its place has changed, and keeps still while the mouse is still choosing. */
export function choosing(tell: (held: boolean) => void) {
  let held = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const soon = (wait = 40) => {
    clearTimeout(timer)
    timer = setTimeout(() => tell(held), wait)
  }
  return [
    remarkedLines,
    EditorView.updateListener.of((x) => {
      if (x.selectionSet || x.docChanged || x.geometryChanged || x.viewportChanged) soon()
    }),
    EditorView.domEventHandlers({
      mousedown: (e) => {
        if (e.button) return
        held = true
        const up = () => {
          held = false
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', up)
          soon(0)
        }
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
      },
      scroll: () => soon(0)
    })
  ]
}
type Chosen = { text: string; from: number; to: number }
/** Something that was chosen with more than a step of the cursor, with the lines it stands in. */
function chosenIn(view: EditorView): Chosen | undefined {
  const { from, to } = view.state.selection.main
  const text = view.state.sliceDoc(from, Math.min(to, from + 20000)).trim()
  if (!text) return
  const { doc } = view.state
  const lead = view.state.sliceDoc(from, Math.min(to, from + 20000)).search(/\S/)
  // Whole lines end at the beginning of the next one, which is not meant.
  const last = doc.lineAt(to)
  return {
    text,
    from: doc.lineAt(from + Math.max(0, lead)).number,
    to: Math.max(doc.lineAt(from).number, last.from === to && to > from ? last.number - 1 : last.number)
  }
}
/** Appears beside what is chosen in a file: put it into the prompt, or say what should change there. */
export function ChosenBar({
  view,
  round,
  sid,
  name,
  annotate
}: {
  view: EditorView
  /** Changes whenever the choice or the place of it may have changed. */
  round: number
  sid: number
  name: string
  annotate: (text: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [noting, setNoting] = useState(false)
  const [away, dismiss] = useState('')
  const remarks = useRemarks(sid)
  const own = remarks.filter((x) => x.file === name)
  const key = own.map((x) => x.id).join()
  useEffect(() => {
    view.dispatch({ effects: remarked.of(own) })
  }, [view, key])
  const { main } = view.state.selection
  const spot = main.from + ',' + main.to
  const chosen = main.empty || away === spot ? undefined : chosenIn(view)
  useEffect(() => {
    if (!chosen) setNoting(false)
  }, [!chosen])
  useLayoutEffect(() => {
    const el = box.current
    const area = view.scrollDOM.getBoundingClientRect()
    if (!el || !chosen) return
    const start = view.coordsAtPos(main.from, 1)
    const end = view.coordsAtPos(main.to, -1)
    const top = start && start.top >= area.top ? start.top : undefined
    const bottom = end && end.bottom <= area.bottom ? end.bottom : undefined
    const above = top !== undefined && top - el.offsetHeight - 8 > area.top + 4
    if (!above && bottom === undefined && top === undefined && (start || end)) {
      el.style.visibility = 'hidden'
      return
    }
    const y = above
      ? top - el.offsetHeight - 8
      : bottom !== undefined
        ? Math.min(bottom + 8, area.bottom - el.offsetHeight - 8)
        : area.bottom - el.offsetHeight - 12
    const x = above ? (start?.left ?? area.left) : (end?.left ?? area.left)
    el.style.visibility = ''
    // A search field above the text moves the text down, and not the place it is measured from.
    const origin = el.offsetParent!.getBoundingClientRect()
    el.style.top = y - origin.top + 'px'
    el.style.left =
      Math.max(10, Math.min(area.width - el.offsetWidth - 14, x - origin.left - el.offsetWidth / 3)) + 'px'
  })
  if (!chosen) return null
  const done = () => {
    setNoting(false)
    dismiss(spot)
  }
  return (
    <div
      ref={box}
      className="pickBar"
      role="toolbar"
      aria-label={tr('pickedWords')}
      data-noting={noting}
      data-round={round}
      onMouseDown={(e) => !(e.target instanceof HTMLTextAreaElement) && e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        e.stopPropagation()
        done()
        view.focus()
      }}
    >
      <PickTools
        {...{ noting, setNoting }}
        quote={() => {
          annotate(name + linesOf(chosen) + '\n' + fenced(chosen.text))
          done()
        }}
        keep={(note) => {
          if (readRemarks(sid).length >= mostRemarks) return void toast(tr('remarksFull'))
          addFileRemark(sid, { file: name, from: chosen.from, to: chosen.to }, chosen.text, note)
          done()
          document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
        }}
      />
    </div>
  )
}
