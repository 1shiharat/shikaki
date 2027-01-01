import { useEffect, useRef, useState } from 'react'
import {
  Columns2,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  ChevronLeft,
  ChevronRight,
  Grid2x2,
  GripVertical,
  Maximize2,
  Minimize2,
  Rows2,
  SquareArrowOutUpRight,
  Undo2,
  X
} from 'lucide-react'
import type { ITheme } from '@xterm/xterm'
import { ownPane, taskOf } from '../../core/work/commands'
import { usualDim, type TerminalLook } from '../../shared/theme'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import type { MenuItem } from '../shell/menu'
import { Resizer } from '../shell/resizer'
import * as panes from './panes'
import type { Side, Split } from './panes'
import { TerminalView } from './terminal'
import { paneName } from './terminalNews'

const mac = navigator.platform.startsWith('Mac')
/** What this group can be told by its keys, by a menu and by the palette. */
export const splitActs = [
  'splitRight',
  'splitDown',
  'splitFour',
  'paneBig',
  'paneEven',
  'paneNext',
  'panePrevious',
  'paneClose'
] as const
export type SplitAct = (typeof splitActs)[number]
export const splitHints: Partial<Record<SplitAct, string>> = mac
  ? { splitRight: '⌘D', splitDown: '⇧⌘D', paneBig: '⇧⌘⏎', paneNext: '⌘]', panePrevious: '⌘[' }
  : {
      splitRight: 'Ctrl+Shift+D',
      splitDown: 'Alt+Shift+D',
      paneBig: 'Alt+Shift+Enter',
      paneNext: 'Alt+Shift+]',
      panePrevious: 'Alt+Shift+['
    }
const arrows: Record<string, Side> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down'
}
/** The keys follow the terminals people know, and leave every key of a shell alone. */
function keyed(e: React.KeyboardEvent): SplitAct | Side | undefined {
  const key = e.key.toLowerCase()
  const plain = mac ? e.metaKey && !e.ctrlKey : e.shiftKey && !e.metaKey
  if (!plain) return
  if (mac) {
    if (e.altKey) return e.shiftKey ? undefined : arrows[e.key]
    if (key === 'd') return e.shiftKey ? 'splitDown' : 'splitRight'
    if (key === 'enter' && e.shiftKey) return 'paneBig'
    return e.shiftKey ? undefined : key === ']' ? 'paneNext' : key === '[' ? 'panePrevious' : undefined
  }
  if (e.ctrlKey) return e.altKey ? arrows[e.key] : key === 'd' ? 'splitRight' : undefined
  if (!e.altKey) return
  return (
    { KeyD: 'splitDown', Enter: 'paneBig', BracketRight: 'paneNext', BracketLeft: 'panePrevious' } as const
  )[e.code]
}
/** Tells the terminals in front what to do, from outside of them. */
export const tellSplit = (act: SplitAct) =>
  document.dispatchEvent(new CustomEvent('splitAct', { detail: act }))

/** The group somebody used last. With one beside the other, only that one is told. */
let front: object | undefined

