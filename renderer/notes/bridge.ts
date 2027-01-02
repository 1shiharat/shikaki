import { useEffect, useState } from 'react'
import { noteReplies, type NoteCommand, type NoteReply } from '../../core/notes/commands'
import type { NoteBridge, NoteState } from '../../shared/notes'
import { tr } from '../i18n'
import { toast } from './toast'

declare global {
  interface Window {
    notes: NoteBridge
  }
}
export const { ask } = window.notes
/** The size the layer has now, in which every spot is measured. */
export const room = () => ({ width: innerWidth, height: innerHeight })
/** The page the person sees here, which is the one that is meant by every question. */
let doc = 1
/** Answers with nothing while the page is between two others. */
export async function onPage<K extends NoteCommand['do']>(
  command: Extract<NoteCommand, { do: K }>
): Promise<NoteReply<K> | undefined> {
  try {
    const reply = noteReplies[command.do as K].safeParse(await ask('page', { doc, command }))
    return reply.success ? (reply.data as NoteReply<K>) : undefined
  } catch {
    return undefined
  }
}
export function useNotes() {
  const [state, setState] = useState<NoteState>()
  useEffect(() => {
    const show = (state: NoteState) => {
      doc = state.doc
      setState(state)
    }
    window.notes.listen((news) => (news.kind === 'state' ? show(news.state) : toast(tr('noteKeptPlain'))))
    void ask('hello', {}).then(show, () => undefined)
  }, [])
  return state
}
