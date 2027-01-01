import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Check, Info, X } from 'lucide-react'
import { tr } from '../i18n'

type Kind = 'info' | 'done' | 'error'
type Toast = {
  id: number
  text: string
  kind: Kind
  leaving?: boolean
  action?: { label: string; run: () => void }
}
let push: ((toast: Toast) => void) | undefined
let sequence = 0
/** Errors stay until someone closes them. Everything else leaves by itself. */
export function toast(text: string, options: { kind?: Kind; action?: Toast['action'] } = {}) {
  push?.({ id: ++sequence, text, kind: options.kind || 'info', action: options.action })
}
const life = { info: 3600, done: 3000, error: 0 }
const icons = { info: Info, done: Check, error: AlertTriangle }
export function ToastHost() {
  const [list, set] = useState<Toast[]>([])
  useEffect(() => {
    push = (next) =>
      set((old) => [...old.filter((x) => x.text !== next.text || x.kind !== next.kind), next].slice(-4))
    return () => {
      push = undefined
    }
  }, [])
  const [host] = useState(() => {
    const el = document.createElement('div')
    el.className = 'toasts'
    el.popover = 'manual'
    return el
  })
  const newest = list.at(-1)?.id
  // While a window is open, everything outside it ignores clicks. So the messages move into the
  // window, where they can still be read and closed, and leave again before it disappears.
  useLayoutEffect(() => {
    const place = () => {
      const target =
        (newest &&
          (document.activeElement?.closest('dialog:modal') ??
            [...document.querySelectorAll('dialog:modal')].at(-1))) ||
        document.body
      if (host.parentElement !== target || !host.isConnected) target.append(host)
      const open = host.matches(':popover-open')
      if (newest && !open) host.showPopover()
      if (!newest && open) host.hidePopover()
    }
    place()
    if (!newest) return
    const watch = new MutationObserver(place)
    watch.observe(document.body, { childList: true, subtree: true, attributeFilter: ['open'] })
    return () => watch.disconnect()
  }, [host, newest])
  useEffect(() => () => host.remove(), [host])
  const close = (id: number) => set((old) => old.map((x) => (x.id === id ? { ...x, leaving: true } : x)))
  return createPortal(
    list.map((x) => (
      <Item
        key={x.id}
        item={x}
        close={() => close(x.id)}
        gone={() => set((old) => old.filter((y) => y.id !== x.id))}
      />
    )),
    host
  )
}
function Item({ item, close, gone }: { item: Toast; close: () => void; gone: () => void }) {
  const [held, hold] = useState(false)
  const Icon = icons[item.kind]
  const latest = useRef({ close, gone })
  latest.current = { close, gone }
  useEffect(() => {
    const wait = item.action ? 7000 : life[item.kind]
    if (!wait || held || item.leaving) return
    const timer = setTimeout(() => latest.current.close(), wait)
    return () => clearTimeout(timer)
  }, [held, item])
  useEffect(() => {
    if (!item.leaving) return
    // Not tied to the animation event, which never fires while motion is reduced.
    const timer = setTimeout(() => latest.current.gone(), 180)
    return () => clearTimeout(timer)
  }, [item.leaving])
  return (
    <div
      className="toast"
      data-kind={item.kind}
      data-leaving={item.leaving}
      role={item.kind === 'error' ? 'alert' : 'status'}
      onPointerEnter={() => hold(true)}
      onPointerLeave={() => hold(false)}
      onFocus={() => hold(true)}
      onBlur={() => hold(false)}
    >
      <Icon />
      <span>{item.text}</span>
      {item.action && (
        <button
          className="toastAction"
          onClick={() => {
            item.action!.run()
            close()
          }}
        >
          {item.action.label}
        </button>
      )}
      <button className="iconButton" aria-label={tr('close')} onClick={close}>
        <X />
      </button>
    </div>
  )
}
