import { handedText } from '../../core/notes/text'
import { mostFiles, pictureRoom } from '../../shared/attachments'
import type { NoteParcel, NoteRoom } from '../../shared/notes'
import type { FileRef } from '../conversation/waiting'
import { noteWords } from './words'

const { call } = window.shikaki
type Ready = { sid: number; token: string }
/** The longest text that can be sent, without what the app itself puts around a draft. */
const longest = 190000
const copied: NoteRoom = { pictures: 0, size: 0, blind: true }

/** Names that no file of the draft has yet, or the text would speak of two pictures at once. */
function called(parcel: NoteParcel, files: FileRef[]) {
  const taken = new Set(files.map((x) => x.name.replace(/\.\w+$/, '')))
  let round = ''
  const clash = () => parcel.pictures.some((x) => taken.has(x.name.replace('note', 'note' + round)))
  for (let i = 2; clash(); i++) round = String(i)
  return parcel.pictures.map((x) => ({ ...x, name: x.name.replace('note', 'note' + round) }))
}
function written({ notes, numbers, host }: NoteParcel, names: Map<string, string[]>, room: number) {
  if (!notes.length) return { text: '', notes }
  const numbered = new Map(Object.entries(numbers))
  return handedText(notes, noteWords(), { host, when: new Date(), pictures: names, numbers: numbered, room })
}
/**
 * Puts what was written on a page into the draft of its conversation. Everything is fetched before the draft is
 * touched, and it is only touched when the page has let go of it, so that nothing is lost or there twice.
 */
export async function takeNotes(
  ready: Ready,
  draft: { files: FileRef[]; length: number; provider: string; blind: boolean },
  put: (text: string, files: FileRef[]) => void
) {
  const { sid, token } = ready
  const limit = pictureRoom(draft.provider)
  const here = draft.files.filter((x) => x.picture)
  const room: NoteRoom = {
    pictures: Math.max(0, Math.min(mostFiles - draft.files.length, limit.pictures - here.length)),
    size: Math.max(0, limit.size - here.reduce((n, x) => n + (x.src?.length ?? 2_700_000), 0)),
    blind: draft.blind
  }
  const parcel = await call('takeNotes', { sid, token, room })
  if (!parcel) return
  const pictures = called(parcel, draft.files)
  const names = new Map<string, string[]>()
  for (const { name, src, note } of pictures)
    if (note) names.set(note, [...(names.get(note) ?? []), name + '.' + /^data:image\/(\w+)/.exec(src)![1]])
  const { text, notes } = written(parcel, names, longest - draft.length)
  const added: FileRef[] = []
  for (const { name, src, note } of pictures)
    if (!note || notes.some((x) => x.id === note)) added.push(await call('paste', { sid, data: src, name }))
  if (await call('tookNotes', { sid, token, to: 'chat', notes: notes.map((x) => x.id) })) put(text, added)
}
/** There is no draft to put it into. */
export async function copyNotes({ sid, token }: Ready) {
  const parcel = await call('takeNotes', { sid, token, room: copied })
  if (!parcel) return
  const { text, notes } = written(parcel, new Map(), Infinity)
  await call('tookNotes', { sid, token, to: 'clipboard', text, notes: notes.map((x) => x.id) })
}
