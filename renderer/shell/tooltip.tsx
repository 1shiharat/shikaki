import { useEffect, useRef } from 'react'

const mac = navigator.platform.startsWith('Mac')
/** Shortcut as the person's keyboard shows it. */
/** The key browsers use for the history. */
export const pastKey = mac ? 'y' : 'h'
export const altKey = mac ? '⌥' : 'Alt+'
export const keyLabel = (key?: string, shift?: boolean) =>
  key
    ? (shift ? (mac ? '⇧' : 'Shift+') : '') +
      (mac ? '⌘' : 'Ctrl+') +
      (key === 'Tab' ? '⇥' : key.toUpperCase())
    : ''
/**
 * Draws every `title` in the product's own style, with the shortcut from `data-keys`.
 * The attribute is only taken away while the tip is visible, so tests and screen readers keep it.
 */
export function TooltipHost() {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const tip = box.current!
    let owner: HTMLElement | undefined,
      text = '',
      timer = 0,
      last = 0
    function hide() {
      clearTimeout(timer)
      if (!owner) return
      if (owner.dataset.tip === undefined) owner = undefined
      else {
        if (!owner.title) owner.title = text
        delete owner.dataset.tip
        owner = undefined
        last = performance.now()
      }
      if (tip.matches(':popover-open')) tip.hidePopover()
    }
    function show(target: HTMLElement) {
      if (!target.isConnected || !target.title || document.querySelector('.menu:popover-open')) return
      text = target.title
      target.dataset.tip = ''
      // The name must survive while the attribute is away.
      if (!target.hasAttribute('aria-label') && !target.textContent?.trim())
        target.setAttribute('aria-label', text)
      target.removeAttribute('title')
      tip.replaceChildren(text)
      if (target.dataset.keys) {
        const keys = document.createElement('kbd')
        keys.textContent = target.dataset.keys
        tip.append(keys)
      }
      tip.showPopover()
      const at = target.getBoundingClientRect(),
        size = tip.getBoundingClientRect()
      // A web page is drawn above everything else, so a tip must not end up behind it.
      const hidden = [...document.querySelectorAll('.browserSurface[data-live=true]')].some((el) => {
        const page = el.getBoundingClientRect()
        return (
          at.right > page.left &&
          at.left < page.right &&
          at.bottom + size.height + 6 > page.top &&
          at.bottom < page.bottom
        )
      })
      const below = !hidden && at.bottom + size.height + 12 < innerHeight
      tip.dataset.side = below ? 'below' : 'above'
      tip.style.top = (below ? at.bottom + 6 : at.top - size.height - 6) + 'px'
      tip.style.left =
        Math.max(6, Math.min(innerWidth - size.width - 6, at.left + at.width / 2 - size.width / 2)) + 'px'
    }
    function enter(target: EventTarget | null, now = false) {
      const next = target instanceof Element ? target.closest<HTMLElement>('[title],[data-tip]') : null
      if (next === owner) return
      hide()
      if (!next || !next.title) return
      owner = next
      // Moving along a toolbar shows the next tip at once.
      timer = window.setTimeout(() => show(next), now || performance.now() - last < 250 ? 40 : 300)
    }
    const over = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') enter(e.target)
    }
    const focus = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.matches('button:focus-visible')) enter(e.target)
    }
    const key = (e: KeyboardEvent) => {
      if (!['Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) hide()
    }
    document.addEventListener('pointerover', over)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', hide)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('keydown', key, true)
    document.addEventListener('scroll', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      hide()
      document.removeEventListener('pointerover', over)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('focusout', hide)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('keydown', key, true)
      document.removeEventListener('scroll', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])
  return <div ref={box} className="tip" popover="manual" role="tooltip" />
}
