import { clipboard, type NativeImage } from 'electron'
import { randomUUID } from 'node:crypto'
import { most, pageOf, type Note } from '../../core/notes/shape'
import {
  noteAsks,
  type Found,
  type Handed,
  type NoteAsk,
  type NoteMode,
  type NotePayload,
  type NoteReplies,
  type NoteRoom,
  type NoteState,
  type Saved
} from '../../shared/notes'
import { openable } from '../../core/browser/address'
import { noteBook, type NotePlace } from './noteBook'
import { nameOf, noteDrafts, type Doc } from './noteDrafts'
import { noteHand, type Took } from './noteHand'
import { noteLayer, type NoteLayer } from './noteLayer'
import { cutOut, fitted, fromData, laidOver, notePictures } from './notePictures'
import type { Site, ViewState } from './pages'

const taking = 2000
type Layer = NoteLayer & {
  doc: Doc
  /** The page is on its way from one to the next. Until then nobody can say which one answers. */
  between: boolean
  arrivals: number
  /** What is being written in it. */
  draft?: string
  still?: string
}
type Session = { site: Site; mode: NoteMode; layers: Map<ViewState, Layer> }
type Asked<K extends NoteAsk> = import('zod').z.output<(typeof noteAsks)[K]>

const late = <T>(work: Promise<T>, ms: number) =>
  new Promise<T | undefined>((ok) => {
    const timer = setTimeout(() => ok(undefined), ms)
    void work.then(ok, () => ok(undefined)).finally(() => clearTimeout(timer))
  })
export const shoot = (wc: Electron.WebContents) =>
  late(wc.capturePage(undefined, { stayHidden: true }), taking).then((image) =>
    image && !image.isEmpty() ? image : undefined
  )

