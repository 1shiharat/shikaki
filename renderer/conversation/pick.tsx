import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Run } from '../../shared/model'
import { quoted } from '../../core/text/remarks'
import { tr } from '../i18n'
import { toast } from '../shell/toast'
import { PickTools } from './pickTools'
import { addRemark, mostRemarks, placeOf, useRemarks } from './remarks'

type Picked = { message: number; text: string; range: Range }
/** Marks words without touching the page, so that nothing the answer consists of has to be drawn again. */
function paint(name: 'picked' | 'remarked', ranges: Range[]) {
  if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges))
  else CSS.highlights.delete(name)
}
/** Something chosen in one finished answer, and nothing that reaches beyond it. */
function chosen(log: HTMLElement): Picked | undefined {
  const selection = getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  const body = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest('.entryBody')
  const from = body(range.startContainer)
  const entry = from?.closest<HTMLElement>('.assistant.entry')
  if (!entry || entry.dataset.live === 'true' || !log.contains(entry)) return
  const text = selection.toString().trim()
  const bare = (words: string) => words.replace(/\s+/g, '')
  // Choosing a whole paragraph ends at the very beginning of what follows, without a word of it.
  if (body(range.endContainer) !== from && !bare(from!.textContent).includes(bare(text))) return
  return text ? { message: Number(entry.dataset.message), text, range: range.cloneRange() } : undefined
}
/** Appears above words chosen in an answer: quote them, say something about them, or have them done. */
export function Pick({
  sid,
  log,
  write,
  run,
  runs
}: {
  sid: number
  log: RefObject<HTMLElement | null>
  write: (change: (old: string) => string) => void
  run: Run
  /** Whether the words can be sent as they are. */
  runs: boolean
}) {
  const [picked, pick] = useState<Picked>()
  const [noting, setNoting] = useState(false)
  const [, moved] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const held = useRef(false)
  const busy = useRef(false)
  busy.current = noting
  const remarks = useRemarks(sid)
  const close = () => {
    pick(undefined)
    setNoting(false)
  }
  useEffect(() => {
    const look = () => {
      const area = log.current
      if (area && !held.current && !busy.current) pick(chosen(area))
    }
    const down = (e: PointerEvent) => {
      if (e.button || box.current?.contains(e.target as Node)) return
      held.current = true
      close()
    }
    const up = () => {
      held.current = false
      // The choice changes only after the button is let go, for example when it ends by a click.
      setTimeout(look)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || !box.current) return
      e.stopPropagation()
      e.preventDefault()
      getSelection()?.empty()
      close()
    }
    const shift = () => box.current && moved((n) => n + 1)
    const area = log.current
    document.addEventListener('selectionchange', look)
    document.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    document.addEventListener('keydown', key, true)
    area?.addEventListener('scroll', shift, { passive: true })
    window.addEventListener('resize', shift)
    return () => {
      document.removeEventListener('selectionchange', look)
      document.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      document.removeEventListener('keydown', key, true)
      area?.removeEventListener('scroll', shift)
      window.removeEventListener('resize', shift)
    }
  }, [])
  // While something is written about them, the words stay marked although the choice itself is gone.
  useEffect(() => {
    paint('picked', noting && picked ? [picked.range] : [])
    return () => paint('picked', [])
  }, [noting, picked])
  useEffect(() => {
    paint(
      'remarked',
      remarks.flatMap((x) => placeOf(sid, x) ?? [])
    )
  })
  useEffect(() => () => paint('remarked', []), [])
  useLayoutEffect(() => {
    const el = box.current
    const area = log.current
    if (!el || !area || !picked) return
    const spots = [...picked.range.getClientRects()].filter((x) => x.width > 0)
    const edge = area.getBoundingClientRect()
    const first = spots[0]
    const last = spots.at(-1)
    if (!first || !last || last.bottom < edge.top || first.top > edge.bottom) {
      el.style.visibility = 'hidden'
      return
    }
    const above = first.top - el.offsetHeight - 8
    const top = above > edge.top + 4 ? above : Math.min(last.bottom + 8, edge.bottom - el.offsetHeight - 8)
    const middle = above > edge.top + 4 ? first.left + first.width / 2 : last.left + last.width / 2
    const left = Math.min(
      edge.right - el.offsetWidth - 12,
      Math.max(edge.left + 12, middle - el.offsetWidth / 2)
    )
    el.style.visibility = ''
    el.style.top = top - edge.top + 'px'
    el.style.left = left - edge.left + 'px'
  })
  if (!picked) return null
  const done = () => {
    getSelection()?.empty()
    close()
    document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
  }
  function quote() {
    write((old) => (old.trim() ? old.replace(/\s*$/, '\n\n') : '') + quoted(picked!.text) + '\n\n')
    done()
  }
  function keep(note: string) {
    if (remarks.length >= mostRemarks) return void toast(tr('remarksFull'))
    addRemark(sid, picked!.message, picked!.range, picked!.text, note)
    done()
  }
  return (
    <div
      ref={box}
      className="pickBar"
      role="toolbar"
      aria-label={tr('pickedWords')}
      data-noting={noting}
      // The choice stays while a button is pressed.
      onMouseDown={(e) => !(e.target instanceof HTMLTextAreaElement) && e.preventDefault()}
    >
      <PickTools
        {...{ noting, setNoting, quote, keep }}
        ask={
          runs
            ? () => {
                void run('send', { sid, body: picked.text, interrupt: false, files: [] })
                done()
              }
            : undefined
        }
      />
    </div>
  )
}
