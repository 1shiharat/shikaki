import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  MoveUpRight,
  Check,
  Circle,
  Highlighter,
  Pencil,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2
} from 'lucide-react'
import { thinned, type Point } from '../../core/notes/draw'
import {
  mostShapes,
  mostStillPoints,
  paint,
  stillColors,
  stillSizes,
  stillWidths,
  type Shape,
  type StillTool
} from '../../core/notes/picture'
import { mostPicture, type NoteState } from '../../shared/notes'
import { tr } from '../i18n'
import { keyLabel } from '../shell/tooltip'
import { handedWords } from './surface'
import { ask } from './bridge'
import { Toast, toast } from './toast'

const tools = [
  ['pen', 'notePen', 'P', Pencil],
  ['mark', 'noteMarker', 'H', Highlighter],
  ['arrow', 'noteArrow', 'A', MoveUpRight],
  ['rect', 'noteRect', 'R', Square],
  ['ellipse', 'noteEllipse', 'O', Circle],
  ['text', 'noteLetters', 'T', Type]
] as const
const colorNames = ['noteRed', 'noteOrange', 'noteYellow', 'noteGreen', 'noteBlue', 'noteBlack', 'noteWhite']
const widthNames = ['noteThin', 'noteMiddle', 'noteThick']
type Step = Shape[]
type Typing = { at: Point; text: string }
const nothing: { now: Step; past: Step[]; future: Step[] } = { now: [], past: [], future: [] }

/**
 * What was drawn on a page. The app holds it, so that it is there again when somebody comes back to the page.
 * `more` is what is still being typed.
 */
function useShapes(doc: number, more: Step) {
  const [mine, put] = useState(nothing)
  const ready = useRef(0)
  useEffect(() => {
    let current = true
    void ask('arrived', { doc }).then(
      ({ shapes }) => {
        if (!current) return
        // Somebody may have been faster than the answer.
        put((old) => ({ ...old, now: [...shapes, ...old.now] }))
        ready.current = doc
      },
      () => undefined
    )
    return () => {
      current = false
      put(nothing)
    }
  }, [doc])
  const { now, past, future } = mine
  useEffect(() => {
    if (ready.current !== doc) return
    void ask('sketch', { doc, shapes: [...now, ...more].slice(-mostShapes) }).catch(() => undefined)
  }, [now, more.map((x) => x.text).join()])
  return {
    shapes: now,
    set: (next: Step) => put({ now: next.slice(-mostShapes), past: [...past, now].slice(-100), future: [] }),
    undo: past.length
      ? () => put({ now: past[past.length - 1], past: past.slice(0, -1), future: [...future, now] })
      : undefined,
    redo: future.length
      ? () => put({ now: future[future.length - 1], past: [...past, now], future: future.slice(0, -1) })
      : undefined,
    forget: () => put(nothing)
  }
}

