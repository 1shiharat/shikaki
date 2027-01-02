import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ChevronDown,
  ChevronUp,
  Minus,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Sparkle,
  SquarePen,
  X
} from 'lucide-react'
import { nothing, shortName } from '../../../core/looks/edits'
import { requestFor } from '../../../core/looks/request'
import {
  barAt,
  heldWidth,
  panelAt,
  popAt,
  shaded,
  shapeOf,
  widths,
  type Side
} from '../../../core/looks/stand'
import { tr } from '../../i18n'
import { preferencesStore as storage } from '../../shell/preferences'
import { Bar } from './bar'
import { Beside, Dress } from './beside'
import { ask, begin, Desk, onLeft, send, useNews, type Pop } from './bridge'
import { Changes } from './changes'
import { Design } from './design'
import { Icon } from './fields'
import { useLook } from '../../settings/useLook'
import './panel.css'

type Kept = { side: Side; width: number; folded: string[] }
function remembered(): Kept {
  const usual: Kept = { side: 'right', width: widths.usual, folded: [] }
  try {
    const { side, width, folded } = { ...usual, ...JSON.parse(storage.getItem('looks') || '{}') } as Kept
    return {
      side: side === 'left' ? 'left' : 'right',
      width: heldWidth(Number(width) || widths.usual),
      folded: Array.isArray(folded) ? folded.filter((x) => typeof x === 'string') : []
    }
  } catch {
    return usual
  }
}

