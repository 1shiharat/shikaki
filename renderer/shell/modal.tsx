import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { tr } from '../i18n'
import { verify } from './controls'

/**
 * A dialog that is open while mounted. Escape, the backdrop and the button all close it.
 * It lives in the body, so the styles of the bar or list that opened it do not reach inside.
 */
export function Modal({
  title,
  close,
  busy,
  wide,
  large,
  aside,
  kept,
  held,
  id,
  children
}: {
  title: string
  close: () => void
  busy?: boolean
  wide?: boolean
  /** For work that needs room on both sides. */
  large?: boolean
  /** Stands beside the title. */
  aside?: ReactNode
  /** What was typed is safe by now, so closing asks nothing. */
  kept?: boolean
  /** Something is under way that a click beside the box must not end. */
  held?: boolean
  id?: string
  children: ReactNode
}) {
  const box = useRef<HTMLDialogElement>(null)
  const pressed = useRef(false)
  // Text typed into a form must not vanish because a click landed beside the box.
  const typed = useRef(false)
  // Fields that are saved by themselves. What they held is safe once they leave the page.
  const loose = useRef(new Set<HTMLInputElement>())
  const leave = async () => {
    if (busy) return
    if (
      ((!kept && typed.current) || [...loose.current].some((x) => x.isConnected && x.value)) &&
      !(await verify(tr('leaveTyped'), true, tr('leaveIt'), tr('keepWriting'), true))
    )
      return
    close()
  }
  useEffect(() => {
    const from = document.activeElement
    box.current?.showModal()
    // The browser would pick the close button. The first thing to fill in is what people came for.
    const fields = box.current?.querySelectorAll<HTMLElement>(
      '.modalBox > :not(header) :is(textarea, select, input:not([type="checkbox"], [type="radio"], [type="file"], [type="search"])):enabled'
    )
    const field = [...(fields ?? [])].find((x) => !x.closest('[inert]'))
    ;(field ?? box.current)?.focus()
    return () => {
      if (from instanceof HTMLElement && from.isConnected) from.focus()
    }
  }, [])
  return createPortal(
    <dialog
      ref={box}
      tabIndex={-1}
      className={'modal' + (wide ? ' wide' : large ? ' large' : '')}
      aria-label={title}
      data-id={id}
      onCancel={(e) => {
        e.preventDefault()
        // Another window on top of this one closes alone.
        if (e.target === e.currentTarget) void leave()
      }}
      onInput={(e) => {
        const box = e.target
        if (box instanceof HTMLInputElement && box.matches('[form], [data-loose]')) loose.current.add(box)
        else if (
          box instanceof HTMLTextAreaElement ||
          (box instanceof HTMLInputElement && ['text', 'password', 'email', 'url'].includes(box.type))
        )
          typed.current = !!box.form && !!box.value
      }}
      onMouseDown={(e) => {
        // The button to end it keeps the focus.
        if (held && e.target === e.currentTarget) e.preventDefault()
      }}
      onPointerDown={(e) => {
        pressed.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        // Releasing a text selection outside the box must not close it.
        if (!held && e.target === e.currentTarget && pressed.current) void leave()
      }}
    >
      <div className="modalBox">
        <header>
          <h2>{title}</h2>
          {aside}
          <button className="iconButton" title={tr('close')} disabled={busy} onClick={leave}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>,
    document.body
  )
}
