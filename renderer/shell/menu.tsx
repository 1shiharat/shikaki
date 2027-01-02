import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'

export type MenuItem =
  | '-'
  | {
      label: string
      id?: string
      icon?: ReactNode
      hint?: string
      /** A second line for choices whose name alone does not say what follows. */
      detail?: string
      checked?: boolean
      disabled?: boolean
      danger?: boolean
      /** Marks a choice that takes a safeguard away. */
      caution?: boolean
      run: () => void
    }
type Request = { items: MenuItem[]; x: number; y: number; top?: number; right?: number; from: Element | null }
let show: ((request: Request) => void) | undefined

/**
 * Open the shared menu below a button, or at the pointer for a context menu.
 * A React event forgets its element once the handler returns, so a menu that has to wait for data
 * passes the element itself.
 */
export function openMenu(
  source: React.MouseEvent | React.KeyboardEvent | Element | { x: number; y: number },
  items: (MenuItem | false | undefined)[]
) {
  const list = items.filter((x): x is MenuItem => !!x)
  const shown = list.filter((x, i) => x !== '-' || (i > 0 && i < list.length - 1 && list[i - 1] !== '-'))
  // An empty box would only look broken.
  if (!shown.length) return
  // Pages are drawn outside this document, so a menu for one of them only knows where it belongs.
  if (!(source instanceof Element) && 'x' in source)
    return show?.({ items: shown, from: null, x: source.x, y: source.y })
  const event = source instanceof Element ? undefined : source
  event?.preventDefault()
  event?.stopPropagation()
  const target = source instanceof Element ? source : source.currentTarget
  const box = target.getBoundingClientRect()
  const at = event?.type === 'contextmenu' && 'clientX' in event ? event : undefined
  show?.({
    items: shown,
    from: target,
    ...(at && (at.clientX || at.clientY)
      ? { x: at.clientX, y: at.clientY }
      : { x: box.left, y: box.bottom + 4, top: box.top - 4, right: box.right })
  })
}
export function MenuHost() {
  const [request, set] = useState<Request>()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    show = set
    return () => {
      show = undefined
    }
  }, [])
  useLayoutEffect(() => {
    const menu = box.current
    if (!menu || !request) return
    if (!menu.matches(':popover-open')) menu.showPopover()
    const { width, height } = menu.getBoundingClientRect()
    let left = request.x
    // Align to the right edge of the button when the menu would leave the window.
    if (left + width > innerWidth - 8) left = (request.right ?? innerWidth - 8) - width
    menu.style.left = Math.max(8, Math.min(left, innerWidth - width - 8)) + 'px'
    // Near the lower edge a menu opens upwards, so that it never covers the button it came from.
    const above =
      request.top !== undefined && request.y + height > innerHeight - 8 && request.top > height + 8
    menu.style.top =
      Math.max(8, Math.min(above ? request.top! - height : request.y, innerHeight - height - 8)) + 'px'
    const first =
      menu.querySelector<HTMLButtonElement>('button[aria-checked=true]:not(:disabled)') ??
      menu.querySelector<HTMLButtonElement>('button:not(:disabled)')
    first?.focus()
  }, [request])
  // An automatic popover would close again when the right mouse button is released.
  useEffect(() => {
    const menu = box.current
    if (!menu || !request) return
    const hide = () => {
      if (!menu.matches(':popover-open')) return
      const inside = menu.contains(document.activeElement)
      menu.hidePopover()
      if (inside && request.from instanceof HTMLElement && request.from.isConnected) request.from.focus()
    }
    const outside = (e: Event) => {
      if (!(e.target instanceof Node) || !menu.contains(e.target)) hide()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Tab') return
      if (!menu.matches(':popover-open')) return
      e.preventDefault()
      e.stopPropagation()
      hide()
    }
    addEventListener('pointerdown', outside, true)
    addEventListener('wheel', outside, { capture: true, passive: true })
    addEventListener('keydown', escape, true)
    addEventListener('blur', hide)
    addEventListener('resize', hide)
    return () => {
      removeEventListener('pointerdown', outside, true)
      removeEventListener('wheel', outside, true)
      removeEventListener('keydown', escape, true)
      removeEventListener('blur', hide)
      removeEventListener('resize', hide)
    }
  }, [request])
  // While a window is open, everything outside of it ignores clicks, so its menus open inside.
  const inside = request?.from?.closest('dialog:modal')
  const menu = (
    <div
      ref={box}
      popover="manual"
      className="menu"
      role="menu"
      onKeyDown={(e) => {
        const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
        if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey) {
          // Typing jumps to the next entry that starts with the letter, like a native menu.
          const from = buttons.indexOf(document.activeElement as HTMLButtonElement) + 1
          const ordered = [...buttons.slice(from), ...buttons.slice(0, from)]
          ordered.find((x) => x.textContent?.trim().toLowerCase().startsWith(e.key.toLowerCase()))?.focus()
          return
        }
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const next =
          e.key === 'ArrowDown'
            ? (at + 1) % buttons.length
            : e.key === 'ArrowUp'
              ? (at - 1 + buttons.length) % buttons.length
              : e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? buttons.length - 1
                  : -1
        if (next < 0) return
        e.preventDefault()
        buttons[next]?.focus()
      }}
    >
      {request?.items.map((item, i) =>
        item === '-' ? (
          <hr key={i} />
        ) : (
          <button
            key={i}
            role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.checked}
            data-id={item.id}
            disabled={item.disabled}
            className={item.danger ? 'danger' : item.caution ? 'caution' : ''}
            onClick={() => {
              box.current?.hidePopover()
              if (request.from instanceof HTMLElement && request.from.isConnected) request.from.focus()
              item.run()
            }}
          >
            <span className="menuIcon">{item.checked ? <Check /> : item.icon}</span>
            {item.detail ? (
              <span className="menuText">
                {item.label}
                <small>{item.detail}</small>
              </span>
            ) : (
              <span className="clip">{item.label}</span>
            )}
            {item.hint && <kbd>{item.hint}</kbd>}
          </button>
        )
      )}
    </div>
  )
  return inside ? createPortal(menu, inside) : menu
}
