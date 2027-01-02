import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { shaded, type Rect } from '../../../core/looks/stand'
import { ask, aside } from './bridge'
import { dress, type useLook } from '../../settings/useLook'

type Size = { width: number; height: number }
let count = 0
export const Dress = createContext<ReturnType<typeof useLook> | undefined>(undefined)
/**
 * A window of its own over the page, drawn from here. It is as large as what it shows, so that the page beside
 * it can still be pressed.
 */
export function Beside({
  part,
  page,
  at,
  front,
  className,
  label,
  onKey,
  children
}: {
  part: 'bar' | 'pop'
  page: Size
  at: (size: Size) => Rect
  /** The keys go there when it opens. */
  front?: boolean
  className: string
  label: string
  onKey: (e: KeyboardEvent) => void
  children: ReactNode
}) {
  const [root, setRoot] = useState<HTMLElement>()
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size>()
  const look = useContext(Dress)
  const key = useRef(onKey)
  key.current = onKey
  useEffect(() => {
    // By a name of its own, or one that is just closing would be handed out again.
    const window_ = window.open('about:blank', part + '-' + ++count)
    if (!window_) return
    const { document: to } = window_
    to.title = label
    to.documentElement.lang = document.documentElement.lang
    const style = to.createElement('link')
    style.rel = 'stylesheet'
    style.href = new URL('panel.css', location.href).href
    // Without its styles nothing has its size.
    style.onload = () => setRoot(to.body)
    to.head.append(style)
    aside(window_)
    window_.addEventListener('keydown', (e) => key.current(e))
    return () => {
      void ask({ ask: 'place', part, spot: null })
      window_.close()
    }
  }, [])
  useLayoutEffect(() => {
    if (root && look) dress(root.ownerDocument, look.theme, look.reduce)
  }, [root, look])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setSize({ width: el.offsetWidth, height: el.offsetHeight })
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [root])
  const spot = size && at(size)
  const view = spot && shaded(spot, page)
  useEffect(() => {
    if (view) void ask({ ask: 'place', part, spot: view, front })
  }, [JSON.stringify(view)])
  if (!root) return null
  return createPortal(
    <div
      ref={box}
      className={className}
      role={part === 'pop' ? 'dialog' : 'toolbar'}
      aria-label={label}
      style={spot && view ? { left: spot.x - view.x, top: spot.y - view.y } : undefined}
    >
      {children}
    </div>,
    root
  )
}