function App() {
  const look = useLook()
  const { state = nothing, over, pending, url = '', page, paper } = useNews()
  const { picks, edits } = state
  const [kept, setKept] = useState(remembered)
  const [tab, setTab] = useState<'design' | 'changes'>('design')
  const [view, setView] = useState<'edit' | 'review' | 'leave'>('edit')
  const [small, setSmall] = useState(false)
  const [moved, setMoved] = useState<{ x: number; y: number }>()
  const [note, setNote] = useState('')
  const [word, setWord] = useState<{ text: string }>()
  const [ratio, setRatio] = useState(false)
  const [pop, setPop] = useState<Pop>()
  const [carried, setCarried] = useState<{ x: number; y: number }>()
  const [height, setHeight] = useState(0)
  const box = useRef<HTMLElement>(null)
  const onPage = paper === undefined
  const keep = (next: Partial<Kept>) =>
    setKept((old) => {
      const now = { ...old, ...next }
      storage.setItem('looks', JSON.stringify(now))
      return now
    })

  const open = (next: Pop | undefined) => {
    setCarried(undefined)
    setPop(next)
  }
  const ids = picks.map((x) => x.id).join()
  // The color was for what was picked when it opened.
  useEffect(() => open(undefined), [ids])
  useEffect(() => onLeft(() => open(undefined)), [])
  useEffect(() => send({ do: 'tune', accent: look.theme.accent }), [look.theme.accent, !!page])
  useEffect(() => send({ do: 'tune', ratio }), [ratio])
  useEffect(() => {
    if (!over) return
    setTab('changes')
    setSmall(false)
  }, [over])
  // What is asked about changes is over once there are none.
  useEffect(() => {
    if (!edits.length) setView('edit')
  }, [edits.length])

  useEffect(() => {
    if (!word) return
    const timer = setTimeout(() => setWord(undefined), 5000)
    return () => clearTimeout(timer)
  }, [word])
  useEffect(() => setWord(undefined), [ids])

  function leave() {
    open(undefined)
    if (!pending) return void ask({ ask: 'leave' })
    setSmall(false)
    setView('leave')
  }
  useEffect(() => {
    if (state.key === 'save' && !onPage) void ask({ ask: 'save' })
    if (state.key === 'leave') leave()
    if (state.key === 'scale') {
      setSmall(false)
      setTab('design')
      if (kept.folded.includes('scale')) keep({ folded: kept.folded.filter((x) => x !== 'scale') })
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-id=look-scale] input')?.focus())
    }
  }, [state])

  function pressed(e: KeyboardEvent) {
    const main = e.metaKey || e.ctrlKey
    const letter = e.key.toLowerCase()
    const at = e.target as HTMLElement
    // Words are taken back by the field itself.
    const writes = at.matches('textarea, [type=search], [role=combobox]')
    if (main && (letter === 'z' || letter === 'y') && !writes) {
      e.preventDefault()
      at.blur()
      send({ do: letter === 'y' || e.shiftKey ? 'redo' : 'undo' })
    } else if (main && letter === 's') {
      e.preventDefault()
      if (!onPage) void ask({ ask: 'save' })
    } else if (e.key === 'Escape' && !e.defaultPrevented) {
      if (pop) {
        pop.undo?.()
        open(undefined)
      } else if (view !== 'edit') setView('edit')
      else if (writes) at.blur()
      else if (picks.length) send({ do: 'none' })
      else leave()
    } else if (letter === 'k' && !main && !at.matches('input,textarea,select'))
      document.querySelector<HTMLElement>('[data-id=look-scale] input')?.focus()
  }
  const key = useRef(pressed)
  key.current = pressed
  useEffect(() => {
    const on = (e: KeyboardEvent) => key.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  // ── Where it stands ──────────────────────────────────────────────────────────────────
  const shape = page && shapeOf(page)
  const spot = page && panelAt(page, { side: kept.side, width: kept.width, height, moved })
  const frame = spot && page && shaded(spot, page)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setHeight(el.offsetHeight)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [!!page, small])
  useEffect(() => {
    if (!frame) return
    const spot = small || !height ? null : frame
    void ask({ ask: 'place', part: 'panel', spot })
  }, [JSON.stringify(frame), small, !height])

  /** Carries something by a hand that leaves its window on the way. */
  const carry = (from: () => { x: number; y: number }, to: (at: { x: number; y: number }) => void) => {
    let start: { x: number; y: number; was: { x: number; y: number } } | undefined
    return {
      onPointerDown(e: React.PointerEvent<HTMLElement>) {
        if (e.button !== 0 || (e.target as Element).closest('button')) return
        e.currentTarget.setPointerCapture(e.pointerId)
        start = { x: e.screenX, y: e.screenY, was: from() }
        hand.current = start
      },
      onPointerMove(e: React.PointerEvent<HTMLElement>) {
        const at = hand.current
        if (!at || !e.buttons) return
        to({ x: at.was.x + e.screenX - at.x, y: at.was.y + e.screenY - at.y })
      },
      onPointerUp() {
        hand.current = undefined
      }
    }
  }
  const hand = useRef<{ x: number; y: number; was: { x: number; y: number } }>(undefined)

  const text = useMemo(
    () =>
      view === 'review'
        ? requestFor(edits, { url, ...state.view }, note, {
            head: tr('lookAsk'),
            size: tr('lookView'),
            text: tr('lookText'),
            picture: tr('lookPicture'),
            place: tr('lookPlace'),
            scale: tr('lookTimesAsk'),
            gone: tr('lookGone')
          })
        : '',
    [view, edits, url, note]
  )
  async function attach() {
    await ask({ ask: 'attach', text })
    setView('edit')
    setNote('')
  }
  if (!page || !shape || !spot || !frame) return null
  const desk = { picks, state, paper, open, popped: pop?.id, say: (text: string) => setWord({ text }) }
  const sheet = shape.sheet
  const [first] = picks
  const name =
    picks.length > 1
      ? tr('lookMany').replace('{n}', () => String(picks.length))
      : first && shortName(first.name)
  const said = word
    ? word.text
    : over
      ? tr('lookOver')
      : state.typing
        ? tr('lookTyping')
        : state.before
          ? tr('lookIsBefore')
          : first?.fixed === false
            ? tr('lookNotInFile')
            : ''
  const Side = kept.side === 'right' ? PanelRight : PanelLeft
  return (
    <Desk value={desk}>
      <Dress value={look}>
        <aside
          ref={box}
          className="looks"
          aria-label={tr('editor')}
          data-sheet={sheet}
          data-low={shape.low}
          data-view={view}
          hidden={small}
          style={{ left: spot.x - frame.x, top: spot.y - frame.y, width: spot.width, maxHeight: shape.room }}
        >
          {!sheet && (
            <div
              className="edge"
              data-side={kept.side}
              role="separator"
              aria-orientation="vertical"
              aria-label={tr('lookPanelWidth')}
              aria-valuenow={kept.width}
              aria-valuemin={widths.least}
              aria-valuemax={widths.most}
              tabIndex={0}
              data-id="lookEdge"
              {...carry(
                () => ({ x: kept.width, y: 0 }),
                (at) =>
                  keep({ width: heldWidth(kept.side === 'right' ? 2 * hand.current!.was.x - at.x : at.x) })
              )}
              onDoubleClick={() => keep({ width: widths.usual })}
              onKeyDown={(e) => {
                const out = kept.side === 'right' ? 'ArrowLeft' : 'ArrowRight'
                const by = e.shiftKey ? 40 : 10
                const next = {
                  ArrowLeft: kept.width + (out === 'ArrowLeft' ? by : -by),
                  ArrowRight: kept.width + (out === 'ArrowRight' ? by : -by),
                  Home: widths.least,
                  End: widths.most
                }[e.key]
                if (next === undefined) return
                e.preventDefault()
                keep({ width: heldWidth(next) })
              }}
            />
          )}
          <header
            className="top"
            data-id="lookHead"
            {...(!sheet &&
              carry(
                () => moved ?? { x: 0, y: 0 },
                (at) => setMoved(at)
              ))}
            onDoubleClick={() => setMoved(undefined)}
          >
            <SquarePen />
            <b>{tr('editor')}</b>
            <Icon
              id="lookSide"
              title={tr('lookOtherSide')}
              press={() => {
                setMoved(undefined)
                keep({ side: kept.side === 'right' ? 'left' : 'right' })
              }}
            >
              <Side />
            </Icon>
            <Icon id="lookSmall" title={tr('lookFoldUp')} press={() => setSmall(true)}>
              <Minus />
            </Icon>
            <Icon id="lookLeave" title={tr('lookFinish')} press={leave}>
              <X />
            </Icon>
          </header>
          {view === 'edit' && (
            <div className="tabs" role="tablist">
              {(['design', 'changes'] as const).map((x) => (
                <button
                  key={x}
                  type="button"
                  role="tab"
                  data-id={'lookTab-' + x}
                  aria-selected={tab === x}
                  disabled={x === 'design' ? over : !edits.length && tab === 'design'}
                  onClick={() => setTab(x)}
                >
                  {tr(x === 'design' ? 'lookDesign' : 'lookChanges')}
                  {x === 'changes' && <i>{edits.length}</i>}
                </button>
              ))}
            </div>
          )}
          {view === 'edit' && tab === 'design' && !over && (
            <>
              {first && (
                <div className="picked" data-id="lookPicked">
                  <b className="clip" title={picks.length > 1 ? undefined : first.name}>
                    {name}
                  </b>
                  <Icon
                    id="lookUp"
                    title={tr('lookOuter')}
                    disabled={picks.length > 1 || !first.up}
                    press={() => send({ do: 'up' })}
                  >
                    <ChevronUp />
                  </Icon>
                  <Icon
                    id="lookDownTo"
                    title={tr('lookInner')}
                    disabled={picks.length > 1 || !first.down}
                    press={() => send({ do: 'down' })}
                  >
                    <ChevronDown />
                  </Icon>
                  <Icon
                    id="lookReset"
                    title={tr('lookReset')}
                    disabled={!edits.some((x) => picks.some((y) => y.id === x.id))}
                    press={() => send({ do: 'reset' })}
                  >
                    <RotateCcw />
                  </Icon>
                </div>
              )}
              <div className="main" data-id="lookMain" inert={state.before || first?.fixed === false}>
                {first ? (
                  <Design
                    {...{ ratio, setRatio }}
                    folded={kept.folded}
                    fold={(name) =>
                      keep({
                        folded: kept.folded.includes(name)
                          ? kept.folded.filter((x) => x !== name)
                          : [...kept.folded, name]
                      })
                    }
                  />
                ) : (
                  <div className="lead">
                    <b>{tr('lookPickOne')}</b>
                    <p>{tr('lookPickLead')}</p>
                    <small>{tr(onPage ? 'lookPickHow' : 'lookPickHowFile')}</small>
                  </div>
                )}
              </div>
            </>
          )}
          {view === 'edit' && (tab === 'changes' || over) && (
            <div className="main">
              <Changes edits={edits} over={!!over} />
            </div>
          )}
          {view === 'review' && (
            <div className="main review">
              <h2>{tr('lookReviewHead')}</h2>
              <pre tabIndex={0}>{text}</pre>
            </div>
          )}
          {view === 'leave' && (
            <div className="lead" role="alertdialog" aria-label={tr('lookLeaveHead')}>
              <b>{tr('lookLeaveHead')}</b>
              <p>{tr('lookLeave')}</p>
            </div>
          )}
          <footer>
            {(said || view === 'review') && (
              <small role="status" data-id="lookSaid">
                {view === 'review' ? tr('lookNotSent') : said}
              </small>
            )}
            {view === 'edit' && onPage && (
              <textarea
                rows={1}
                value={note}
                maxLength={2000}
                data-id="lookNote"
                placeholder={tr('lookNoteHint')}
                aria-label={tr('lookNoteHint')}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
            <div className="pair">
              {view === 'edit' ? (
                <>
                  <button
                    type="button"
                    className="plain"
                    data-id="lookClear"
                    disabled={!edits.length || over}
                    onClick={() => send({ do: 'clear' })}
                  >
                    {tr('lookClearAll')}
                  </button>
                  {onPage ? (
                    <button
                      type="button"
                      className="primary"
                      data-id="lookReview"
                      disabled={!edits.length || state.before}
                      onClick={() => {
                        open(undefined)
                        setView('review')
                      }}
                    >
                      <Sparkle />
                      {tr('lookReview')}
                      {edits.length > 0 && ` (${edits.length})`}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="primary"
                      data-id="lookSave"
                      onClick={() => void ask({ ask: 'save' })}
                    >
                      {tr('save')}
                    </button>
                  )}
                </>
              ) : view === 'review' ? (
                <>
                  <button
                    type="button"
                    className="plain"
                    data-id="lookToEdit"
                    onClick={() => setView('edit')}
                  >
                    {tr('lookToEdit')}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    data-id="lookAttach"
                    autoFocus
                    onClick={() => void attach()}
                  >
                    {tr('lookAttach')}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="plain"
                    data-id="lookDiscard"
                    onClick={() => void ask({ ask: 'leave' })}
                  >
                    {tr('lookDiscard')}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    data-id="lookStay"
                    autoFocus
                    onClick={() => setView('edit')}
                  >
                    {tr('lookStay')}
                  </button>
                </>
              )}
            </div>
          </footer>
        </aside>
        {!over && (
          <Beside
            part="bar"
            className="bar"
            label={tr('editor')}
            page={page}
            at={(size) => barAt(page, size)}
            onKey={(e) => key.current(e)}
          >
            <Bar folded={small} fold={() => setSmall(!small)} leave={leave} />
          </Beside>
        )}
        {pop && !small && (
          <Beside
            key={pop.id}
            part="pop"
            className="pop"
            label={pop.title}
            page={page}
            front
            at={(size) => {
              const at = popAt(page, spot, size, pop.from - 40)
              return carried
                ? {
                    ...at,
                    x: Math.max(0, Math.min(page.width - size.width, at.x + carried.x)),
                    y: Math.max(0, Math.min(page.height - 40, at.y + carried.y))
                  }
                : at
            }}
            onKey={(e) => key.current(e)}
          >
            <header
              {...carry(
                () => carried ?? { x: 0, y: 0 },
                (at) => setCarried(at)
              )}
            >
              <b className="clip">{pop.title}</b>
              <Icon id="lookPopClose" title={tr('close')} press={() => open(undefined)}>
                <X />
              </Icon>
            </header>
            {pop.body(() => open(undefined))}
          </Beside>
        )}
      </Dress>
    </Desk>
  )
}
begin()
createRoot(document.getElementById('root')!).render(<App />)
