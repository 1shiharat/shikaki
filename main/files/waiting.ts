import { mostWaiting, pictureRoom } from '../../shared/attachments'
import type { Attachment, Events } from '../../shared/model'

type Waiting = Attachment & { sid: number; at: number }
/** How long the window may take to say that a new file stands in a draft. */
const grace = 60000

/**
 * Files that wait in drafts. What a person added is never dropped to make room for something else: only files that
 * no draft holds any more go, and after that there is no room.
 */
export function waitingFiles(alive: (sid: number) => boolean, events: Events) {
  const files = new Map<string, Waiting>()
  let held = new Set<string>()
  const isFull = (more: number) =>
    files.size >= mostWaiting.files ||
    [...files.values()].reduce((n, x) => n + x.data.length, more) > mostWaiting.size
  function add(sid: number, file: Attachment) {
    for (const [id, x] of files) {
      if (!isFull(file.data.length)) break
      if (!alive(x.sid) || (!held.has(id) && Date.now() - x.at > grace)) files.delete(id)
    }
    if (isFull(file.data.length)) throw Error('Files full')
    const id = crypto.randomUUID()
    files.set(id, { ...file, sid, at: Date.now() })
    return id
  }
  return {
    add,
    /** Into the draft again, as far as there is room. */
    back(sid: number, list: Attachment[]) {
      for (const file of list) {
        if (isFull(file.data.length)) return
        const { name, mime, data } = file
        const src = mime && `data:${mime};base64,${data}`
        events('attachImage', { sid, file: { id: add(sid, file), name, src, picture: !!mime } })
      }
    },
    /** All that stand in a draft now. What stood there before and does not any more is gone. */
    hold(ids: string[]) {
      const next = new Set(ids)
      for (const id of held) if (!next.has(id)) files.delete(id)
      held = next
    },
    read(sid: number, id: string): Attachment {
      const found = files.get(id)
      if (found?.sid !== sid) throw Error('Attachment')
      const { name, data, mime, named } = found
      return { name, data, mime, named }
    },
    sent: (ids: string[]) => ids.forEach((id) => files.delete(id))
  }
}
/** Said before anything is sent, because the service would only refuse all of it. */
export function checkRoom(files: Attachment[], provider: string) {
  const pictures = files.filter((x) => x.mime)
  const room = pictureRoom(provider)
  if (pictures.length > room.pictures) throw Error('Pictures: too many')
  if (pictures.reduce((n, x) => n + x.data.length, 0) > room.size) throw Error('Pictures: too large')
}
