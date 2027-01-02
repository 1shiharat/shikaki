import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Check } from 'lucide-react'

export type Item =
  | {
      id: string
      label: string
      hint?: string
      on?: boolean
      disabled?: boolean
      icon?: ReactNode
      press: () => void
    }
  | '-'
/** A short list below the button it was opened with. Arrows lead through it. */
export function Menu({ list, from, close }: { list: Item[]; from: HTMLElement; close: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current!
    el.showPopover()
    const at = from.getBoundingClientRect()
    const { width, height } = el.getBoundingClientRect()
    const below = at.bottom + 4 + height < innerHeight - 8
    el.style.left = Math.max(8, Math.min(innerWidth - width - 14, at.right - width)) + 'px'
    el.style.top = (below ? at.bottom + 4 : Math.max(8, at.top - 4 - height)) + 'px'
    ;(el.querySelector<HTMLElement>('[aria-checked=true]') ?? el.querySelector('button'))?.focus()
    return () => from.focus()
  }, [])
  return (
    <div
      ref={box}
      popover="auto"
      className="menu"
      role="menu"
      onToggle={(e) => e.newState === 'closed' && close()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.stopPropagation()
        const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
        if (!by) return
        e.preventDefault()
        const all = [...box.current!.querySelectorAll<HTMLElement>('button:enabled')]
        all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length]?.focus()
      }}
    >
      {list.map((x, i) =>
        x === '-' ? (
          <hr key={i} />
        ) : (
          <button
            key={x.id}
            type="button"
            role={x.on === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={x.on}
            data-id={x.id}
            disabled={x.disabled}
            onClick={() => {
              x.press()
              close()
            }}
          >
            <span className="tick">{x.on ? <Check /> : x.icon}</span>
            <span>{x.label}</span>
            {x.hint && <small>{x.hint}</small>}
          </button>
        )
      )}
    </div>
  )
}
