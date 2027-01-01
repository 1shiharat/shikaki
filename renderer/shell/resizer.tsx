import { useRef } from 'react'
import { tr } from '../i18n'

/** One handle for the sidebar and every pane. It stands between two sides, or lies between top and bottom. */
export function Resizer({
  className,
  lying,
  style,
  value,
  min,
  max,
  move,
  nudge,
  reset,
  done
}: {
  className: string
  /** Between something above and something below. It then tells and takes heights. */
  lying?: boolean
  style?: React.CSSProperties
  value: number
  min: number
  max: number
  move: (at: number) => void
  nudge?: (direction: 1 | -1) => void
  reset?: () => void
  done?: () => void
}) {
  const active = useRef(false)
  return (
    <div
      className={'resizer ' + className}
      role="separator"
      tabIndex={nudge ? 0 : -1}
      style={style}
      data-lying={lying || undefined}
      aria-orientation={lying ? 'horizontal' : 'vertical'}
      aria-label={tr('resize')}
      title={tr('resize')}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      onDoubleClick={reset}
      onPointerDown={(e) => {
        if (e.button) return
        e.preventDefault()
        active.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        document.body.classList.add(lying ? 'resizingRows' : 'resizing')
      }}
      onPointerMove={(e) => {
        if (active.current) move(lying ? e.clientY : e.clientX)
      }}
      onLostPointerCapture={() => {
        active.current = false
        document.body.classList.remove('resizing', 'resizingRows')
        done?.()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') return reset?.()
        const by = { [lying ? 'ArrowDown' : 'ArrowRight']: 1, [lying ? 'ArrowUp' : 'ArrowLeft']: -1 }[e.key]
        if (!nudge || !by) return
        e.preventDefault()
        // The same keys move between the panes themselves.
        e.stopPropagation()
        nudge(by as 1 | -1)
      }}
    />
  )
}
