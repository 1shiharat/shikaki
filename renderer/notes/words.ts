import type { NoteWords } from '../../core/notes/text'
import { tr } from '../i18n'

export const noteWords = (): NoteWords => ({
  head: tr('noteHead'),
  quoted: tr('noteQuoted'),
  taken: tr('noteTaken'),
  count: tr('noteCount'),
  kind: tr('noteKind'),
  element: tr('noteElement'),
  part: tr('notePart'),
  drawn: tr('noteDrawn'),
  several: tr('noteSeveral'),
  target: tr('noteTarget'),
  says: tr('noteSays'),
  attributes: tr('noteAttributes'),
  inPage: tr('noteInPage'),
  inWindow: tr('noteInWindow'),
  near: tr('noteNear'),
  fromNear: tr('noteFromNear'),
  window: tr('noteWindow'),
  strokes: tr('noteStrokes'),
  styles: tr('noteStyles'),
  picture: tr('notePicture')
})
export const filled = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole))
