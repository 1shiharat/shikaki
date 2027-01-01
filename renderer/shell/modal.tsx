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
  id,
  children
}: {
  title: string
  close: () => void
  busy?: boolean
  wide?: boolean
  id?: string
  children: ReactNode
}) {
  const box = useRef<HTMLDialogElement>(null)
  const pressed = useRef(false)
  // Text typed into a form must not vanish because a click landed beside the box.
  const typed = useRef(false)
  const leave = async () => {
    if (busy) return
    if (typed.current && !(await verify(tr('leaveTyped'), true, tr('leaveIt'), tr('keepWriting'), true)))
      return
    close()
  }
  useEffect(() => {
    const from = document.activeElement
    box.current?.showModal()
    // The browser would pick the close button. The first thing to fill in is what people came for.
    const field = box.current?.querySelector<HTMLElement>(
      '.modalBox > :not(header) :is(textarea, select, input:not([type="checkbox"], [type="radio"], [type="file"], [type="search"])):enabled'
    )
    ;(field ?? box.current)?.focus()
    return () => {
      if (from instanceof HTMLElement && from.isConnected) from.focus()
    }
  }, [])
  return createPortal(
    <dialog
      ref={box}
      tabIndex={-1}
      className={'modal' + (wide ? ' wide' : '')}
      aria-label={title}
      data-id={id}
      onCancel={(e) => {
        e.preventDefault()
        void leave()
      }}
      onInput={(e) => {
        const box = e.target
        if (
          box instanceof HTMLTextAreaElement ||
          (box instanceof HTMLInputElement && ['text', 'password', 'email', 'url'].includes(box.type))
        )
          typed.current = !!box.form && !!box.value
      }}
      onPointerDown={(e) => {
        pressed.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        // Releasing a text selection outside the box must not close it.
        if (e.target === e.currentTarget && pressed.current) void leave()
      }}
    >
      <div className="modalBox">
        <header>
          <h2>{title}</h2>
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
