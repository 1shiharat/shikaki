import { useSyncExternalStore } from 'react'
import { changedIds, mergeCanvas, readCanvas, writeCanvas, type Canvas } from '../../core/canvas/file'
import { changeDocument, documentKey, onDocuments, openDocument } from '../files/documents'

export type View = { x: number; y: number; zoom: number }
type Step = { before: Canvas; after: Canvas; run?: number }
/** A canvas outlives its tab, so that steps can be taken back and the place is found again. */
export type Sheet = {
  sid: number
  file: string
  body: string
  canvas: Canvas
  undo: Step[]
  redo: Step[]
  view?: View
  /** What somebody else has just put in or changed, and when. */
  arrived: { ids: string[]; at: number }
  /** Writing the file did not work. */
  failed?: boolean
}
export const isCanvas = (file: string) => /\.canvas$/i.test(file)
const sheets = new Map<string, Sheet>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const saving = new Map<string, Promise<void>>()
const listeners = new Set<() => void>()
const most = 200
const publish = (sheet: Sheet) => {
  sheets.set(documentKey(sheet.sid, sheet.file), sheet)
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
onDocuments(() => {
  for (const [key, sheet] of sheets) {
    const doc = openDocument(sheet.sid, sheet.file)
    if (!doc) {
      clearTimeout(timers.get(key))
      timers.delete(key)
      sheets.delete(key)
    } else if (doc.body !== sheet.body) take(sheet.sid, sheet.file, doc.body)
  }
})
/** Reads what the text says by now. A text that is no canvas leaves the last one alone, for later steps. */
function take(sid: number, file: string, body: string) {
  const key = documentKey(sid, file)
  const old = sheets.get(key)
  if (old?.body === body) return old
  const canvas = readCanvas(body)
  if (!canvas) return
  const ids = old ? changedIds(old.canvas, canvas) : []
  const sheet: Sheet = old
    ? { ...old, body, canvas, arrived: ids.length ? { ids, at: Date.now() } : old.arrived }
    : { sid, file, body, canvas, undo: [], redo: [], arrived: { ids: [], at: 0 } }
  sheets.set(key, sheet)
  return sheet
}
/** The canvas a text stands for, or nothing when it is none. */
export function useSheet(sid: number, file: string, body: string) {
  useSyncExternalStore(subscribe, () => sheets.get(documentKey(sid, file)))
  return take(sid, file, body)
}
const known = (sid: number, file: string) => sheets.get(documentKey(sid, file))
function put(sheet: Sheet, more: Partial<Sheet>) {
  const next = { ...sheet, ...more }
  if (more.canvas) next.body = writeCanvas(more.canvas)
  publish(next)
  if (next.body === sheet.body) return
  changeDocument(sheet.sid, sheet.file, { body: next.body })
  later(sheet.sid, sheet.file)
}
/** Changes the canvas in one step. Steps of the same run, such as typing and its size, are taken back at once. */
export function draw(sid: number, file: string, next: (canvas: Canvas) => Canvas, run?: number) {
  const sheet = known(sid, file)
  if (!sheet) return
  const after = next(sheet.canvas)
  if (after === sheet.canvas) return
  const last = sheet.undo.at(-1)
  const goesOn = run !== undefined && last?.run === run
  const before = goesOn ? last.before : sheet.canvas
  const undo = goesOn ? sheet.undo.slice(0, -1) : sheet.undo.slice(-most + 1)
  // A card that was begun and left empty is no step at all.
  if (!goesOn || writeCanvas(before) !== writeCanvas(after)) undo.push({ before, after, run })
  put(sheet, { canvas: after, undo, redo: [] })
}
/** Takes back what was done here, and leaves alone what somebody else has done since. */
export function step(sid: number, file: string, back: boolean) {
  const sheet = known(sid, file)
  const last = sheet?.[back ? 'undo' : 'redo'].at(-1)
  if (!sheet || !last) return []
  const canvas = back
    ? mergeCanvas(last.after, sheet.canvas, last.before)
    : mergeCanvas(last.before, sheet.canvas, last.after)
  put(sheet, {
    canvas,
    undo: back ? sheet.undo.slice(0, -1) : [...sheet.undo, last],
    redo: back ? [...sheet.redo, last] : sheet.redo.slice(0, -1)
  })
  return changedIds(sheet.canvas, canvas)
}
export function look(sid: number, file: string, view: View) {
  const sheet = known(sid, file)
  if (sheet) publish({ ...sheet, view })
}
/** The file says something else than what was read. Both sides are brought together. False if it is no canvas. */
export function settle(sid: number, file: string, fresh: string) {
  const sheet = known(sid, file)
  const doc = openDocument(sid, file)
  if (!sheet || !doc) return false
  const base = readCanvas(doc.original)
  const theirs = readCanvas(fresh)
  if (!base || !theirs) return false
  const canvas = mergeCanvas(base, sheet.canvas, theirs)
  const ids = changedIds(sheet.canvas, canvas)
  // Nothing of ours is left to write, so the file stays the way its author wrote it.
  const body = canvas === theirs ? fresh : writeCanvas(canvas)
  publish({ ...sheet, canvas, body, arrived: ids.length ? { ids, at: Date.now() } : sheet.arrived })
  changeDocument(sid, file, { body, original: fresh })
  later(sid, file)
  return true
}
function later(sid: number, file: string) {
  const key = documentKey(sid, file)
  clearTimeout(timers.get(key))
  timers.set(
    key,
    setTimeout(() => void keep(sid, file), 800)
  )
}
/** Writes the canvas into its file now. Somebody else may have been faster, so what is there is taken in. */
export async function keep(sid: number, file: string): Promise<boolean> {
  const key = documentKey(sid, file)
  clearTimeout(timers.get(key))
  timers.delete(key)
  await saving.get(key)
  const work = write(sid, file).finally(() => saving.delete(key))
  saving.set(key, work)
  await work
  const doc = openDocument(sid, file)
  return !doc || doc.body === doc.original
}
async function write(sid: number, file: string) {
  const { call } = window.shikaki
  for (let turn = 0; turn < 4; turn++) {
    const doc = openDocument(sid, file)
    const sheet = known(sid, file)
    if (!doc || !sheet || doc.body !== sheet.body || doc.body === doc.original) return
    const { body, original } = doc
    try {
      await call('save', { sid, file, body, original })
      const now = openDocument(sid, file)
      if (now?.original === original) changeDocument(sid, file, { original: body })
      const after = known(sid, file)
      if (after?.failed) publish({ ...after, failed: false })
      // What was drawn while this was being written comes next.
      if (now && now.body !== body) later(sid, file)
      return
    } catch {
      const fresh = await call('read', { sid, file }).catch(() => undefined)
      if (fresh === undefined || (fresh !== original && !settle(sid, file, fresh))) break
      if (fresh === original) await new Promise((ok) => setTimeout(ok, 150 * (turn + 1)))
    }
  }
  const sheet = known(sid, file)
  if (sheet) publish({ ...sheet, failed: true })
}
/** Writes everything that still waits. For closing a tab or the window. */
export const keepAll = (among?: (sid: number, file: string) => boolean) =>
  Promise.all(
    [...sheets.values()]
      .filter(({ sid, file }) => {
        const doc = openDocument(sid, file)
        return !!doc && doc.body !== doc.original && (!among || among(sid, file))
      })
      .map(({ sid, file }) => keep(sid, file))
  )