/** Drawing on a picture of the page, as it was at that moment. */
export function Still({ state }: { state: NoteState }) {
  const { still: src = '', doc } = state
  const [tool, setTool] = useState<StillTool>('pen')
  const [color, setColor] = useState<Shape['color']>(stillColors[0])
  const [width, setWidth] = useState<number>(stillWidths[1])
  const [letters, setLetters] = useState<number>(stillSizes[1])
  const [menu, setMenu] = useState<'ink' | 'letters'>()
  const [live, setLive] = useState<Shape>()
  const [typing, setTyping] = useState<Typing>()
  const words = typing?.text.trim()
  const typed: Shape[] = words
    ? [{ tool: 'text', color, width, points: [typing!.at], text: words, size: letters }]
    : []
  const { shapes, set, undo, redo, forget } = useShapes(doc, typed)
  const [busy, setBusy] = useState(false)
  const [size, setSize] = useState({ width: innerWidth, height: innerHeight })
  const sheet = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const change = () => setSize({ width: innerWidth, height: innerHeight })
    window.addEventListener('resize', change)
    return () => window.removeEventListener('resize', change)
  }, [])
  useLayoutEffect(() => {
    const el = sheet.current
    const on = el?.getContext('2d')
    if (!el || !on) return
    el.width = Math.round(size.width * devicePixelRatio)
    el.height = Math.round(size.height * devicePixelRatio)
    paint(on, live ? [...shapes, live] : shapes, el, devicePixelRatio)
  }, [shapes, live, size])
  const spot = (e: { clientX: number; clientY: number }): Point => [
    Math.max(0, Math.min(1, e.clientX / size.width)),
    Math.max(0, Math.min(1, e.clientY / size.height))
  ]
  const shape = (points: Point[], more: Partial<Shape> = {}): Shape => ({
    tool,
    color,
    width,
    points,
    ...more
  })
  function write() {
    setTyping(undefined)
    if (typed.length) set([...shapes, ...typed])
  }
  async function finish() {
    if (busy || !src) return
    setBusy(true)
    write()
    const all = [...shapes, ...typed]
    try {
      const done = await ask('drawn', { picture: await drawnOn(src, all, size.width) })
      toast(handedWords(done))
      if (done.count) {
        forget()
        setTimeout(leave, 900)
      }
    } catch {
      toast(tr('noteFailed'))
    }
    setBusy(false)
  }
  const leave = () => void ask('end', {}).catch(() => undefined)
  function larger(by: number) {
    if (tool === 'text') setLetters(next(stillSizes, letters, by))
    else setWidth(next(stillWidths, width, by))
  }
  const keyed = useRef<(e: KeyboardEvent) => void>(undefined)
  keyed.current = (e) => {
    if (e.isComposing || e.keyCode === 229) return
    const key = e.key.toLowerCase()
    const own = (work: () => void) => {
      e.preventDefault()
      work()
    }
    const inField = e.target instanceof HTMLTextAreaElement
    if (key === 'escape') return own(() => (typing ? write() : menu ? setMenu(undefined) : leave()))
    if (e.metaKey || e.ctrlKey) {
      if (e.altKey) return
      if (e.shiftKey && key === 'd') return own(leave)
      if (e.shiftKey && key === 'e') return own(() => void ask('swap', { mode: 'notes' }))
      if (inField) return
      if (key === 'z') return own(() => (e.shiftKey ? redo : undo)?.())
      if (key === 'c' || key === 'enter') return own(() => void finish())
      return
    }
    if (inField || e.altKey) return
    const found = tools.find(([, , name]) => name.toLowerCase() === key)
    if (found) return own(() => setTool(found[0]))
    if (/^[1-7]$/.test(key)) return own(() => setColor(stillColors[Number(key) - 1]))
    if (key === '[' || key === ']') return own(() => larger(key === ']' ? 1 : -1))
  }
  useEffect(() => {
    const press = (e: KeyboardEvent) => keyed.current?.(e)
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [])
  return (
    <>
      <div
        className="noteStill"
        onPointerDown={(e) => {
          if (e.button) return
          setMenu(undefined)
          if (tool === 'text') {
            e.preventDefault()
            write()
            return setTyping({ at: spot(e), text: '' })
          }
          e.currentTarget.setPointerCapture(e.pointerId)
          setLive(shape([spot(e)]))
        }}
        onPointerMove={(e) => {
          if (!live) return
          const points = e.nativeEvent.getCoalescedEvents().map(spot)
          const free = live.tool === 'pen' || live.tool === 'mark'
          if (free) setLive({ ...live, points: [...live.points, ...points].slice(0, mostStillPoints) })
          else setLive({ ...live, points: [live.points[0], spot(e)] })
        }}
        onPointerUp={() => {
          const done = live
          setLive(undefined)
          if (!done) return
          const free = done.tool === 'pen' || done.tool === 'mark'
          const seen = done.points.map(([x, y]): Point => [x * size.width, y * size.height])
          const far = Math.hypot(seen[0][0] - seen[seen.length - 1][0], seen[0][1] - seen[seen.length - 1][1])
          if (!free && far < 4) return
          const points = free
            ? thinned(seen, mostStillPoints, 1).map(([x, y]): Point => [x / size.width, y / size.height])
            : done.points
          set([...shapes, { ...done, points }])
        }}
        onPointerCancel={() => setLive(undefined)}
        data-tool={tool}
      >
        {src && <img src={src} alt={tr('noteStill')} draggable={false} />}
        <canvas ref={sheet} />
        {typing && (
          <textarea
            autoFocus
            rows={1}
            aria-label={tr('noteLetters')}
            value={typing.text}
            maxLength={2000}
            style={{
              left: typing.at[0] * size.width - 4,
              top: typing.at[1] * size.height - 3,
              color,
              font: `600 ${letters}px/1.3 system-ui, sans-serif`
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => setTyping({ ...typing, text: e.target.value })}
            onBlur={() => write()}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              write()
            }}
          />
        )}
      </div>
      <div className="stillBar">
        <div className="stillTools" role="toolbar" aria-label={tr('noteStill')}>
          {tools.map(([id, word, key, Icon]) => (
            <button
              key={id}
              data-id={'still-' + id}
              aria-pressed={tool === id}
              aria-keyshortcuts={key}
              title={`${tr(word)} (${key})`}
              onClick={() => setTool(id)}
            >
              <Icon />
              <kbd>{key}</kbd>
            </button>
          ))}
          <i className="noteRule" />
          <button
            data-id="still-ink"
            title={tr('noteInk') + ' (1–7, [ ])'}
            aria-expanded={menu === 'ink'}
            onClick={() => setMenu(menu === 'ink' ? undefined : 'ink')}
          >
            <i className="noteInk" style={{ background: color }} />
          </button>
          <button
            data-id="still-letters"
            className="stillLetters"
            title={tr('lookSize') + ' ([ ])'}
            aria-expanded={menu === 'letters'}
            onClick={() => setMenu(menu === 'letters' ? undefined : 'letters')}
          >
            <Type />
            {letters}
          </button>
          <i className="noteRule" />
          <button title={`${tr('undoStep')} (${keyLabel('z')})`} disabled={!undo} onClick={undo}>
            <Undo2 />
          </button>
          <button title={`${tr('redoStep')} (${keyLabel('z', true)})`} disabled={!redo} onClick={redo}>
            <Redo2 />
          </button>
          <button
            data-id="still-clear"
            title={tr('noteWipe')}
            disabled={!shapes.length}
            onClick={() => set([])}
          >
            <Trash2 />
          </button>
          {menu === 'ink' && (
            <div className="stillMenu" role="group" aria-label={tr('noteInk')}>
              <div>
                {stillColors.map((x, i) => (
                  <button
                    key={x}
                    aria-pressed={x === color}
                    title={`${tr(colorNames[i])} (${i + 1})`}
                    onClick={() => setColor(x)}
                  >
                    <i className="noteInk" style={{ background: x }} />
                  </button>
                ))}
              </div>
              <div>
                {stillWidths.map((x, i) => (
                  <button
                    key={x}
                    aria-pressed={x === width}
                    title={tr(widthNames[i])}
                    onClick={() => setWidth(x)}
                  >
                    <i className="stillWidth" style={{ height: x }} />
                  </button>
                ))}
              </div>
            </div>
          )}
          {menu === 'letters' && (
            <div className="stillMenu" role="group" aria-label={tr('lookSize')}>
              <div>
                {stillSizes.map((x) => (
                  <button key={x} aria-pressed={x === letters} onClick={() => setLetters(x)}>
                    {x}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="stillFoot">
          <span>{tr('noteStillHint')}</span>
          <button className="noteText" data-id="still-cancel" onClick={leave}>
            {tr('cancelChoice')}
          </button>
          <button
            className="noteText noteMain"
            data-id="still-done"
            disabled={busy || !src}
            onClick={() => void finish()}
          >
            <Check />
            {tr('noteHand')}
          </button>
        </div>
      </div>
      <Toast raised />
    </>
  )
}
function next<T extends number>(list: readonly T[], now: number, by: number) {
  const at = list.findIndex((x) => x === now) + by
  return list[Math.max(0, Math.min(list.length - 1, at))]
}
/** In the size the picture was taken in, as long as that is not more than can be handed on. */
async function drawnOn(src: string, shapes: Shape[], shownWidth: number) {
  const image = new Image()
  image.src = src
  await image.decode()
  const sheet = document.createElement('canvas')
  const on = sheet.getContext('2d')!
  for (let by = 1; ; by *= 0.7) {
    sheet.width = Math.round(image.naturalWidth * by)
    sheet.height = Math.round(image.naturalHeight * by)
    on.drawImage(image, 0, 0, sheet.width, sheet.height)
    paint(on, shapes, sheet, sheet.width / shownWidth)
    const plain = sheet.toDataURL('image/png')
    if (plain.length <= mostPicture) return plain
    const small = sheet.toDataURL('image/jpeg', 0.92)
    if (small.length <= mostPicture) return small
  }
}