/** Writing notes on pages: where it goes on, what was kept, and how it gets into a conversation. */
export function noteDesk(options: {
  win: Electron.BrowserWindow
  file: string
  events: (kind: 'notesReady', value: { sid: number; token: string }) => void
  /** The bar above the page shows that it goes on. */
  changed: (site: Site) => void
  /** The keys of the app also work above a page. */
  pressed: (site: Site, event: Electron.Event, input: Electron.Input) => void
  visit: (site: Site, url: string) => void
}) {
  const { win } = options
  const book = noteBook(options.file)
  const pictures = notePictures()
  const drafts = noteDrafts()
  const handing = noteHand(pictures, options.events)
  const sessions = new Map<Site, Session>()

  const hostOf = (url: string) => (openable(url) ? new URL(url).host : '')
  function docOf(site: Site, entry: ViewState) {
    const url = entry.wc.isDestroyed() ? '' : entry.wc.getURL()
    const origin = openable(url) ? new URL(url).origin : ''
    const place: NotePlace = { profile: site.profile, origin, secret: site.secret }
    return drafts.doc({ url, place, screen: entry.screen })
  }
  /** What somebody is writing at the moment, in whichever tab. */
  const taken = () =>
    new Set([...sessions.values()].flatMap((x) => [...x.layers.values()].flatMap((l) => l.draft ?? [])))
  function stateOf({ mode }: Session, { doc, entry, still }: Layer): NoteState {
    const notes = book.of(doc.place).map((x) => {
      const { all, cut } = pictures.of(x.id)
      return { ...x, thumb: pictures.thumb(x.id), pictures: all.length, cut: !!cut }
    })
    return {
      mode,
      url: doc.url,
      host: hostOf(doc.url),
      doc: doc.number,
      screen: entry.screen,
      notes,
      waiting: drafts.waiting(doc.place, taken()),
      still
    }
  }
  const tell = (session: Session, layer: Layer) =>
    layer.tell({ kind: 'state', state: stateOf(session, layer) })
  /** The same site can be open several times. */
  function refresh(place: NotePlace) {
    for (const session of sessions.values())
      for (const layer of session.layers.values())
        if (!layer.between && nameOf(layer.doc.place) === nameOf(place)) tell(session, layer)
  }
  function kept(place: NotePlace, notes: Note[]) {
    book.put(place, notes)
    refresh(place)
  }

  // ── Above which pages ────────────────────────────────────────────────────────────────
  async function prepare(session: Session, layer: Layer) {
    if (session.mode === 'notes') return layer.enter()
    await layer.leave()
    const image = await shoot(layer.entry.wc)
    layer.still = image?.toDataURL()
  }
  function add(session: Session, entry: ViewState) {
    const layer: Layer = Object.assign(noteLayer(win, entry), {
      doc: docOf(session.site, entry),
      between: true,
      arrivals: 0
    })
    session.layers.set(entry, layer)
    layer.wc.ipc.handle('notes', (event, ask: unknown, payload: unknown) => {
      if (event.senderFrame !== layer.wc.mainFrame) throw Error('Sender')
      return answer(session, layer, ask, payload)
    })
    layer.wc.on('before-input-event', (event, input) => {
      if (!ownKey(input)) options.pressed(session.site, event, input)
    })
    return layer
  }
  function remove(session: Session, entry: ViewState) {
    const layer = session.layers.get(entry)
    session.layers.delete(entry)
    void layer?.leave()
    layer?.remove()
  }
  /** Keys that belong to writing and never to the app. Everything else goes on to it. */
  function ownKey(input: Electron.Input) {
    const key = input.key.toLowerCase()
    if (!(process.platform === 'darwin' ? input.meta : input.control) || input.alt) return false
    return ['z', 'c', 'v', 'a', 'x', 'enter'].includes(key) || (input.shift && ['e', 'd'].includes(key))
  }
  /** Another page stands there from now on. What was being written stays with the one before. */
  function settle(session: Session, layer: Layer) {
    layer.doc = docOf(session.site, layer.entry)
    layer.draft = undefined
    layer.between = false
    tell(session, layer)
  }
  async function arrive(session: Session, layer: Layer) {
    const arrival = ++layer.arrivals
    layer.between = true
    try {
      await prepare(session, layer)
    } catch {
      // The page went away again. The next one starts anew.
      return
    }
    const gone = sessions.get(session.site) !== session || layer.wc.isDestroyed()
    if (!gone && arrival === layer.arrivals) settle(session, layer)
  }
  /** Follows the frames of a site after they were moved, hidden, added or taken away. */
  function place(site: Site) {
    const session = sessions.get(site)
    if (!session) return
    for (const entry of [...session.layers.keys()]) if (!site.frames.includes(entry)) remove(session, entry)
    for (const entry of site.frames) {
      const known = session.layers.get(entry)
      const layer = known ?? add(session, entry)
      if (!known) void arrive(session, layer)
      layer.place(site.visible && site.full !== entry)
    }
  }
  async function begin(site: Site, mode: NoteMode) {
    const before = sessions.get(site)
    if (before?.mode === mode) return true
    if (before) end(site, false)
    const session: Session = { site, mode, layers: new Map() }
    sessions.set(site, session)
    site.noting = mode
    try {
      for (const entry of site.frames) add(session, entry)
      const layers = [...session.layers.values()]
      await Promise.all(layers.flatMap((x) => [x.loaded, prepare(session, x)]))
    } catch {
      if (sessions.get(site) === session) end(site)
      return false
    }
    if (sessions.get(site) !== session) return false
    for (const layer of session.layers.values()) settle(session, layer)
    place(site)
    options.changed(site)
    const [first] = session.layers.values()
    if (site.visible && win.isFocused() && !first.wc.isDestroyed()) first.wc.focus()
    return true
  }
  function end(site: Site, tellAbout = true) {
    const session = sessions.get(site)
    if (!session) return
    sessions.delete(site)
    site.noting = undefined
    const focused = [...session.layers.values()].some((x) => !x.wc.isDestroyed() && x.wc.isFocused())
    for (const entry of [...session.layers.keys()]) remove(session, entry)
    const { wc } = site.frames[0] ?? {}
    if (focused && site.visible && wc && !wc.isDestroyed()) wc.focus()
    if (tellAbout) options.changed(site)
  }

  // ── What is being written ────────────────────────────────────────────────────────────
  function foundAs(layer: Layer, id: string): Found | undefined {
    const draft = drafts.get(id)
    if (!draft) return
    layer.draft = id
    refresh(draft.at.place)
    return {
      draft: draft.now,
      pictures: pictures.of(id).more,
      old: draft.from?.more ?? [],
      note: draft.from?.note
    }
  }
  function arrived({ mode }: Session, layer: Layer, { doc, open }: Asked<'arrived'>) {
    if (doc !== layer.doc.number) return { shapes: [] }
    const waits = mode === 'notes' && drafts.of(layer.doc, taken(), open)
    return { found: waits ? foundAs(layer, waits.now.id) : undefined, shapes: drafts.sketched(layer.doc) }
  }
  function hold(_: Session, layer: Layer, { doc, draft, pictures: more }: Asked<'hold'>) {
    const known = drafts.get(draft.id)
    const at = known?.at ?? drafts.docOf(doc)
    if (!at) throw Error('Page')
    const note = known ? undefined : book.of(at.place).find((x) => x.id === draft.note)
    const { cut, more: old } = pictures.of(note?.id ?? '')
    drafts.put(draft, at, note && { note, cut, more: old })
    if (!known && doc === layer.doc.number) layer.draft = draft.id
    return { room: !more || pictures.put(draft.id, nameOf(at.place), more) }
  }
  function letGo(id: string) {
    const draft = drafts.get(id)
    for (const session of sessions.values())
      for (const layer of session.layers.values()) if (layer.draft === id) layer.draft = undefined
    drafts.drop(id)
    pictures.drop([id])
    if (draft) refresh(draft.at.place)
  }
  function resume({ site }: Session, layer: Layer, { id }: Asked<'resume'>) {
    const draft = drafts.get(id)
    if (!draft || taken().has(id)) return
    if (pageOf(draft.at.url) === pageOf(layer.doc.url)) return foundAs(layer, id)
    options.visit(site, draft.at.url)
  }

  // ── What was written ─────────────────────────────────────────────────────────────────
  async function cut(layer: Layer) {
    try {
      const part = await layer.ask({ do: 'still', on: true })
      const image = part && (await shoot(layer.entry.wc))
      const found = part && image && cutOut(image, part)
      return found ? fitted(found) : undefined
    } catch {
      return undefined
    } finally {
      await layer.ask({ do: 'still', on: false }).catch(() => undefined)
    }
  }
  /** Comes after the note is kept, because the page may be gone before it can be taken. */
  async function illustrate(layer: Layer, { id }: Note) {
    const { doc } = layer
    const stays = () => layer.doc === doc && !layer.between
    const src = await layer.line(async () => (stays() ? cut(layer) : undefined))
    if (!book.of(doc.place).some((x) => x.id === id)) return
    if (!src || !stays()) return layer.tell({ kind: 'plain' })
    pictures.cut(id, nameOf(doc.place), src)
    refresh(doc.place)
  }
  const troubleOf = (place: NotePlace): Saved['why'] =>
    book.of(place).length >= most.notes ? 'full' : book.room(place) ? undefined : 'sites'
  /** First of all it is kept. Nothing that the page does can come before that. */
  function save(_: Session, layer: Layer, { id, draft, facts }: Asked<'save'>): Saved {
    const written = drafts.get(id)
    if (!written?.at.place.origin) throw Error('Draft')
    const { place, url, screen } = written.at
    const why = troubleOf(place)
    if (why) return { why }
    const targets = draft.targets.map((x) => (x.kind === 'element' ? { ...x, ref: undefined } : x))
    const note: Note = {
      ...draft,
      targets,
      id: randomUUID(),
      made: Date.now(),
      url: url.slice(0, 4096),
      facts,
      ...(screen && { screen })
    }
    const here = layer.draft === id
    const { more } = pictures.of(id)
    letGo(id)
    pictures.put(note.id, nameOf(place), more)
    if (here) void illustrate(layer, note)
    else layer.tell({ kind: 'plain' })
    kept(place, [...book.of(place), note])
    return {}
  }
  function rewrite(_: Session, __: Layer, { id }: Asked<'rewrite'>): Saved {
    const draft = drafts.get(id)
    const comment = draft?.now.comment.trim()
    if (!draft?.from || !comment) throw Error('Draft')
    const { now, from, at } = draft
    const { place } = at
    const more = [...now.keep.flatMap((i) => from.more[i] ?? []), ...pictures.of(id).more]
    const notes = book.of(place)
    const again = !notes.some((x) => x.id === from.note.id)
    const why = again ? troubleOf(place) : undefined
    if (why) return { why }
    const note = { ...from.note, comment, ...(again && { id: randomUUID(), made: Date.now() }) }
    letGo(id)
    pictures.put(note.id, nameOf(place), more.slice(0, most.pictures))
    if (again && from.cut) pictures.cut(note.id, nameOf(place), from.cut)
    kept(place, again ? [...notes, note] : notes.map((x) => (x.id === note.id ? note : x)))
    return { again }
  }
  function drop(place: NotePlace, ids?: string[]) {
    const notes = book.of(place)
    const gone = notes.filter((x) => !ids || ids.includes(x.id)).map((x) => x.id)
    pictures.drop(gone)
    kept(
      place,
      notes.filter((x) => !gone.includes(x.id))
    )
  }

  // ── Into the conversation ────────────────────────────────────────────────────────────
  async function hand({ site, layers }: Session, layer: Layer): Promise<Handed> {
    const { place, url } = layer.doc
    // A picture that is still being taken belongs to it.
    await Promise.all(
      [...layers.values()].map((x) =>
        late(
          x.line(async () => undefined),
          taking * 2
        )
      )
    )
    const { handed, gone } = await handing.notes(site.sid, book.of(place), hostOf(url), () =>
      shoot(layer.entry.wc)
    )
    // Something may have been written while the window was busy.
    drop(place, gone)
    return handed
  }
  async function drawn({ site }: Session, layer: Layer, src: string) {
    const image = fromData(src)
    if (!image) throw Error('Picture')
    const { doc } = layer
    const handed = await handing.drawing(site.sid, image)
    if (handed.count) drafts.sketch(doc, [])
    return handed
  }

  // ── Asked by the layer ───────────────────────────────────────────────────────────────
  const roll = (layer: Layer, { dx, dy, ...at }: Asked<'wheel'>) =>
    layer.entry.wc.sendInputEvent({
      type: 'mouseWheel',
      ...layer.spot(at),
      deltaX: -dx,
      deltaY: -dy,
      canScroll: true,
      hasPreciseScrollingDeltas: true
    })
  async function onPage(layer: Layer, { doc, command }: Asked<'page'>) {
    // A question waits while a page loads, and would then be answered by the next one.
    const stays = () => doc === layer.doc.number && !layer.between
    if (!stays()) throw Error('Moved')
    // The page shows what it does under a pointer, but it never hears of a click.
    if (command.do === 'over') layer.entry.wc.sendInputEvent({ type: 'mouseMove', ...layer.spot(command) })
    // A click has to see the numbers, which are out of sight while a picture is taken.
    const passing = command.do === 'away' || (command.do === 'over' && command.frame !== false)
    const answer = await (passing ? layer.ask(command) : layer.line(() => layer.ask(command)))
    if (!stays()) throw Error('Moved')
    return answer
  }
  const answers: {
    [K in NoteAsk]: (s: Session, l: Layer, p: Asked<K>) => NoteReplies[K] | Promise<NoteReplies[K]>
  } = {
    hello: stateOf,
    page: (_, layer, p) => onPage(layer, p),
    arrived,
    hold,
    letGo: (_, __, { id }) => letGo(id),
    resume,
    sketch(_, __, { doc, shapes }) {
      const at = drafts.docOf(doc)
      if (at) drafts.sketch(at, shapes)
    },
    save,
    rewrite,
    remove: (_, { doc }, { id }) => drop(doc.place, [id]),
    clear: (_, { doc }) => drop(doc.place),
    pictures: (_, __, { id }) => pictures.of(id).all,
    open({ site }, { doc }, { url }) {
      if (book.of(doc.place).some((x) => x.url === url)) options.visit(site, url)
    },
    hand,
    drawn: (session, layer, p) => drawn(session, layer, p.picture),
    copy: (_, __, { text }) => clipboard.writeText(text),
    wheel: (_, layer, p) => roll(layer, p),
    end: ({ site }) => end(site),
    swap: ({ site }, _, { mode }) => void begin(site, mode)
  }
  function answer(session: Session, layer: Layer, ask: unknown, payload: unknown) {
    const on = sessions.get(session.site) === session && session.layers.get(layer.entry) === layer
    if (!on || typeof ask !== 'string' || !Object.hasOwn(noteAsks, ask)) throw Error('IPC')
    const name = ask as NoteAsk
    const reply = answers[name] as (s: Session, l: Layer, p: NotePayload<NoteAsk>) => unknown
    return reply(session, layer, noteAsks[name].parse(payload) as NotePayload<NoteAsk>)
  }
  win.on('closed', () => {
    for (const site of [...sessions.keys()]) end(site, false)
    book.flush()
  })

  return {
    begin,
    end,
    place,
    modeOf: (site: Site) => sessions.get(site)?.mode,
    /** Another page stands there now. */
    moved(site: Site, entry: ViewState, same = false) {
      const session = sessions.get(site)
      const layer = session?.layers.get(entry)
      if (!session || !layer) return
      if (!same) return void arrive(session, layer)
      // A picture that is drawn on stays one of the page it was taken from.
      if (layer.between || session.mode === 'still') return
      const url = entry.wc.getURL()
      // An app that draws itself goes to another page without loading one.
      if (pageOf(url) !== pageOf(layer.doc.url)) return settle(session, layer)
      layer.doc.url = url
      tell(session, layer)
    },
    hide(site: Site) {
      for (const layer of sessions.get(site)?.layers.values() ?? []) layer.place(false)
    },
    /** The page together with what lies above it, for the moment both have to step aside. */
    async over(site: Site, entry: ViewState, page: NativeImage) {
      const layer = sessions.get(site)?.layers.get(entry)
      const above = layer && (await shoot(layer.wc))
      return above ? laidOver(page, above) : page
    },
    take: (sid: number, token: string, room: NoteRoom) => handing.take(sid, token, room),
    took: (sid: number, token: string, took: Took) => handing.took(sid, token, took),
    forget(which: (place: NotePlace) => boolean) {
      pictures.drop([...book.drop(which), ...drafts.forget(which)])
      for (const session of sessions.values())
        for (const layer of session.layers.values()) tell(session, layer)
    }
  }
}
export type NoteDesk = ReturnType<typeof noteDesk>
