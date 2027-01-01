import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Something to read beside the conversation, over the right part of the window. A click outside keeps it. */
export function Sheet({
  label,
  id,
  close,
  onKeyDown,
  children
}: {
  label: string
  id: string
  close: () => void
  onKeyDown?: (e: KeyboardEvent) => void
  children: ReactNode
}) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const from = document.activeElement
    box.current?.showModal()
    return () => {
      if (from instanceof HTMLElement && from.isConnected) from.focus()
    }
  }, [])
  return createPortal(
    <dialog
      ref={box}
      className="agentSheet"
      data-id={id}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={onKeyDown}
    >
      {children}
    </dialog>,
    document.body
  )
}
