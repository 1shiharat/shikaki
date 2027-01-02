import { linesOf, styleKeys, type Edit, type Looked, type StyleKey } from '../../core/looks/edits'
import { paperPage } from '../../core/looks/between'
import { beforeSaving, changeDocument, documentKey, onDocuments, openDocument } from '../files/documents'
import { tr } from '../i18n'
import { toast } from '../shell/toast'
import { onLooks } from './store'
import { applied, marked } from './source'

/** A text that was shown, and everything that was changed about it there. */
type Shown = {
  /** Counts how often something was shown. Changes only count for what they were made on. */
  round: number
  /** What the changes are changes of, and what came out of them. */
  base: string
  body: string
  copy: string
  /** What stood in the file when this was read from it. It is only written over that. */
  original: string
  edits: Edit[]
  turn: number
  images: Map<number, string>
  /** How many changes have no place in the file. */
  missed: number
}
/** A file that is shown the way it looks. It outlives its tab, so that steps can still be taken back. */
export type Paper = Shown & {
  id: number
  sid: number
  file: string
  name: string
  /** What was shown right before, whose last changes may still be on their way. */
  last?: Shown
  /** How wide the page is laid out, in its own pixels. */
  wide?: number
  ready: boolean
}
type Wrong = { name: string; what: string }[]
const all = new Map<string, Paper>()
const byId = new Map<number, Paper>()
/** What was found out about a text before the page it came from went away. */
const found = new Map<string, { body: string; wrong: Wrong }>()
let ids = 0
let rounds = 0
export const nextPaper = () => ++ids
const { call } = window.shikaki
let listening = false
function listen() {
  if (listening) return
  listening = true
  onLooks((at, state) => {
    const paper = at.paper === undefined ? undefined : byId.get(at.paper)
    if (!paper) return
    // Let go to save room. It begins anew from what the file says by then.
    if (!state) return forget(paper)
    take(paper, at.round, state)
  })
  onDocuments(() => {
    for (const paper of all.values()) {
      const doc = openDocument(paper.sid, paper.file)
      if (!doc) closePaper(paper)
      // It was saved, or a person chose it over what stands in the file.
      else if (doc.body === paper.body) paper.original = doc.original
    }
  })
  beforeSaving(async (doc) => {
    await settlePaper(doc.sid, doc.file)
    const { body } = openDocument(doc.sid, doc.file) ?? doc
    const wrong = await wrongIn(documentKey(doc.sid, doc.file), body)
    if (!wrong.length) return { ...doc, body }
    toast(
      tr('paperUnlike').replace('{names}', () => namesOf(wrong)),
      { kind: 'error' }
    )
    return undefined
  })
}
/** What it is called on the panel as well, as far as it has a name. */
function namesOf(wrong: Wrong) {
  const words: { [what: string]: string } = { '': 'lookGone', text: 'lookText', picture: 'lookPicture' }
  const byName = new Map<string, string[]>()
  for (const { name, what } of wrong) byName.set(name, [...(byName.get(name) ?? []), what])
  const list = [...byName].map(([name, whats]) => {
    const keys = whats.filter((x): x is StyleKey => (styleKeys as readonly string[]).includes(x))
    const styles = keys.map((key) => ({ key, from: '', to: '', strong: false }))
    const rest = whats.filter((x) => !(keys as string[]).includes(x))
    const said = [
      ...linesOf({ styles }).map((x) => x.name),
      ...rest.map((x) => (words[x] ? tr(words[x]) : x))
    ]
    return `${name.split(' > ').pop()}: ${said.slice(0, 4).join(', ')}`
  })
  return list.slice(0, 3).join(' / ')
}
function take(paper: Paper, round: number | undefined, state: Looked) {
  const late = paper.round !== round
  const shown = late ? paper.last : paper
  if (!shown || shown.round !== round || state.turn <= shown.turn) return
  shown.turn = state.turn
  for (const { n, src } of state.images ?? []) shown.images.set(n, src)
  if (JSON.stringify(state.edits) === JSON.stringify(shown.edits)) return
  const doc = openDocument(paper.sid, paper.file)
  if (!doc) return
  const before = shown.body
  const { body, copy, missed } = applied(shown.base, state.edits, {
    images: shown.images,
    page: paperPage(paper.id, paper.name)
  })
  Object.assign(shown, { body, copy, missed, edits: state.edits })
  if (!late && doc.body === before) {
    changeDocument(paper.sid, paper.file, { body })
    soon(paper)
    return
  }
  // A person wrote something else into the text meanwhile. That stays, and is shown in a moment.
  if (doc.body !== doc.original) return void toast(tr('paperElsewhere'), { kind: 'error' })
  // The file went on to something else. This was made on what it was before, so only the person can tell.
  changeDocument(paper.sid, paper.file, { body, original: shown.original })
}
/** Compares a file that was written here with what its page shows. */
async function wrongOf(paper: Paper): Promise<Wrong> {
  const { base, body, copy, edits, round } = paper
  if (!edits.length) return []
  const all: Wrong = [{ name: paper.name, what: '—' }]
  // What is compared has to be what will be written.
  if (!base.includes(' data-shikaki-mark="') && copy.replace(/ data-shikaki-mark="\d+"/g, '') !== body)
    return all
  const wrong = await call('checkLooks', { sid: paper.sid, paper: paper.id, copy, base: marked(base) }).catch(
    () => undefined
  )
  if (paper.body !== body || paper.round !== round) return wrongOf(paper)
  return wrong ?? all
}
async function wrongIn(key: string, body: string): Promise<Wrong> {
  const paper = all.get(key)
  if (paper?.ready && paper.body === body) return wrongOf(paper)
  const known = found.get(key)
  return known?.body === body ? known.wrong : []
}
const timers = new Map<number, ReturnType<typeof setTimeout>>()
/** Once the hand rests it is compared as well, because the page may be let go before the file is saved. */
function soon(paper: Paper) {
  clearTimeout(timers.get(paper.id))
  timers.set(
    paper.id,
    setTimeout(() => {
      timers.delete(paper.id)
      if (byId.get(paper.id) !== paper || !paper.ready) return
      const { body } = paper
      void wrongOf(paper).then((wrong) => {
        if (byId.get(paper.id) === paper && paper.body === body)
          found.set(documentKey(paper.sid, paper.file), { body, wrong })
      })
    }, 300)
  )
}
function forget(paper: Paper) {
  byId.delete(paper.id)
  clearTimeout(timers.get(paper.id))
  const key = documentKey(paper.sid, paper.file)
  if (all.get(key) === paper) all.delete(key)
}
export function closePaper(paper: Paper) {
  forget(paper)
  found.delete(documentKey(paper.sid, paper.file))
  void call('closePaper', { paper: paper.id }).catch(() => undefined)
}
export const paperOf = (sid: number, file: string) => all.get(documentKey(sid, file))
/** Waits for what is still being typed on the page or in its panel, and takes it into the text. */
export async function settlePaper(sid: number, file: string) {
  const paper = paperOf(sid, file)
  if (!paper?.ready) return
  const { round } = paper
  const state = await call('settleLooks', { sid, paper: paper.id }).catch(() => undefined)
  if (state && byId.get(paper.id) === paper) take(paper, round, state)
}
/** Shows the text as it is now, unless it is what the changes themselves led to. */
export async function showPaper(sid: number, file: string, name: string, body: string) {
  listen()
  const known = paperOf(sid, file)
  if (known?.ready && known.body === body) return known
  const fresh: Shown = {
    round: ++rounds,
    base: body,
    body,
    copy: '',
    original: openDocument(sid, file)?.original ?? body,
    edits: [],
    turn: 0,
    images: new Map(),
    missed: 0
  }
  const paper: Paper = known ?? { ...fresh, id: nextPaper(), sid, file, name, ready: false }
  if (known) {
    const { round, base, body, copy, original, edits, turn, images, missed } = known
    Object.assign(known, fresh, {
      last: { round, base, body, copy, original, edits, turn, images, missed },
      ready: false
    })
  }
  all.set(documentKey(sid, file), paper)
  byId.set(paper.id, paper)
  const { round } = fresh
  const began = await call('openPaper', { sid, paper: paper.id, file: name, body: marked(body), round })
  if (paper.round === round) paper.ready = began
  return paper
}