type Props = {
  sid: number
  /** The terminal this began with. The agent and the team belong to it. */
  pane: number
  agent?: string
  team?: string
  split?: Split
  change: (update: (split: Split) => Split | undefined) => void
  /** Numbers for new terminals, none of which is in use. */
  fresh: (count: number) => Promise<number[]>
  /** Gives one a place of its own. */
  detach?: (pane: number) => void
  shown: boolean
  focused: boolean
  theme?: ITheme
  look?: TerminalLook
  setLook: (look: TerminalLook) => void
  run: Run
  tell: (text: string) => void
  browse: (port: number) => void
}
const percent = (value: number) => value * 100 + '%'
/** Terminals that share one place. However they are moved, each of them goes on where it was. */
export function SplitTerminals({
  sid,
  pane: first,
  agent,
  team,
  split = panes.single(first),
  change,
  fresh,
  detach,
  shown,
  focused,
  look = {},
  ...rest
}: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [dragged, setDragged] = useState<number>()
  const [target, setTarget] = useState<{ pane: number; side: Side }>()
  const all = panes.leaves(split.shape)
  const { panes: boxes, bars } = panes.places(split.shape)
  const many = all.length > 1
  const big = many && !!split.big
  const full = all.length >= panes.mostPanes
  const level = many && panes.isEven(split.shape)
  /** A shell that ended leaves. One that ended at once stays, so that its last words can be read. */
  const began = useRef(new Map<number, number>())
  for (const pane of all) if (!began.current.has(pane)) began.current.set(pane, Date.now())

  async function open(side: Side, at = split.chosen) {
    if (full) return
    const [pane] = await fresh(1)
    if (pane !== undefined) change((now) => panes.divide(now, at, pane, side))
  }
  async function four(at = split.chosen) {
    if (all.length + 3 > panes.mostPanes) return
    const list = await fresh(3)
    change((now) => panes.quarter(now, at, list))
  }
  const forget = (pane: number) => {
    began.current.delete(pane)
    change((now) => (panes.leaves(now.shape).length > 1 ? panes.without(now, pane) : undefined))
  }
  async function close(pane: number) {
    // The conversation itself is left by its own button.
    if (!many || pane === ownPane) return
    const running = await window.shikaki.call('terminals').catch(() => [])
    if (running.some((x) => x.sid === sid && x.pane === pane)) {
      if (!(await verify(tr('closeTerminal'), true, tr('close'), tr('cancelChoice'), true))) return
      void window.shikaki.call('kill', { sid, pane })
    }
    forget(pane)
  }
  const choose = (pane: number) =>
    change((now) => (now.chosen === pane ? undefined : { ...now, chosen: pane }))
  function act(what: SplitAct, at = split.chosen) {
    switch (what) {
      case 'splitRight':
        return void open('right', at)
      case 'splitDown':
        return void open('down', at)
      case 'splitFour':
        return void four(at)
      case 'paneBig':
        return change((now) => ({ ...now, chosen: at, big: !now.big }))
      case 'paneEven':
        return change(panes.levelled)
      case 'paneNext':
      case 'panePrevious':
        return change((now) => panes.stepped(now, what === 'paneNext' ? 1 : -1))
      case 'paneClose':
        return void close(at)
    }
  }
  const latest = useRef(act)
  latest.current = act
  useEffect(() => {
    if (!shown || !focused) return
    const obey = (e: Event) => {
      front ??= root
      if (front === root) latest.current((e as CustomEvent<SplitAct>).detail)
    }
    document.addEventListener('splitAct', obey)
    return () => {
      document.removeEventListener('splitAct', obey)
      if (front === root) front = undefined
    }
  }, [shown, focused])

  const evenName = tr(level && split.before ? 'paneEvenBack' : 'paneEven')
  const Level = bars[0]?.way === 'column' ? AlignVerticalDistributeCenter : AlignHorizontalDistributeCenter
  const evenIcon = level && split.before ? <Undo2 /> : <Level />
  const items = (pane: number): (MenuItem | false)[] => [
    {
      label: tr('splitRight'),
      id: 'splitRight',
      icon: <Columns2 />,
      hint: splitHints.splitRight,
      disabled: full,
      run: () => act('splitRight', pane)
    },
    {
      label: tr('splitDown'),
      id: 'splitDown',
      icon: <Rows2 />,
      hint: splitHints.splitDown,
      disabled: full,
      run: () => act('splitDown', pane)
    },
    {
      label: tr('splitFour'),
      id: 'splitFour',
      icon: <Grid2x2 />,
      disabled: all.length + 3 > panes.mostPanes,
      run: () => act('splitFour', pane)
    },
    ...(many
      ? ([
          '-',
          {
            label: tr(big ? 'paneSmall' : 'paneBig'),
            id: 'paneBig',
            icon: big ? <Minimize2 /> : <Maximize2 />,
            hint: splitHints.paneBig,
            run: () => act('paneBig', pane)
          },
          {
            label: evenName,
            id: 'paneEven',
            icon: evenIcon,
            disabled: level && !split.before,
            run: () => act('paneEven')
          },
          {
            label: tr('paneNext'),
            id: 'paneNext',
            icon: <ChevronRight />,
            hint: splitHints.paneNext,
            run: () => act('paneNext')
          },
          {
            label: tr('panePrevious'),
            id: 'panePrevious',
            icon: <ChevronLeft />,
            hint: splitHints.panePrevious,
            run: () => act('panePrevious')
          },
          !!detach && {
            label: tr('paneTab'),
            id: 'paneTab',
            icon: <SquareArrowOutUpRight />,
            run: () => detach(pane)
          },
          pane !== ownPane && {
            label: tr('paneClose'),
            id: 'paneClose',
            icon: <X />,
            run: () => void close(pane)
          }
        ] satisfies (MenuItem | false)[])
      : [])
  ]
  const tools = (pane: number) => (
    <span className="splitTools">
      {many && !big && (
        <button
          className="paneGrip"
          data-id="paneGrip"
          title={tr('paneMove')}
          tabIndex={-1}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', paneName(pane, pane === first ? agent : undefined))
            // Changing what lies under the pointer at once would end the drag before it began.
            requestAnimationFrame(() => setDragged(pane))
          }}
          onDragEnd={() => {
            setDragged(undefined)
            setTarget(undefined)
          }}
        >
          <GripVertical />
        </button>
      )}
      {big && (
        <>
          <button
            data-id="panePrevious"
            title={tr('panePrevious')}
            data-keys={splitHints.panePrevious}
            onClick={() => act('panePrevious')}
          >
            <ChevronLeft />
          </button>
          <span className="paneCount" aria-live="polite">
            {all.indexOf(pane) + 1} / {all.length}
          </span>
          <button
            data-id="paneNext"
            title={tr('paneNext')}
            data-keys={splitHints.paneNext}
            onClick={() => act('paneNext')}
          >
            <ChevronRight />
          </button>
        </>
      )}
      {many && (
        <>
          <button
            className="paneExtra"
            data-id="paneEven"
            title={evenName}
            disabled={level && !split.before}
            onClick={() => act('paneEven')}
          >
            {evenIcon}
          </button>
          <button
            data-id="paneBig"
            title={tr(big ? 'paneSmall' : 'paneBig')}
            data-keys={splitHints.paneBig}
            aria-pressed={big}
            onClick={() => act('paneBig', pane)}
          >
            {big ? <Minimize2 /> : <Maximize2 />}
          </button>
        </>
      )}
      <button
        className="paneExtra"
        data-id="splitRight"
        title={tr('splitRight')}
        data-keys={splitHints.splitRight}
        disabled={full}
        onClick={() => act('splitRight', pane)}
      >
        <Columns2 />
      </button>
      <button
        className="paneExtra"
        data-id="splitDown"
        title={tr('splitDown')}
        data-keys={splitHints.splitDown}
        disabled={full}
        onClick={() => act('splitDown', pane)}
      >
        <Rows2 />
      </button>
      {many && pane !== ownPane && (
        <button data-id="paneClose" title={tr('paneClose')} onClick={() => void close(pane)}>
          <X />
        </button>
      )}
    </span>
  )
  return (
    <div
      ref={root}
      className="splitTerminals"
      hidden={!shown}
      data-many={many}
      data-big={big}
      style={{ '--dim': percent(look.dim ?? usualDim) } as React.CSSProperties}
      onKeyDownCapture={(e) => {
        const what = keyed(e)
        if (!what) return
        const side = Object.values(arrows).find((x) => x === what)
        const next = side && panes.beside(split.shape, split.chosen, side)
        // An arrow with nobody there is left to the shell.
        if (side && next === undefined) return
        e.preventDefault()
        e.stopPropagation()
        if (e.repeat && !side) return
        if (next !== undefined) choose(next)
        else act(what as SplitAct)
      }}
    >
      {[...all]
        .sort((a, b) => a - b)
        .map((pane) => {
          const box = boxes.get(pane)!
          const chosen = pane === split.chosen
          const seen = !big || chosen
          return (
            <div
              key={pane}
              className="splitPane"
              data-pane={pane}
              data-chosen={many && chosen}
              data-dragged={dragged === pane}
              hidden={!seen}
              style={
                big
                  ? { inset: 0 }
                  : {
                      left: percent(box.x),
                      top: percent(box.y),
                      width: percent(box.w),
                      height: percent(box.h)
                    }
              }
              onPointerDownCapture={() => choose(pane)}
              onFocusCapture={() => {
                front = root
                choose(pane)
              }}
              onDragOver={(e) => {
                if (dragged === undefined) return
                e.preventDefault()
                e.stopPropagation()
                if (dragged === pane) return setTarget(undefined)
                const at = e.currentTarget.getBoundingClientRect()
                const side = panes.sideOf((e.clientX - at.left) / at.width, (e.clientY - at.top) / at.height)
                if (target?.pane !== pane || target.side !== side) setTarget({ pane, side })
              }}
              onDrop={(e) => {
                if (dragged === undefined) return
                e.preventDefault()
                e.stopPropagation()
                if (target) change((now) => panes.carry(now, dragged, target.pane, target.side))
                setDragged(undefined)
                setTarget(undefined)
              }}
            >
              <TerminalView
                sid={sid}
                pane={pane}
                agent={pane === first ? agent : undefined}
                team={pane === first ? team : undefined}
                shown={shown && seen}
                focused={focused && chosen}
                look={look}
                {...rest}
                tools={tools(pane)}
                items={items(pane)}
                gone={() => {
                  // What a registered command says at its end is why somebody looks at it.
                  if (many && !taskOf(pane) && Date.now() - (began.current.get(pane) ?? 0) > 1500)
                    forget(pane)
                }}
              />
              {target?.pane === pane && <i className="paneTarget" data-side={target.side} />}
            </div>
          )
        })}
      {!big &&
        bars.map(({ path, way, ratio, box }) => {
          const row = way === 'row'
          const set = (value: number) =>
            change((now) => ({ ...now, shape: panes.resized(now.shape, path, value), before: undefined }))
          return (
            <Resizer
              key={'bar' + path}
              className="paneHandle"
              lying={!row}
              value={ratio * 100}
              min={10}
              max={90}
              style={
                row
                  ? { left: percent(box.x + box.w * ratio), top: percent(box.y), height: percent(box.h) }
                  : { top: percent(box.y + box.h * ratio), left: percent(box.x), width: percent(box.w) }
              }
              move={(at) => {
                const all = root.current!.getBoundingClientRect()
                set(
                  row
                    ? ((at - all.left) / all.width - box.x) / box.w
                    : ((at - all.top) / all.height - box.y) / box.h
                )
              }}
              nudge={(by) => set(ratio + by * 0.05)}
              reset={() => set(0.5)}
            />
          )
        })}
    </div>
  )
}
