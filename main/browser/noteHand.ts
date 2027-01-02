import { clipboard, ClipboardItem, type NativeImage } from 'electron'
import { randomUUID } from 'node:crypto'
import type { Note } from '../../core/notes/shape'
import type { Handed, NoteParcel, NoteRoom } from '../../shared/notes'
import { packed } from './noteParcel'
import { fitted, lighter, type NotePictures } from './notePictures'

/** How long the window may take to put everything into the draft. */
const handing = 15000
/** What the window did with it, and the notes whose words really went. */
export type Took = { to: 'chat' | 'clipboard'; text?: string; notes: string[] }
type Parcel = { sid: number; make: (room: NoteRoom) => NoteParcel; done: (took?: Took) => void }
/** Where there is no conversation to put it into. */
const copied = (text = '', image?: NativeImage) =>
  clipboard.write([
    new ClipboardItem({
      ...(text && { 'text/plain': text }),
      ...(image && { 'image/png': new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' }) })
    })
  ])
const nobody: Handed = { to: 'late', count: 0, rest: 0, stay: 0, left: 0, blind: false }

/** From the page into a conversation. The window fetches it, because only it knows what its draft can take. */
export function noteHand(
  pictures: NotePictures,
  events: (kind: 'notesReady', value: { sid: number; token: string }) => void
) {
  const parcels = new Map<string, Parcel>()
  function offer(sid: number, pack: (room: NoteRoom) => NoteParcel) {
    const token = randomUUID()
    return new Promise<{ took: Took; parcel: NoteParcel; blind: boolean } | undefined>((ok) => {
      let parcel: NoteParcel | undefined
      let blind = false
      const timer = setTimeout(() => done(), handing)
      function make(room: NoteRoom) {
        blind = room.blind
        return (parcel = pack(room))
      }
      function done(took?: Took) {
        clearTimeout(timer)
        parcels.delete(token)
        ok(took && parcel && { took, parcel, blind })
      }
      parcels.set(token, { sid, make, done })
      events('notesReady', { sid, token })
    })
  }
  return {
    /** Answers with what came of it, and the notes that may be put away now. */
    async notes(sid: number, notes: Note[], host: string, page: () => Promise<NativeImage | undefined>) {
      const answer = await offer(sid, (room) => packed(notes, pictures.of, host, room, lighter))
      if (!answer) return { handed: nobody, gone: [] }
      const { took, parcel, blind } = answer
      const { to } = took
      const went = notes.filter((x) => took.notes.includes(x.id))
      const along = parcel.pictures.filter((x) => /^note-\d+$/.test(x.name) && took.notes.includes(x.note!))
      const wordsOnly = to === 'clipboard' || blind
      const stay = wordsOnly ? went.filter((x) => pictures.of(x.id).more.length) : []
      const left = wordsOnly ? 0 : went.filter((x) => pictures.of(x.id).cut).length - along.length
      if (to === 'clipboard') await copied(took.text, await page())
      const handed: Handed = {
        to,
        count: went.length,
        rest: notes.length - went.length,
        stay: stay.length,
        left,
        blind: to === 'chat' && blind && went.some((x) => pictures.of(x.id).all.length)
      }
      return { handed, gone: went.filter((x) => !stay.includes(x)).map((x) => x.id) }
    },
    async drawing(sid: number, image: NativeImage): Promise<Handed> {
      const src = fitted(image)
      const answer = await offer(sid, (room) => {
        const fits = !room.blind && room.pictures > 0 && src.length <= room.size
        return { notes: [], numbers: {}, host: '', pictures: fits ? [{ name: 'page', src }] : [] }
      })
      if (!answer) return nobody
      const { to } = answer.took
      if (to === 'clipboard') await copied('', image)
      const count = to === 'clipboard' ? 1 : answer.parcel.pictures.length
      return { ...nobody, to, count, rest: 1 - count, blind: to === 'chat' && answer.blind }
    },
    take(sid: number, token: string, room: NoteRoom) {
      const parcel = parcels.get(token)
      return parcel?.sid === sid ? parcel.make(room) : null
    },
    /** Answers whether it was still waited for. Otherwise everything is still on the page. */
    took(sid: number, token: string, took: Took) {
      const parcel = parcels.get(token)
      if (parcel?.sid !== sid) return false
      parcel.done(took)
      return true
    }
  }
}
