import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Bold, Code, Italic, Link, List } from 'lucide-react'
import type { EditorView } from '@codemirror/view'
import { marksAt, type Mark } from '../../core/text/marks'
import { apply } from '../files/marks'
import { tr } from '../i18n'
import { keyLabel } from '../shell/tooltip'

const tools: [Mark, React.ReactNode, string, string?][] = [
  ['bold', <Bold />, 'markBold', keyLabel('b')],
  ['italic', <Italic />, 'markItalic', keyLabel('i')],
  ['code', <Code />, 'markCode'],
  ['bullets', <List />, 'markBullets'],
  ['link', <Link />, 'markLink']
]
/** Appears above chosen words of the next request, and changes how they look. */
export function WritingBar({
  view,
  round
}: {
  view?: EditorView
  /** Changes whenever the choice or its place may have changed. */
  round: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const held = useRef(false)
  const [spot, show] = useState('')
  const [away, dismiss] = useState('')
  const open = !!view && !!spot && spot !== away
  const now = useRef('')
  now.current = open ? spot : ''
  const look = () => {
    if (!view?.dom.isConnected) return
    const { main } = view.state.selection
    const here = view.hasFocus || !!box.current?.contains(document.activeElement)
    const words = !main.empty && !!view.state.sliceDoc(main.from, main.to).trim()
    show(here && words && !held.current && !view.compositionStarted ? main.from + ',' + main.to : '')
    if (main.empty) dismiss('')
  }
  // The focus has arrived only after it has left.
  useEffect(() => {
    const timer = setTimeout(look)
    return () => clearTimeout(timer)
  }, [view, round])
  useEffect(() => {
    if (!view) return
    const down = (e: PointerEvent) => {
      if (e.button) return
      held.current = true
      show('')
    }
    const up = () => {
      if (!held.current) return
      held.current = false
      setTimeout(look)
    }
    // Everything else this key may mean comes first.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented || e.cancelBubble || !now.current) return
      e.stopPropagation()
      dismiss(now.current)
    }
    const at = view.contentDOM
    at.addEventListener('keydown', key)
    at.addEventListener('pointerdown', down)
    view.scrollDOM.addEventListener('scroll', look, { passive: true })
    for (const type of ['pointerup', 'pointercancel', 'dragend']) window.addEventListener(type, up)
    return () => {
      at.removeEventListener('keydown', key)
      at.removeEventListener('pointerdown', down)
      view.scrollDOM.removeEventListener('scroll', look)
      for (const type of ['pointerup', 'pointercancel', 'dragend']) window.removeEventListener(type, up)
    }
  }, [view])
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !open) return
    const { from } = view.state.selection.main
    const area = view.scrollDOM.getBoundingClientRect()
    const edge = (el.offsetParent as HTMLElement).getBoundingClientRect()
    const start = view.coordsAtPos(Math.max(from, view.viewport.from), 1)
    const top = Math.max(area.top, start?.top ?? area.top) - el.offsetHeight - 6
    const left = (start?.left ?? area.left) - edge.left - 12
    el.style.top = top - edge.top + 'px'
    el.style.left = Math.max(8, Math.min(edge.width - el.offsetWidth - 8, left)) + 'px'
  })
  if (!open) return null
  const { from, to } = view.state.selection.main
  const set = marksAt(view.state.doc.toString(), from, to)
  return (
    <div
      ref={box}
      className="pickBar writingBar"
      role="toolbar"
      aria-label={tr('marks')}
      // The choice stays while a button is pressed.
      onMouseDown={(e) => e.preventDefault()}
      onBlur={() => setTimeout(look)}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        e.stopPropagation()
        dismiss(spot)
        view.focus()
      }}
    >
      {tools.map(([mark, icon, name, keys]) => (
        <button
          key={mark}
          data-id={'write-' + mark}
          title={tr(name)}
          data-keys={keys}
          aria-pressed={set.includes(mark)}
          onClick={() => apply(view, mark)}
        >
          {icon}
        </button>
      ))}
    </div>
  )
}
