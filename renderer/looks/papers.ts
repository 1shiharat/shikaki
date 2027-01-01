import type { Edit } from '../../core/looks/edits'
import { changeDocument, onDocuments, openDocument } from '../files/documents'
import { onLooks } from './store'
import { applied, marked } from './source'

/** A file that is shown the way it looks. It outlives its tab, so that steps can still be taken back. */
export type Paper = {
  id: number
  sid: number
  file: string
  /** What the changes are changes of, and what came out of them. */
  base: string
  body: string
  edits: Edit[]
  /** How many changes have no place in the file. */
  missed: number
  /** How wide the page is laid out, in its own pixels. */
  wide?: number
  ready: boolean
}
const all = new Map<string, Paper>()
const byId = new Map<number, Paper>()
let ids = 0
export const nextPaper = () => ++ids
const keyOf = (sid: number, file: string) => sid + '\n' + file
const { call } = window.shikaki
let listening = false
function listen() {
  if (listening) return
  listening = true
  onLooks((at, state) => {
    const paper = at.paper === undefined ? undefined : byId.get(at.paper)
    if (!paper) return
    if (!state) {
      // Let go to save room. It begins anew from what the file says by then.
      forget(paper)
      return
    }
    if (JSON.stringify(state.edits) === JSON.stringify(paper.edits)) return
    paper.edits = state.edits
    const { body, missed } = applied(paper.base, state.edits)
    paper.body = body
    paper.missed = missed
    changeDocument(paper.sid, paper.file, { body })
  })
  onDocuments(() => {
    for (const paper of all.values()) if (!openDocument(paper.sid, paper.file)) closePaper(paper)
  })
}
function forget(paper: Paper) {
  byId.delete(paper.id)
  if (all.get(keyOf(paper.sid, paper.file)) === paper) all.delete(keyOf(paper.sid, paper.file))
}
export function closePaper(paper: Paper) {
  forget(paper)
  void call('closePaper', { paper: paper.id }).catch(() => undefined)
}
export const paperOf = (sid: number, file: string) => all.get(keyOf(sid, file))
/** Shows the text as it is now, unless it is what the changes themselves led to. */
export async function showPaper(sid: number, file: string, name: string, body: string) {
  listen()
  const known = paperOf(sid, file)
  if (known?.ready && known.body === body) return known
  const paper: Paper = known ?? { id: 0, sid, file, base: '', body: '', edits: [], missed: 0, ready: false }
  if (!known) paper.id = nextPaper()
  Object.assign(paper, { base: body, body, edits: [], missed: 0, ready: false })
  all.set(keyOf(sid, file), paper)
  byId.set(paper.id, paper)
  const began = await call('openPaper', { sid, paper: paper.id, file: name, body: marked(body) })
  if (paper.base === body) paper.ready = began
  return paper
}
