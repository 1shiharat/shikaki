import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MessageSquarePlus, StickyNote, TriangleAlert } from 'lucide-react'
import {
  alterEdge,
  alterNode,
  beside,
  boxesOf,
  group,
  heading,
  insert,
  move,
  moving,
  paint,
  part,
  remove,
  restack,
  tidy,
  ungroup
} from '../../core/canvas/edit'
import { readCanvas, writeCanvas, type Canvas, type CanvasNode } from '../../core/canvas/file'
import { portOf } from '../../core/canvas/lines'
import { canvasRequest } from '../../core/canvas/request'
import { around, meets, type Box } from '../../core/canvas/snap'
import { carries, filesOf } from '../shell/dragOut'
import { openMenu } from '../shell/menu'
import { toast } from '../shell/toast'
import { keyLabel } from '../shell/tooltip'
import { tr } from '../i18n'
import { Card, type CardHands } from './card'
import { nodeAt, useGestures, type Drawn, type Tool } from './gestures'
import { Ink, Labels, Lines, routeOf, useRoutes } from './lines'
import { draw, keep, look, step, type Sheet, type View } from './store'
import { ChosenBar, Extent, Handles, ToolBar, type Pens } from './tools'

const own = 'application/x-shikaki-canvas'
const sizes: Partial<Record<Tool, { width: number; height: number }>> = {
  note: { width: 240, height: 120 },
  plain: { width: 240, height: 44 },
  rectangle: { width: 180, height: 100 },
  ellipse: { width: 180, height: 120 },
  diamond: { width: 200, height: 140 }
}
const keysOf: Record<string, Tool> = {
  v: 'select',
  h: 'hand',
  n: 'note',
  t: 'plain',
  r: 'rectangle',
  o: 'ellipse',
  d: 'diamond',
  c: 'line',
  p: 'pen',
  e: 'eraser'
}
const newId = () =>
  [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('')
let runs = 0
const none: ReadonlySet<string> = new Set()
// What was chosen last is most likely wanted again, on another canvas as well.
let pens: Pens = { note: '3', pen: undefined, width: 3 }

export function CanvasPane({
  sheet,
  annotate,
  open,
  browse
}: {
  sheet: Sheet
  annotate: (text: string) => void
  open: (file: string) => void
  browse: (url: string) => void
}) {
  const { sid, file, canvas } = sheet
  const surface = useRef<HTMLDivElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [view, showView] = useState<View>(sheet.view ?? { x: 0, y: 0, zoom: 1 })
  const [smooth, setSmooth] = useState(false)
  const [tool, setTool] = useState<Tool>('select')
  const [chosen, choose] = useState<ReadonlySet<string>>(none)
  const [writing, setWriting] = useState<{ id: string; run: number; made: boolean }>()
  const [marks, setMarks] = useState(pens)
  const [held, hold] = useState(false)
  const [over, setOver] = useState('')
  const [dropping, setDropping] = useState(false)
  const [fresh, setFresh] = useState<ReadonlySet<string>>(none)
  const [news, setNews] = useState<string[]>()
  const holding = useRef(false)
  const pointer = useRef<{ x: number; y: number }>(undefined)
  const now = useRef({ canvas, view, writing })
  now.current = { canvas, view, writing }

  // What an agent took out of the file cannot stay chosen.
  const picked = useMemo(() => {
    const known = new Set([...canvas.nodes, ...canvas.edges, ...canvas.ink].map((x) => x.id))
    const left = [...chosen].filter((x) => known.has(x))
    return left.length === chosen.size ? chosen : new Set(left)
  }, [chosen, canvas])
  const change = (next: (canvas: Canvas) => Canvas, run?: number) => draw(sid, file, next, run)
  const pick = (ids: string[]) => choose(new Set(ids))
  function setView(next: View) {
    now.current.view = next
    showView(next)
  }
  const gesture = useGestures({
    surface,
    view,
    setView,
    canvas,
    picked,
    pick,
    tool,
    held: holding,
    change,
    make,
    connect,
    stroke: (points) =>
      change((c) => ({
        ...c,
        ink: [...c.ink, { id: newId(), points, ...(marks.pen && { color: marks.pen }), width: marks.width }]
      })),
    erase: (ids) => change((c) => remove(c, ids))
  })
  const { live, world } = gesture
  // While something is on the move it is shown there, but the file only hears of the place it ends up in.
  const shown = useMemo((): Canvas => {
    if (live?.kind === 'move') return move(canvas, live.ids, live.dx, live.dy)
    if (live?.kind === 'size')
      return { ...canvas, nodes: canvas.nodes.map((x) => (x.id === live.id ? { ...x, ...live.box } : x)) }
    return canvas
  }, [canvas, live])
  const groups = shown.nodes.filter((x) => x.type === 'group')
  const cards = shown.nodes.filter((x) => x.type !== 'group')
  const redrawn = live?.kind === 'line' ? live.line.edge : undefined
  const edges = useMemo(
    () => (redrawn ? shown.edges.filter((x) => x.id !== redrawn) : shown.edges),
    [shown.edges, redrawn]
  )
  const routes = useRoutes(shown.nodes, edges)
  const marked = live?.kind === 'frame' ? new Set([...picked, ...live.ids]) : picked

  useLayoutEffect(() => {
    const el = surface.current!
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  /** Shows a part of the canvas, or all of it, as large as it fits. */
  function fit(boxes: Box[] = boxesOf(now.current.canvas), calm = true, largest = 1) {
    const el = surface.current!
    const box = around(boxes)
    const [width, height] = [el.clientWidth, el.clientHeight]
    if (!width || !height) return
    if (calm) glide()
    if (!box) return setView({ x: width / 2, y: height / 2, zoom: 1 })
    // The strip with the tools lies over the lower edge.
    const zoom = Math.max(
      0.1,
      Math.min(largest, (width - 72) / Math.max(1, box.width), (height - 150) / Math.max(1, box.height))
    )
    setView({
      zoom,
      x: width / 2 - (box.x + box.width / 2) * zoom,
      y: (height - 40) / 2 - (box.y + box.height / 2) * zoom
    })
  }
  function glide() {
    setSmooth(true)
    clearTimeout(glided.current)
    glided.current = setTimeout(() => setSmooth(false), 320)
  }
  const glided = useRef<ReturnType<typeof setTimeout>>(undefined)
  function zoomBy(by: number, at = { x: size.width / 2, y: size.height / 2 }, calm = false) {
    const { x, y, zoom } = now.current.view
    const next = Math.max(0.1, Math.min(4, zoom * by))
    if (calm) glide()
    setView({ zoom: next, x: at.x - ((at.x - x) / zoom) * next, y: at.y - ((at.y - y) / zoom) * next })
  }
  // The first look at a canvas shows all of it. Later ones go on where one was.
  const placed = useRef(!!sheet.view)
  useLayoutEffect(() => {
    if (placed.current || !size.width) return
    placed.current = true
    fit(undefined, false)
    // A large one would be too small to read. It begins where one begins to read.
    const box = around(boxesOf(canvas))
    if (!box || now.current.view.zoom >= 0.45) return
    const zoom = 0.55
    const begin = (start: number, long: number, room: number, edge: number) =>
      long * zoom > room - edge * 2 ? edge - start * zoom : room / 2 - (start + long / 2) * zoom
    setView({
      zoom,
      x: begin(box.x, box.width, size.width, 24),
      y: begin(box.y, box.height, size.height, 60)
    })
  }, [size.width])
  useEffect(() => {
    // What was still waiting when the app went away is written now.
    void keep(sid, file)
    return () => {
      clearTimeout(glided.current)
      look(sid, file, now.current.view)
      void keep(sid, file)
    }
  }, [sid, file])
  useEffect(() => {
    const el = surface.current!
    // The browser would zoom the whole window otherwise, which only a listener of its own can prevent.
    const wheel = (e: WheelEvent) => {
      const text = (e.target as Element).closest('.canvasText, .canvasFile pre, textarea')
      const inside = text?.closest('[data-picked=true], [data-writing]')
      if (!e.ctrlKey && !e.metaKey && inside && text!.scrollHeight > text!.clientHeight + 1) return
      e.preventDefault()
      const lines = e.deltaMode ? 24 : 1
      if (e.ctrlKey || e.metaKey) {
        const box = el.getBoundingClientRect()
        const by = Math.exp(-Math.max(-60, Math.min(60, e.deltaY * lines)) * 0.01)
        return zoomBy(by, { x: e.clientX - box.left, y: e.clientY - box.top })
      }
      const { x, y, zoom } = now.current.view
      const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY]
      setView({ zoom, x: x - dx * lines, y: y - dy * lines })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  useEffect(() => {
    const up = (e: KeyboardEvent | FocusEvent) => {
      if (e instanceof KeyboardEvent && e.code !== 'Space') return
      holding.current = false
      hold(false)
    }
    addEventListener('keyup', up)
    addEventListener('blur', up)
    return () => {
      removeEventListener('keyup', up)
      removeEventListener('blur', up)
    }
  }, [])
  const began = useRef(Date.now())
  useEffect(() => {
    const { ids, at } = sheet.arrived
    if (at < began.current || !ids.length) return
    setFresh(new Set(ids))
    const timer = setTimeout(() => setFresh(none), 2600)
    const { x, y, zoom } = now.current.view
    const seen = { x: -x / zoom, y: -y / zoom, width: size.width / zoom, height: size.height / zoom }
    const boxes = boxesOf(part(canvas, new Set(ids)))
    // An empty canvas has no place to stay at, so it goes along with what is put there.
    if (boxes.length && boxes.length === canvas.nodes.length + canvas.ink.length) fit()
    else if (boxes.length && !boxes.some((b) => meets(b, seen))) setNews(ids)
    return () => clearTimeout(timer)
  }, [sheet.arrived])

  function put(node: Omit<CanvasNode, 'id'>, write = false, more?: (canvas: Canvas, id: string) => Canvas) {
    const id = newId()
    const run = ++runs
    change((c) => {
      const next = { ...c, nodes: [...c.nodes, { id, ...node } as CanvasNode] }
      return more ? more(next, id) : next
    }, run)
    pick([id])
    if (write) setWriting({ id, run, made: true })
    return id
  }
  function make(kind: Tool, box: Box | undefined, at: { x: number; y: number }) {
    const usual = sizes[kind]
    if (!usual) return
    const large = box && box.width * now.current.view.zoom > 16 && box.height * now.current.view.zoom > 16
    const place = large
      ? box
      : { x: at.x - (kind === 'plain' ? 8 : usual.width / 2), y: at.y - usual.height / 2, ...usual }
    const spot = {
      x: Math.round(place.x),
      y: Math.round(place.y),
      width: Math.max(60, Math.round(place.width)),
      height: Math.max(36, Math.round(place.height))
    }
    setTool('select')
    if (kind === 'note')
      put({ type: 'text', text: '', ...spot, ...(marks.note && { color: marks.note }) }, true)
    else put({ type: 'text', text: '', shape: kind as CanvasNode['shape'], ...spot }, true)
  }
  /** A line ends at a card, or at a new one where nothing was. */
  function connect(line: Drawn, at: { x: number; y: number }) {
    setTool('select')
    const { from, to, fromSide, toSide, edge } = line
    const sides = { fromSide, toSide }
    if (edge) {
      if (!from || !to) return
      return change((c) => alterEdge(c, edge, { fromNode: from, toNode: to, ...sides }))
    }
    const link = (c: Canvas, target: string): Canvas => ({
      ...c,
      edges: [
        ...c.edges,
        {
          id: newId(),
          fromNode: from,
          ...(fromSide && { fromSide }),
          toNode: target,
          ...(toSide && { toSide })
        }
      ]
    })
    if (to) return change((c) => link(c, to))
    const start = canvas.nodes.find((x) => x.id === from)
    if (!start || nodeAt(canvas, at)?.id === from) return
    const { width, height } = sizes.note!
    const left = at.x < start.x
    put(
      {
        ...alike(start),
        x: Math.round(left ? at.x - width : at.x),
        y: Math.round(at.y - height / 2),
        width,
        height
      },
      true,
      link
    )
  }
  /** A card that continues another one looks like it. */
  const alike = (x: CanvasNode) => ({
    type: 'text',
    text: '',
    ...(x.color && { color: x.color }),
    ...(x.type === 'text' && x.shape && x.shape !== 'plain' && { shape: x.shape })
  })
  function goOn(id: string) {
    const from = canvas.nodes.find((x) => x.id === id)
    if (!from || from.type === 'group') return
    const like =
      from.type === 'text' ? { width: from.width, height: Math.min(from.height, 120) } : sizes.note!
    const spot = { ...beside(canvas, from, like), ...like }
    put({ ...alike(from), ...spot }, true, (c, to) => ({
      ...c,
      edges: [...c.edges, { id: newId(), fromNode: id, toNode: to }]
    }))
    reach(spot)
  }
  /** Moves the view just far enough that a place can be seen. */
  function reach(box: Box) {
    const { x, y, zoom } = now.current.view
    const el = surface.current!
    const by = (start: number, long: number, room: number, end = 24) =>
      start < 24
        ? 24 - start
        : start + long > room - end
          ? Math.max(24 - start, room - end - start - long)
          : 0
    const dx = by(box.x * zoom + x, box.width * zoom, el.clientWidth)
    const dy = by(box.y * zoom + y, box.height * zoom, el.clientHeight, 76)
    if (!dx && !dy) return
    glide()
    setView({ zoom, x: x + dx, y: y + dy })
  }
  function write(id: string) {
    const node = canvas.nodes.find((x) => x.id === id)
    if (node?.type === 'file') return open(node.file ?? '')
    if (node?.type === 'link') return browse(node.url ?? '')
    pick([id])
    setWriting({ id, run: ++runs, made: false })
  }
  function done(more: boolean) {
    const was = now.current.writing
    if (!was) return
    now.current.writing = undefined
    setWriting(undefined)
    const node = now.current.canvas.nodes.find((x) => x.id === was.id)
    if (was.made && node?.shape === 'plain' && !node.text?.trim())
      return change((c) => remove(c, new Set([was.id])), was.run)
    if (more) goOn(was.id)
    // The field is gone, and the keys should still reach the canvas.
    else
      requestAnimationFrame(() => {
        const el = surface.current
        const card = el?.querySelector<HTMLElement>(`[data-node="${CSS.escape(was.id)}"]`)
        ;(card ?? el)?.focus({ preventScroll: true })
      })
  }
  // Cards are only drawn again when they change, so what they call has to stay the same.
  const latest = useRef<CardHands>(undefined as never)
  latest.current = {
    open,
    browse,
    done,
    write: (id, text, height) =>
      change(
        (c) =>
          c.nodes.some((x) => x.id === id && x.type === 'group')
            ? alterNode(c, id, { label: text || undefined })
            : alterNode(c, id, { text, height: Math.round(height) }),
        now.current.writing?.run
      ),
    focus: (id) => {
      pick([id])
      const node = now.current.canvas.nodes.find((x) => x.id === id)
      if (node) reach(node)
    }
  }
  const hands = useMemo(
    (): CardHands => ({
      open: (x) => latest.current.open(x),
      browse: (x) => latest.current.browse(x),
      done: (x) => latest.current.done(x),
      write: (...x) => latest.current.write(...x),
      focus: (x) => latest.current.focus(x)
    }),
    []
  )
  const label = useCallback(
    (id: string, text: string) =>
      draw(sid, file, (c) => alterEdge(c, id, { label: text || undefined }), now.current.writing?.run),
    [sid, file]
  )
  const labelled = useCallback(() => latest.current.done(false), [])

  const taken = () => moving(canvas, picked)
  function drop() {
    if (!picked.size) return
    change((c) => remove(c, picked))
    pick([])
  }
  function addPiece(piece: Canvas, by: { x: number; y: number }) {
    let ids: string[] = []
    change((c) => {
      const made = insert(c, piece, by, newId)
      ids = made.ids
      return made.canvas
    })
    pick(ids)
  }
  const duplicate = () => {
    const piece = part(canvas, taken())
    if (piece.nodes.length || piece.ink.length) addPiece(piece, { x: 28, y: 28 })
  }
  function frameThem() {
    const id = newId()
    const run = ++runs
    if (!part(canvas, picked).nodes.length) return
    change((c) => group(c, picked, id), run)
    pick([id])
    setWriting({ id, run, made: true })
  }
  const takeBack = (back: boolean) => {
    const boxes = boxesOf(part(now.current.canvas, new Set(step(sid, file, back))))
    const { x, y, zoom } = now.current.view
    const seen = { x: -x / zoom, y: -y / zoom, width: size.width / zoom, height: size.height / zoom }
    if (boxes.length && !boxes.some((b) => meets(b, seen))) reach(around(boxes)!)
  }
  const ask = (some?: ReadonlySet<string>) => {
    let about = some && part(canvas, some)
    // A line on its own is worth asking about as well.
    if (about && some)
      about = { ...about, edges: canvas.edges.filter((x) => some.has(x.id) || about!.edges.includes(x)) }
    annotate(
      canvasRequest(file, about, {
        lead: tr(canvas.nodes.length ? 'canvasLead' : 'canvasLeadEmpty'),
        chosen: tr('canvasChosen'),
        format: tr(canvas.nodes.length ? 'canvasFormat' : 'canvasNewFormat')
      })
    )
    toast(tr('draftAdded'), { kind: 'done' })
  }

  const middle = () => {
    const { x, y, zoom } = now.current.view
    return pointer.current ?? { x: (size.width / 2 - x) / zoom, y: (size.height / 2 - y) / zoom }
  }
  async function addPictures(list: File[], at: { x: number; y: number }) {
    const pictures = list.filter((x) => /^image\/(png|jpeg|webp|gif)$/.test(x.type))
    if (!pictures.length) return toast(tr('canvasOnlyPictures'))
    const spot = { ...at }
    for (const x of pictures.slice(0, 12)) {
      try {
        const data = await new Promise<string>((ok, no) => {
          const reader = new FileReader()
          reader.onload = () => ok(String(reader.result))
          reader.onerror = () => no(reader.error)
          reader.readAsDataURL(x)
        })
        const { naturalWidth: w, naturalHeight: h } = await new Promise<HTMLImageElement>((ok, no) => {
          const image = new window.Image()
          image.onload = () => ok(image)
          image.onerror = () => no(Error('Image'))
          image.src = data
        })
        const name = await window.shikaki.call('keepPicture', { sid, file, data })
        const by = Math.min(1, 360 / w, 360 / h)
        const width = Math.max(40, Math.round(w * by))
        const height = Math.max(30, Math.round(h * by))
        put({
          type: 'file',
          file: name,
          x: Math.round(spot.x - width / 2),
          y: Math.round(spot.y - height / 2),
          width,
          height
        })
        spot.x += width + 24
      } catch {
        toast(tr('pictureFailed'), { kind: 'error' })
      }
    }
  }
  function addFiles(names: string[], at: { x: number; y: number }) {
    names.forEach((name, i) =>
      put({
        type: 'file',
        file: name,
        x: Math.round(at.x - 160 + i * 28),
        y: Math.round(at.y - 110 + i * 28),
        width: 320,
        height: 220
      })
    )
  }
  function addText(text: string, at: { x: number; y: number }) {
    const link = /^https?:\/\/\S+$/i.test(text)
    const box = link ? { width: 280, height: 86 } : { width: 280, height: 120 }
    const spot = { x: Math.round(at.x - box.width / 2), y: Math.round(at.y - box.height / 2), ...box }
    if (link) return void put({ type: 'link', url: text, ...spot })
    // Without a height it gets the one its text needs.
    const [node] = readCanvas(
      JSON.stringify({ nodes: [{ type: 'text', text, x: spot.x, y: spot.y, width: 280 }] })
    )!.nodes
    const { id: _, ...rest } = node
    put(rest)
  }

  const typing = (e: { target: EventTarget }) => (e.target as Element).closest('input, textarea')
  function keys(e: React.KeyboardEvent) {
    if (typing(e) || e.nativeEvent.isComposing) return
    const command = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()
    const act = (what: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      what()
    }
    const [one] = picked
    if (command) {
      if (key === 'z') return act(() => takeBack(!e.shiftKey))
      if (key === 'y' && !e.metaKey) return act(() => takeBack(false))
      if (key === 'a') return act(() => pick([...canvas.nodes, ...canvas.ink].map((x) => x.id)))
      if (key === 'd' && picked.size) return act(duplicate)
      if (key === 'g' && picked.size)
        return act(() => (e.shiftKey ? change((c) => ungroup(c, picked)) : frameThem()))
      if (key === 'enter' && picked.size === 1) return act(() => goOn(one))
      return
    }
    // A button keeps the keys that press it.
    if ((e.target as Element).closest('button') && [' ', 'enter'].includes(key)) return
    if (e.shiftKey && e.code === 'Digit1') return act(() => fit())
    if (e.shiftKey && e.code === 'Digit2' && picked.size)
      return act(() => fit(boxesOf(part(canvas, taken())), true, 1.5))
    if (key === ' ') {
      return act(() => {
        holding.current = true
        hold(true)
      })
    }
    if (key === 'escape') {
      if (live) return act(gesture.cancel)
      if (tool !== 'select') return act(() => setTool('select'))
      if (picked.size) return act(() => pick([]))
      return
    }
    if ((key === 'backspace' || key === 'delete') && picked.size) return act(drop)
    if ((key === 'enter' || key === 'f2') && picked.size === 1 && !canvas.ink.some((x) => x.id === one))
      return act(() => write(one))
    if (key.startsWith('arrow') && picked.size) {
      const by = e.shiftKey ? 10 : 1
      const [dx, dy] = { arrowleft: [-by, 0], arrowright: [by, 0], arrowup: [0, -by], arrowdown: [0, by] }[
        key
      ]!
      // A held key is one step.
      if (!e.repeat) nudge.current = ++runs
      return act(() => change((c) => move(c, taken(), dx, dy), nudge.current))
    }
    if (e.altKey || e.shiftKey) return
    if (key === '[' || key === ']')
      return picked.size ? act(() => change((c) => restack(c, picked, key === ']'))) : undefined
    if (key === '+' || key === '=') return act(() => zoomBy(1.25, undefined, true))
    if (key === '-') return act(() => zoomBy(0.8, undefined, true))
    const next = Object.hasOwn(keysOf, key) ? keysOf[key] : undefined
    if (next) act(() => setTool(next))
  }
  const nudge = useRef(0)
  // A button that did its work may be gone, and the focus with it. The keys go on working nevertheless.
  const inside = useRef(false)
  useEffect(() => {
    if (inside.current && document.activeElement === document.body)
      surface.current?.focus({ preventScroll: true })
  })
  const onCopy = (e: React.ClipboardEvent, cut: boolean) => {
    if (typing(e) || !picked.size) return
    const piece = part(canvas, taken())
    if (!piece.nodes.length && !piece.ink.length) return
    e.preventDefault()
    e.stopPropagation()
    e.clipboardData.setData(own, writeCanvas(piece))
    e.clipboardData.setData(
      'text/plain',
      piece.nodes.map((x) => x.text ?? x.url ?? x.file ?? x.label ?? '').join('\n\n')
    )
    if (cut) drop()
  }
  function onPaste(e: React.ClipboardEvent) {
    if (typing(e)) return
    e.preventDefault()
    e.stopPropagation()
    const { clipboardData: data } = e
    const at = middle()
    const piece = data.getData(own) && readCanvas(data.getData(own))
    if (piece) {
      const box = around(boxesOf(piece))
      if (!box) return
      const same = Math.abs(at.x - box.x - box.width / 2) < 20 && Math.abs(at.y - box.y - box.height / 2) < 20
      return addPiece(piece, {
        x: Math.round(at.x - box.x - box.width / 2) + (same ? 28 : 0),
        y: Math.round(at.y - box.y - box.height / 2) + (same ? 28 : 0)
      })
    }
    if (data.files.length) return void addPictures([...data.files], at)
    const text = data.getData('text/plain').trim()
    if (text) addText(text.slice(0, 100000), at)
  }

  const nodesPicked = canvas.nodes.filter((x) => picked.has(x.id))
  const orderMenu = (e: Parameters<typeof openMenu>[0]) =>
    openMenu(e, [
      picked.size === 1 &&
        nodesPicked[0]?.type === 'text' && {
          label: tr('canvasHeading'),
          id: 'canvasHeading',
          checked: /^#\s/.test(nodesPicked[0].text ?? '') || undefined,
          run: () =>
            change((c) => alterNode(c, nodesPicked[0].id, { text: heading(nodesPicked[0].text ?? '') }))
        },
      picked.size === 1 &&
        !!nodesPicked[0] &&
        nodesPicked[0].type !== 'group' && {
          label: tr('canvasNext'),
          id: 'canvasNext',
          hint: keyLabel('↵'),
          run: () => goOn(nodesPicked[0].id)
        },
      { label: tr('canvasCopy'), id: 'canvasCopy', hint: keyLabel('d'), run: duplicate },
      '-',
      nodesPicked.length > 0 && {
        label: tr('canvasFront'),
        hint: ']',
        run: () => change((c) => restack(c, picked, true))
      },
      nodesPicked.length > 0 && {
        label: tr('canvasBack'),
        hint: '[',
        run: () => change((c) => restack(c, picked, false))
      },
      nodesPicked.length > 1 && {
        label: tr('canvasTidy'),
        id: 'canvasTidy',
        run: () => change((c) => tidy(c, picked))
      },
      nodesPicked.length > 0 && {
        label: tr('canvasFrame'),
        id: 'canvasFrame',
        hint: keyLabel('g'),
        run: frameThem
      },
      nodesPicked.some((x) => x.type === 'group') && {
        label: tr('canvasUnframe'),
        id: 'canvasUnframe',
        hint: keyLabel('g', true),
        run: () => change((c) => ungroup(c, picked))
      },
      '-',
      { label: tr('canvasAsk'), id: 'canvasAskThese', icon: <MessageSquarePlus />, run: () => ask(taken()) },
      '-',
      { label: tr('canvasRemove'), id: 'canvasRemove', danger: true, hint: '⌫', run: drop }
    ])
  function context(e: React.MouseEvent) {
    if (typing(e)) return
    const target = e.target as Element
    const id =
      target.closest<HTMLElement>('[data-node]')?.dataset.node ??
      target.closest<HTMLElement>('[data-edge]')?.dataset.edge ??
      target.closest<HTMLElement>('[data-ink]')?.dataset.ink
    if (id) {
      if (!picked.has(id)) {
        choose(new Set([id]))
        // The menu is about what is under the pointer, which is only chosen from the next picture on.
        e.preventDefault()
        const at = { x: e.clientX, y: e.clientY }
        return void setTimeout(() => menu.current(at), 0)
      }
      return orderMenu(e)
    }
    const at = world(e)
    openMenu(e, [
      {
        label: tr('canvasNote'),
        id: 'canvasHere',
        hint: 'N',
        icon: <StickyNote />,
        run: () => make('note', undefined, at)
      },
      { label: tr('canvasText'), hint: 'T', run: () => make('plain', undefined, at) },
      { label: tr('canvasPicture'), run: () => files.current?.click() },
      '-',
      canvas.nodes.length > 1 && { label: tr('canvasTidyAll'), id: 'canvasTidyAll', run: tidyAll },
      { label: tr('canvasFit'), hint: '⇧1', run: () => fit() },
      '-',
      { label: tr('canvasAskAll'), icon: <MessageSquarePlus />, run: () => ask() }
    ])
  }
  const menu = useRef<(at: { x: number; y: number }) => void>(() => undefined)
  menu.current = orderMenu
  function tidyAll() {
    change((c) => tidy(c))
    requestAnimationFrame(() => fit())
  }

  const line = live?.kind === 'line' ? live : undefined
  const drawnLine = line && lineNow(line, shown)
  const near = tool === 'select' || tool === 'line' ? shown.nodes.find((x) => x.id === over) : undefined
  const calm = !live && !writing
  const single = picked.size === 1 ? shown.nodes.find((x) => picked.has(x.id)) : undefined
  const lineOf = picked.size === 1 ? routes.find((x) => picked.has(x.edge.id)) : undefined
  const chosenBoxes = [
    ...boxesOf(part(shown, picked)),
    // The way of a line can be long. What belongs to it is found at its middle.
    ...routes.filter((x) => picked.has(x.edge.id)).map((x) => ({ ...x.middle, width: 0, height: 0 }))
  ]
  const empty = !canvas.nodes.length && !canvas.ink.length && !canvas.edges.length
  const { x, y, zoom } = view
  return (
    <section
      className="canvasPane"
      aria-label={tr('canvas')}
      data-tool={held ? 'hand' : tool}
      data-live={live?.kind}
      onKeyDown={keys}
      onFocus={() => (inside.current = true)}
      onBlur={(e) => (inside.current = !!e.relatedTarget && e.currentTarget.contains(e.relatedTarget))}
      onCopy={(e) => onCopy(e, false)}
      onCut={(e) => onCopy(e, true)}
      onPaste={onPaste}
    >
      <div
        ref={surface}
        className="canvasSurface"
        tabIndex={0}
        role="group"
        aria-label={tr('canvas')}
        data-dropping={dropping}
        style={
          {
            '--step': (zoom < 0.4 ? 96 : 24) * zoom + 'px',
            '--x': x + 'px',
            '--y': y + 'px'
          } as React.CSSProperties
        }
        onPointerDown={gesture.down}
        onPointerMove={(e) => {
          pointer.current = world(e)
          if (live) return
          const id = (e.target as Element).closest<HTMLElement>('[data-node]')?.dataset.node ?? ''
          if (id !== over) setOver(id)
        }}
        onPointerLeave={() => {
          pointer.current = undefined
          if (!live) setOver('')
        }}
        onAuxClick={(e) => e.preventDefault()}
        onContextMenu={context}
        onDoubleClick={(e) => {
          if (typing(e) || tool !== 'select' || (e.target as Element).closest('button, a')) return
          const target = e.target as Element
          const id = target.closest<HTMLElement>('[data-node]')?.dataset.node
          const edge = target.closest<HTMLElement>('[data-edge]')?.dataset.edge
          if (edge) return write(edge)
          if (target.closest('[data-ink]')) return
          const node = canvas.nodes.find((n) => n.id === id)
          if (node && (node.type !== 'group' || target.closest('.canvasLabel'))) return write(node.id)
          make('note', undefined, world(e))
        }}
        onDragOver={(e) => {
          e.stopPropagation()
          if (
            !carries(e.dataTransfer, sid) &&
            !e.dataTransfer.types.some((t) => /^(Files|text\/plain)$/.test(t))
          )
            return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setDropping(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDropping(false)
          const at = world(e)
          const mine = filesOf(e.dataTransfer, sid)
          if (mine.length) return addFiles(mine, at)
          if (e.dataTransfer.files.length) return void addPictures([...e.dataTransfer.files], at)
          const text = e.dataTransfer.getData('text/plain').trim()
          if (text) addText(text.slice(0, 100000), at)
        }}
      >
        <div
          className="canvasWorld"
          data-smooth={smooth}
          style={
            {
              transform: `translate(${x}px, ${y}px) scale(${zoom})`,
              '--far': 1 / Math.max(0.3, Math.min(1, zoom))
            } as React.CSSProperties
          }
        >
          {groups.map((node) => (
            <Card
              key={node.id}
              {...{ node, sid, hands }}
              picked={marked.has(node.id)}
              writing={writing?.id === node.id}
              fresh={fresh.has(node.id)}
            />
          ))}
          <Lines {...{ routes, fresh }} picked={marked} />
          {cards.map((node) => (
            <Card
              key={node.id}
              {...{ node, sid, hands }}
              picked={marked.has(node.id)}
              writing={writing?.id === node.id}
              fresh={fresh.has(node.id)}
            />
          ))}
          <Ink
            strokes={shown.ink}
            picked={marked}
            fresh={fresh}
            hidden={live?.kind === 'erase' ? live.ids : undefined}
          />
          <Labels routes={routes} writing={writing?.id} write={label} done={labelled} />
          {drawnLine && (
            <svg className="canvasLines" aria-hidden>
              <g data-picked="true">
                <path d={drawnLine} />
              </g>
            </svg>
          )}
          {live?.kind === 'ink' && (
            <Ink
              strokes={[{ id: 'now', points: live.points, color: marks.pen, width: marks.width }]}
              picked={none}
              fresh={none}
            />
          )}
        </div>
        <Handles
          {...{ view, live }}
          nodes={shown.nodes.filter((n) => marked.has(n.id))}
          strokes={shown.ink.filter((s) => marked.has(s.id))}
          single={calm || live?.kind === 'size' ? single : undefined}
          ports={
            calm && !held
              ? (near ?? single)
              : line
                ? shown.nodes.find((n) => n.id === targetOf(line))
                : undefined
          }
          route={calm ? lineOf : undefined}
        />
        {empty && !writing && !live && (
          <div className="canvasEmpty">
            <p>{tr('canvasEmpty')}</p>
            <button data-id="canvasAskAll" onClick={() => ask()}>
              <MessageSquarePlus />
              {tr('canvasAskEmpty')}
            </button>
          </div>
        )}
      </div>
      {sheet.failed && (
        <div className="canvasNotice" role="alert">
          <TriangleAlert />
          {tr('saveFailed')}
          <button data-id="canvasRetry" onClick={() => void keep(sid, file)}>
            {tr('canvasRetry')}
          </button>
        </div>
      )}
      {news && !sheet.failed && (
        <div className="canvasNotice" role="status">
          {tr('canvasNews').replace('{n}', () => String(news.length))}
          <button
            data-id="canvasSee"
            onClick={() => {
              const boxes = boxesOf(part(canvas, new Set(news)))
              if (boxes.length) fit(boxes)
              setFresh(new Set(news))
              setTimeout(() => setFresh(none), 2600)
              setNews(undefined)
            }}
          >
            {tr('canvasSee')}
          </button>
        </div>
      )}
      {calm && chosenBoxes.length > 0 && (
        <ChosenBar
          box={around(chosenBoxes)!}
          {...{ view, size, canvas, picked, change }}
          color={(color) => {
            change((c) => paint(c, picked, color))
            if (nodesPicked.some((n) => n.type === 'text' && !n.shape)) setPens({ ...marks, note: color })
          }}
          ask={() => ask(taken())}
          write={write}
          frame={frameThem}
          more={orderMenu}
          drop={drop}
        />
      )}
      <ToolBar
        {...{ tool, setTool, marks }}
        setMarks={setPens}
        undo={sheet.undo.length > 0}
        redo={sheet.redo.length > 0}
        step={takeBack}
        picture={() => files.current?.click()}
        ask={() => ask()}
      />
      <Extent {...{ zoom, zoomBy }} fit={() => fit()} reset={() => zoomBy(1 / zoom, undefined, true)} />
      <input
        ref={files}
        type="file"
        hidden
        multiple
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          const list = [...(e.target.files ?? [])]
          e.target.value = ''
          if (list.length)
            void addPictures(list, { x: (size.width / 2 - x) / zoom, y: (size.height / 2 - y) / zoom })
        }}
      />
    </section>
  )
  function setPens(next: Pens) {
    pens = next
    setMarks(next)
  }
}
type LiveLine = Extract<NonNullable<ReturnType<typeof useGestures>['live']>, { kind: 'line' }>
const targetOf = ({ line, fixed }: LiveLine) => (fixed === 'from' ? line.to : line.from)
/** The line that hangs on the hand: from the card it is fixed to, to a card below it or just to the hand. */
function lineNow(live: LiveLine, { nodes }: Canvas) {
  const { line, fixed, at } = live
  const fixedNode = nodes.find((x) => x.id === (fixed === 'from' ? line.from : line.to))
  const target = nodes.find((x) => x.id === targetOf(live))
  if (!fixedNode) return
  const loose: Box = target ?? { x: at.x, y: at.y, width: 0, height: 0 }
  const edge = { id: '', fromNode: '', toNode: '', fromSide: line.fromSide, toSide: line.toSide }
  const route = fixed === 'from' ? routeOf(edge, fixedNode, loose) : routeOf(edge, loose, fixedNode)
  if (!target && route) {
    // Without a card there is no side to arrive at.
    const side = fixed === 'from' ? route.from : route.to
    const start = portOf(fixedNode, side)
    return `M${start.x} ${start.y}L${at.x} ${at.y}`
  }
  return route?.path
}
