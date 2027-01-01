import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight, Columns2, Ungroup, X } from 'lucide-react'
import { tr } from '../i18n'
import { hues, type Cluster } from './model'

const names = {
  green: 'hueGreen',
  blue: 'hueBlue',
  violet: 'hueViolet',
  pink: 'huePink',
  red: 'hueRed',
  orange: 'hueOrange',
  yellow: 'hueYellow',
  gray: 'hueGray'
} as const
export const clusterName = (cluster: Cluster) => cluster.name || tr(names[cluster.hue])
/** The head of some tabs that belong together. A press puts them away and brings them back. */
export function ClusterHead({
  cluster,
  count,
  mark,
  into,
  fresh,
  change,
  begun,
  apart,
  move,
  close,
  ...drag
}: {
  cluster: Cluster
  count: number
  /** Something that is dragged would land before it. */
  mark: boolean
  /** The tab that is dragged would become part of it. */
  into: boolean
  /** It was just made, and still wants a name. */
  fresh: boolean
  change: (more: Partial<Omit<Cluster, 'id'>>) => void
  begun: () => void
  apart: () => void
  /** To the other pane, if there can be one. */
  move?: () => void
  close: () => void
} & Pick<
  React.HTMLAttributes<HTMLDivElement>,
  'onDragStart' | 'onDragEnd' | 'onDragOver' | 'onDragLeave' | 'onDrop'
>) {
  const card = useRef<HTMLFormElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const show = () => {
    if (!card.current?.matches(':popover-open')) card.current?.showPopover()
  }
  useEffect(() => {
    if (!fresh) return
    show()
    begun()
  }, [fresh])
  const act = (work: () => void) => () => {
    card.current?.hidePopover()
    work()
  }
  const label = clusterName(cluster)
  return (
    <div
      className="clusterHead"
      data-hue={cluster.hue}
      data-cluster={cluster.id}
      data-folded={!!cluster.folded}
      data-mark={mark}
      data-into={into}
      draggable
      {...drag}
      onContextMenu={(e) => {
        e.preventDefault()
        // The card would close again when the button of the mouse is released.
        if (e.buttons) window.addEventListener('pointerup', () => setTimeout(show), { once: true })
        else show()
      }}
    >
      <button
        ref={button}
        aria-expanded={!cluster.folded}
        title={tr(cluster.folded ? 'clusterOpen' : 'clusterFold') + ' · ' + label}
        onClick={() => change({ folded: !cluster.folded || undefined })}
        onDoubleClick={show}
        onKeyDown={(e) => {
          if (e.key === 'F2' || (e.key === 'F10' && e.shiftKey)) {
            e.preventDefault()
            show()
          }
        }}
      >
        <ChevronRight />
        {cluster.name && <span className="clip">{cluster.name}</span>}
        {cluster.folded && <small>{count}</small>}
      </button>
      {createPortal(
        <form
          ref={card}
          popover="auto"
          className="markCard clusterCard"
          aria-label={tr('cluster')}
          data-hue={cluster.hue}
          onSubmit={(e) => {
            e.preventDefault()
            card.current?.hidePopover()
          }}
          onToggle={(e) => {
            const box = e.currentTarget
            if (e.newState !== 'open')
              return void change({ name: new FormData(box).get('name')!.toString().trim().slice(0, 60) })
            const at = button.current!.getBoundingClientRect()
            box.style.top = at.bottom + 8 + 'px'
            box.style.left = Math.max(8, Math.min(at.left, innerWidth - box.offsetWidth - 8)) + 'px'
            box.querySelector('input')?.select()
          }}
        >
          <input
            name="name"
            defaultValue={cluster.name}
            maxLength={60}
            aria-label={tr('markName')}
            placeholder={tr('clusterHint')}
            onChange={(e) => change({ name: e.target.value.slice(0, 60) })}
          />
          <div
            className="clusterHues"
            role="radiogroup"
            aria-label={tr('clusterHue')}
            onKeyDown={(e) => {
              const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
              if (e.key === 'Enter') {
                e.preventDefault()
                card.current?.hidePopover()
              }
              if (!by) return
              e.preventDefault()
              const next = (hues.indexOf(cluster.hue) + by + hues.length) % hues.length
              change({ hue: hues[next] })
              e.currentTarget.querySelectorAll('button')[next].focus()
            }}
          >
            {hues.map((hue) => (
              <button
                key={hue}
                type="button"
                role="radio"
                data-hue={hue}
                aria-checked={cluster.hue === hue}
                tabIndex={cluster.hue === hue ? 0 : -1}
                title={tr(names[hue])}
                onClick={() => change({ hue })}
              />
            ))}
          </div>
          <div className="clusterActs">
            {move && (
              <button type="button" data-id="clusterMove" onClick={act(move)}>
                <Columns2 />
                {tr('moveOther')}
              </button>
            )}
            <button type="button" data-id="clusterApart" onClick={act(apart)}>
              <Ungroup />
              {tr('clusterApart')}
            </button>
            <button type="button" data-id="clusterClose" onClick={act(close)}>
              <X />
              {tr('clusterClose')}
            </button>
          </div>
        </form>,
        document.body
      )}
    </div>
  )
}
