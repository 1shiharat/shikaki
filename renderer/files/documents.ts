import { useSyncExternalStore } from 'react'
import type { Run } from '../../shared/model'
import { docPrefix } from '../workspace/model'

/** What a file is to be shown as. Only a text can be changed here. */
export type Kind = 'text' | 'image' | 'office' | 'pages'
const kinds: [Kind, RegExp][] = [
  ['image', /\.(png|webp|jpe?g|gif)$/i],
  ['office', /\.(doc[xm]?|dot[xm]|xls[xm]?|xlt[xm]|ppt[xm]?|pps[xm]|pot[xm])$/i],
  ['pages', /\.pdf$/i]
]
export const kindOf = (file: string): Kind => kinds.find(([, x]) => x.test(file))?.[0] ?? 'text'
export const isTable = (file: string) => /\.(csv|tsv)$/i.test(file)
export type Document = {
  sid: number
  file: string
  title?: string
  body: string
  original: string
  kind: Kind
  render: boolean
  /** Shown the way it looks, to be changed there. A canvas begins that way. */
  looks?: boolean
  version?: number
  viewedVersion?: number
  language?: string
  /** How far the words of a document of another program could be read, and why not. */
  state?: 'ready' | 'partial' | 'empty'
  trouble?: string
  /** The file as it was when it was read, for those which are only looked at. */
  stamp?: string
}
// Unsaved text outlives the component that shows it, so switching tabs or conversations never loses it.
const documents = new Map<string, Document>()
const listeners = new Set<() => void>()
const loading = new Map<string, Promise<Document | undefined>>()
let edited: ReadonlySet<string> = new Set()
let names: ReadonlyMap<string, string> = new Map()
export const documentKey = (sid: number, file: string) => sid + '\n' + file
function publish() {
  const next = [...documents].filter(([, d]) => d.body !== d.original).map(([key]) => key)
  if (next.length !== edited.size || next.some((key) => !edited.has(key))) edited = new Set(next)
  const named = [...documents].flatMap(([key, d]) => (d.title ? [[key, d.title] as const] : []))
  if (named.length !== names.size || named.some(([key, title]) => names.get(key) !== title))
    names = new Map(named)
  for (const listener of listeners) listener()
}
export const openDocument = (sid: number, file: string) => documents.get(documentKey(sid, file))
export const onDocuments = (listener: () => void) => subscribe(listener)
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const useDocument = (sid: number, file: string) =>
  useSyncExternalStore(subscribe, () => documents.get(documentKey(sid, file)))
/** Names of documents that are not files, by document key. */
export const useDocumentNames = () => useSyncExternalStore(subscribe, () => names)
export const useEdited = () => useSyncExternalStore(subscribe, () => edited)
export function changeDocument(sid: number, file: string, change: Partial<Document>) {
  const key = documentKey(sid, file),
    old = documents.get(key)
  if (!old) return
  documents.set(key, { ...old, ...change })
  publish()
}
export function loadDocument(run: Run, sid: number, file: string) {
  const key = documentKey(sid, file)
  const known = documents.get(key)
  if (known) return Promise.resolve<Document | undefined>(known)
  let pending = loading.get(key)
  if (!pending) {
    pending = read(run, sid, file)
      .then((doc) => {
        if (doc) {
          documents.set(key, doc)
          publish()
        }
        return doc
      })
      .finally(() => loading.delete(key))
    loading.set(key, pending)
  }
  return pending
}
async function read(run: Run, sid: number, file: string): Promise<Document | undefined> {
  const id = file.startsWith(docPrefix) ? file.slice(docPrefix.length) : ''
  if (id) {
    const doc = (await run('artifacts', { sid, id }))?.document
    if (!doc) return
    return {
      sid,
      file,
      title: doc.title,
      body: doc.body,
      original: doc.body,
      kind: 'text',
      // There is nothing to show yet in a new document, so it opens ready for writing.
      render: !!doc.body,
      version: doc.version,
      language: doc.language
    }
  }
  const kind = kindOf(file)
  if (kind === 'office' || kind === 'pages') {
    // The pages of a document are shown as they are. Its words are only read when they are asked for.
    const words =
      kind === 'office' ? await run('reading', { sid, file }) : { text: '', state: 'ready' as const }
    if (!words) return
    const { text: body, ...rest } = words
    return { sid, file, body, original: body, kind, render: kind === 'pages', ...rest }
  }
  const body = await run(kind === 'image' ? 'image' : 'read', { sid, file })
  if (typeof body === 'string')
    return {
      sid,
      file,
      body,
      original: body,
      kind,
      // A table that was opened to be read is easier to read as one.
      render: isTable(file) && !!body,
      looks: /\.canvas$/i.test(file) || undefined
    }
}
/** Read the file again. Unsaved text must already have been confirmed as expendable. */
export async function reloadDocument(run: Run, sid: number, file: string) {
  const fresh = await read(run, sid, file)
  if (!fresh) return
  documents.set(documentKey(sid, file), {
    ...fresh,
    render: documents.get(documentKey(sid, file))?.render ?? false,
    looks: documents.get(documentKey(sid, file))?.looks
  })
  publish()
}
/** What the file says now gives way to what was written here. Main compares with what is read right before. */
export async function overwriteDocument(run: Run, sid: number, file: string) {
  const fresh = await run('read', { sid, file })
  const doc = documents.get(documentKey(sid, file))
  if (typeof fresh !== 'string' || !doc) return false
  changeDocument(sid, file, { original: fresh })
  return saveDocument(run, { ...doc, original: fresh })
}
export function forgetDocument(sid: number, file: string) {
  if (documents.delete(documentKey(sid, file))) publish()
}
type Ready = (doc: Document) => Promise<Document | undefined>
let ready: Ready = (doc) => Promise.resolve(doc)
/** Something that has the last word about a text before it is written, and can keep it from being written. */
export const beforeSaving = (fn: Ready) => void (ready = fn)
export const readyToSave = (doc: Document) => (doc.kind === 'text' ? ready(doc) : Promise.resolve(doc))
export async function saveDocument(run: Run, wanted: Document) {
  const doc = await readyToSave(wanted)
  if (!doc) return false
  const { sid, file, body, original } = doc
  let version = doc.version
  if (version) {
    const result = await run('artifacts', {
      sid,
      id: file.slice(docPrefix.length),
      save: { title: doc.title!, language: doc.language!, body, version }
    })
    if (!result?.document) return false
    version = result.document.version
  } else if (!(await run('save', { sid, file, body, original }))) return false
  const key = documentKey(sid, file),
    now = documents.get(key)
  // Text typed while the save was running stays unsaved.
  if (now && now.original === original) {
    documents.set(key, { ...now, version, original: body, viewedVersion: undefined })
    publish()
  }
  return true
}
export const isEdited = (sid: number, file: string) => edited.has(documentKey(sid, file))
export const dirty = (sids: number[]) =>
  [...documents.values()].some((d) => sids.includes(d.sid) && d.body !== d.original)
export const edits = () => [...documents.values()].filter((d) => d.body !== d.original)
export const hasUnsavedDocuments = () => edits().length > 0
export const buffers = () => edits()
export function restoreBuffers(value: unknown) {
  if (!Array.isArray(value)) return
  for (const doc of value as Document[])
    if (typeof doc?.sid === 'number' && typeof doc.file === 'string' && typeof doc.body === 'string')
      documents.set(documentKey(doc.sid, doc.file), { ...doc, kind: doc.kind ?? 'text' })
  publish()
}
