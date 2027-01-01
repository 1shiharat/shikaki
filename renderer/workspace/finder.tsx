import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { LayoutPanelLeft, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { locale, tr } from '../i18n'
import { toast } from '../shell/toast'
import { ago } from '../sidebar/state'
import { clusterName } from './clusters'
import {
  dropLayout,
  keepLayout,
  layoutOf,
  renameLayout,
  restoreLayout,
  useLayouts,
  type Layout
} from './layouts'
import * as model from './model'
import type { Area, Hue, Tab } from './model'

type Row = {
  key: string
  group: string
  label: string
  detail: string
  icon: ReactNode
  hue?: Hue
  now?: boolean
  run: () => void
  /** What else can be done with it, as small buttons at its end. */
  acts: { id: string; label: string; icon: ReactNode; run: () => void }[]
}
/** Every open tab in one list that is searched, those closed last, and the arrangements that were kept. */
export function TabFinder({
  area,
  home,
  label,
  icon,
  detail,
  select,
  close,
  reopen,
  restore,
  done
}: {
  area: Area
  /** The folder whose arrangements are offered. */
  home: number
  label: (tab: Tab) => string
  icon: (tab: Tab) => ReactNode
  /** Where it is from: a folder, an address, a conversation. */
  detail: (tab: Tab) => string
  select: (tab: Tab) => void
  close: (tab: Tab) => void
  reopen: (tab: Tab) => void
  restore: (layout: Layout) => void
  done: () => void
}) {
  const card = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const layouts = useLayouts(home)
  const [filter, setFilter] = useState('')
  // It opens on what is shown now, so that one step reaches a neighbour.
  const [index, setIndex] = useState(() => Math.max(0, model.tabsOf(area).indexOf(model.current(area)!)))
  /** The arrangement whose name is written, or `new` for the one that is open. */
  const [naming, setNaming] = useState('')
  useEffect(() => {
    const box = card.current!
    const at = (
      document.querySelector('[data-id=tabList]') ?? document.querySelector('.workArea')
    )?.getBoundingClientRect()
    box.showPopover()
    // Below its button, or inside the corner of the area while there are no tabs.
    const right = innerWidth - (at?.right ?? innerWidth) + (at && at.height < 60 ? -4 : 8)
    box.style.right = Math.min(Math.max(8, right), Math.max(8, innerWidth - box.offsetWidth - 8)) + 'px'
    const top = at && at.height < 60 ? at.bottom + 6 : (at?.top ?? 0) + 44
    box.style.top = top + 'px'
    box.style.maxHeight = innerHeight - top - 12 + 'px'
    search.current?.focus()
  }, [])
  const leave = () => card.current?.hidePopover()
  const go = (work: () => void) => () => {
    leave()
    work()
  }
  const q = filter.trim().toLowerCase()
  const words = q.split(/\s+/).filter(Boolean)
  const hit = (...text: string[]) => {
    const all = text.join(' ').toLowerCase()
    return words.every((x) => all.includes(x))
  }
  const rows = useMemo(() => {
    const split = area.groups.length > 1
    const front = model.current(area)
    const opened = area.groups.flatMap((g, i) =>
      g.tabs.map((t): Row => {
        const cluster = area.clusters.find((c) => c.id === t.cluster)
        return {
          key: t.id,
          group: split ? (i ? 'paneRight' : 'paneLeft') : 'tabsOpen',
          label: label(t),
          detail: [cluster && clusterName(cluster), detail(t)].filter(Boolean).join(' · '),
          icon: icon(t),
          hue: cluster?.hue,
          now: t === front,
          run: go(() => select(t)),
          acts: [{ id: 'finderClose', label: tr('close'), icon: <X />, run: () => close(t) }]
        }
      })
    )
    const gone = area.closed
      .slice()
      .reverse()
      .slice(0, q ? 20 : 5)
      .map((t, i): Row => ({
        key: 'closed:' + i + t.id,
        group: 'tabsClosed',
        label: label(t),
        detail: detail(t),
        icon: icon(t),
        run: go(() => reopen(t)),
        acts: []
      }))
    const now = Date.now()
    const kept = layouts
      .slice()
      .reverse()
      .map((x): Row => ({
        key: 'layout:' + x.id,
        group: 'layouts',
        label: x.name,
        detail:
          tr('tabsCount').replace('{n}', String(model.tabsOf(x.area).length)) +
          ' · ' +
          ago(x.at, now, locale),
        icon: <LayoutPanelLeft />,
        run: go(() => restore(x)),
        acts: [
          { id: 'layoutRenew', label: tr('layoutRenew'), icon: <RefreshCw />, run: () => keep(x.name) },
          { id: 'layoutRename', label: tr('rename'), icon: <Pencil />, run: () => setNaming(x.id) },
          {
            id: 'layoutDrop',
            label: tr('dropMark'),
            icon: <Trash2 />,
            run: () => {
              dropLayout(x.id)
              toast(tr('layoutGone') + ' · ' + x.name, {
                action: { label: tr('undoStep'), run: () => restoreLayout(x) }
              })
            }
          }
        ]
      }))
    return [...opened, ...gone, ...kept].filter((x) => hit(x.label, x.detail))
  }, [area, layouts, q])
  // What was just kept is shown, wherever the list stands.
  const made = useRef('')
  useEffect(() => {
    const place = rows.findIndex((x) => x.group === 'layouts' && x.label === made.current)
    made.current = ''
    if (place >= 0) setIndex(place)
  }, [layouts.map((x) => x.id + x.at).join()])
  const at = Math.min(index, Math.max(0, rows.length - 1))
  useEffect(() => {
    list.current?.querySelector('[data-at=true]')?.scrollIntoView({ block: 'nearest' })
  }, [at, naming])
  function keep(name: string) {
    if (!model.tabsOf(layoutOf(area)).length) return toast(tr('layoutEmpty'))
    if (keepLayout(home, name, area)) {
      made.current = name
      toast(tr('layoutKept') + ' · ' + name, { kind: 'done' })
    } else toast(tr('layoutMost'), { kind: 'error' })
  }
  const write = (known?: Layout) => (
    <form
      className="finderName"
      onSubmit={(e) => {
        e.preventDefault()
        const name = new FormData(e.currentTarget).get('name')!.toString().trim()
        if (!name) return
        if (!known) keep(name)
        else if (!layouts.some((x) => x !== known && x.name === name)) renameLayout(known.id, name)
        else return toast(tr('layoutSame'), { kind: 'error' })
        setNaming('')
        search.current?.focus()
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        e.preventDefault()
        e.stopPropagation()
        setNaming('')
        search.current?.focus()
      }}
    >
      <input
        autoFocus
        name="name"
        maxLength={80}
        defaultValue={known?.name}
        aria-label={tr('layoutName')}
        placeholder={tr('layoutName')}
        onFocus={(e) => e.target.select()}
      />
      <button className="primary">{tr('save')}</button>
    </form>
  )
  return createPortal(
    <div
      ref={card}
      popover="auto"
      className="tabFinder"
      role="dialog"
      aria-label={tr('tabFind')}
      onToggle={(e) => {
        if (e.newState === 'closed') done()
      }}
    >
      <label className="paletteInput">
        <Search />
        <input
          ref={search}
          role="combobox"
          aria-expanded
          aria-controls="finderList"
          aria-label={tr('tabFind')}
          placeholder={tr('tabFindHint')}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value)
            setIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key]
            if (by && rows.length) {
              e.preventDefault()
              setIndex((at + by + rows.length) % rows.length)
            }
            if (e.key === 'Enter' && rows[at]) {
              e.preventDefault()
              rows[at].run()
            }
          }}
        />
      </label>
      <div className="finderList" id="finderList" ref={list}>
        {!rows.length && <p className="quiet">{tr('noHits')}</p>}
        {rows.map((x, i) => {
          const layout = x.group === 'layouts' && layouts.find((l) => 'layout:' + l.id === x.key)
          return (
            <div key={x.key} role="presentation">
              {rows[i - 1]?.group !== x.group && <h3>{tr(x.group)}</h3>}
              {layout && naming === layout.id ? (
                write(layout)
              ) : (
                <div
                  className="finderRow"
                  data-at={i === at}
                  data-hue={x.hue}
                  // A list that appears below a resting pointer is not pointed at.
                  onPointerMove={(e) => (e.movementX || e.movementY) && setIndex(i)}
                >
                  <button
                    data-find={x.key}
                    aria-current={x.now || undefined}
                    onClick={x.run}
                    title={x.detail}
                  >
                    <span className="menuIcon">{x.icon}</span>
                    <span className="clip">{x.label}</span>
                    <small className="clip">{x.detail}</small>
                  </button>
                  {x.acts.map((a) => (
                    <button
                      key={a.id}
                      className="finderAct"
                      data-id={a.id}
                      title={a.label}
                      aria-label={a.label + ' · ' + x.label}
                      tabIndex={i === at ? 0 : -1}
                      onClick={a.run}
                    >
                      {a.icon}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <footer>
        {naming === 'new' ? (
          write()
        ) : (
          <button data-id="layoutKeep" disabled={!model.tabsOf(area).length} onClick={() => setNaming('new')}>
            <Plus />
            {tr('layoutKeep')}
          </button>
        )}
      </footer>
    </div>,
    document.body
  )
}
