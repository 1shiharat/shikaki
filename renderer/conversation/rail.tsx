import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { Heading } from '../../shared/ipc'
import { plainLine, thinned } from '../../core/text/outline'
import { locale, tr } from '../i18n'

const most = 44
/** One mark for each thing the person said, along the edge of a long conversation. */
export function Rail({
  sid,
  log,
  last,
  busy,
  go
}: {
  sid: number
  log: RefObject<HTMLElement | null>
  /** The newest request. The marks are fetched anew when there is another. */
  last: number | undefined
  busy: boolean
  go: (message: number) => void
}) {
  const [list, setList] = useState<Heading[]>([])
  const [now, setNow] = useState(0)
  const [shown, show] = useState<number>()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    void window.shikaki.call('outline', { sid }).then(
      (items) => live && setList(items.toReversed()),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [sid, last, busy])
  useEffect(() => {
    const area = log.current
    if (!area) return
    let frame = 0
    const look = () => {
      frame = 0
      const line = area.getBoundingClientRect().top + area.clientHeight * 0.35
      let found = 0
      for (const el of area.querySelectorAll<HTMLElement>('.user.entry')) {
        if (found && el.getBoundingClientRect().top > line) break
        found = Number(el.dataset.message)
      }
      // Short exchanges at the very end never reach the line, so the end itself decides there.
      const end = area.scrollHeight - area.scrollTop - area.clientHeight < 40
      setNow(
        end ? Number([...area.querySelectorAll<HTMLElement>('.user.entry')].at(-1)?.dataset.message) : found
      )
    }
    const soon = () => {
      frame ||= requestAnimationFrame(look)
    }
    soon()
    area.addEventListener('scroll', soon, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      area.removeEventListener('scroll', soon)
    }
  }, [sid, list])
  const marks = useMemo(() => thinned(list, now, most), [list, now])
  if (list.length < 3) return null
  const open = marks.find((x) => x.id === shown)
  // The card keeps within the marks: the first hangs down from its mark, the last stands on it.
  const at = open ? ((marks.indexOf(open) + 0.5) / marks.length) * 100 : 0
  const focus = (at: number) =>
    box.current?.querySelectorAll<HTMLButtonElement>('button')[(at + marks.length) % marks.length]?.focus()
  return (
    <div
      className="rail"
      ref={box}
      role="toolbar"
      aria-orientation="vertical"
      aria-label={tr('outline')}
      onPointerLeave={() => show(undefined)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && show(undefined)}
      onKeyDown={(e) => {
        const at = marks.findIndex((x) => x.id === shown)
        const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: marks.length - 1 }[e.key]
        if (e.key === 'Escape' && shown) {
          e.stopPropagation()
          return show(undefined)
        }
        if (to === undefined) return
        e.preventDefault()
        focus(to)
      }}
    >
      {marks.map((x) => (
        <button
          key={x.id}
          tabIndex={x.id === (marks.some((y) => y.id === now) ? now : marks.at(-1)!.id) ? 0 : -1}
          aria-label={plainLine(x.label)}
          aria-current={x.id === now || undefined}
          onPointerEnter={() => show(x.id)}
          onFocus={() => show(x.id)}
          onClick={() => go(x.id)}
        >
          <i />
        </button>
      ))}
      {open && (
        <div
          className="railCard"
          key="card"
          aria-hidden="true"
          style={{ top: at + '%', translate: '0 -' + at + '%' }}
        >
          <b>{plainLine(open.label)}</b>
          {open.reply && <p>{plainLine(open.reply)}</p>}
          <time>
            {new Date(open.created).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}
          </time>
        </div>
      )}
    </div>
  )
}
