import { inOrder, numbersOf, type Note } from '../../core/notes/shape'
import type { NoteParcel, NoteRoom } from '../../shared/notes'

type Of = (id: string) => { cut?: string; more: string[] }
const long = (list: string[]) => list.reduce((n, x) => n + x.length, 0)

/**
 * What goes into the draft with the room it has. A picture the person added is never left behind by its note, so
 * such a note waits when there is no room. Those the app took only show where something is and may be left out.
 */
export function packed(
  notes: Note[],
  of: Of,
  host: string,
  room: NoteRoom,
  lighter: (src: string) => string
): NoteParcel {
  const numbers = numbersOf(notes)
  let { pictures: places, size } = room
  const own = ({ id }: Note) => (room.blind ? [] : of(id).more)
  const going = inOrder(notes).filter((note) => {
    const more = own(note)
    if (!more.length) return true
    if (more.length > places || long(more) > size) return false
    places -= more.length
    size -= long(more)
    return true
  })
  const taken = room.blind ? [] : going.flatMap(({ id }) => of(id).cut ?? []).slice(0, places)
  const heavy = long(taken) > size
  let cuts = 0
  const pictures = going.flatMap((note) => {
    const name = 'note-' + numbers.get(note.id)
    const added = own(note).map((src, k) => ({ name: `${name}-${k + 2}`, src, note: note.id }))
    const cut = of(note.id).cut
    if (!cut || cuts++ >= taken.length) return added
    const src = heavy ? lighter(cut) : cut
    if (src.length > size) return added
    size -= src.length
    return [{ name, src, note: note.id }, ...added]
  })
  return { notes: going, numbers: Object.fromEntries(numbers), host, pictures }
}
