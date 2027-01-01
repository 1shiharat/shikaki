import { useState } from 'react'
import { MessageSquarePlus } from 'lucide-react'
import { requestFor } from '../../core/looks/request'
import { tr } from '../i18n'
import { useUnsaved, verify } from '../shell/controls'
import { toast } from '../shell/toast'
import { LookDock } from './dock'
import { Pictures } from './pictures'
import { endLooking, look, onLooks, pending, told, type Looking } from './store'
import { useEffect, useRef } from 'react'

type At = { sid: number; page: number }
/** Asks before changes are lost that nobody was told of. */
export async function leaveLooks(at: At, now: Looking | undefined) {
  if (pending(now) && !(await verify(tr('lookLeave'), true, tr('lookDiscard'), tr('cancelChoice'), true)))
    return false
  if (now) endLooking(at)
  return true
}
/** What was tried out on a page of the browser becomes a request. The page itself is never changed. */
export function PageLooks({
  at,
  now,
  url,
  size,
  annotate
}: {
  at: At
  now: Looking
  url: string
  size: () => { width: number; height: number }
  annotate: (text: string) => void
}) {
  const [note, setNote] = useState('')
  // The address the changes belong to, also once the page went elsewhere.
  const place = useRef(url)
  if (!now.over) place.current = url
  useUnsaved(pending(now))
  const leave = useRef(() => undefined as void)
  leave.current = () => void leaveLooks(at, now)
  useEffect(
    () =>
      onLooks((from, state) => {
        if (from.sid === at.sid && from.page === at.page && state?.key === 'leave') leave.current()
      }),
    [at.sid, at.page]
  )
  const { edits } = now.state
  function attach() {
    if (!edits.length) return
    annotate(
      requestFor(edits, { url: place.current, ...size() }, note, {
        head: tr('lookAsk'),
        size: tr('lookView'),
        text: tr('lookText'),
        picture: tr('lookPicture'),
        place: tr('lookPlace'),
        gone: tr('lookGone')
      })
    )
    told(at)
    setNote('')
    toast(tr('draftAdded'), { kind: 'done' })
  }
  return (
    <LookDock
      looked={now.state}
      over={now.over}
      lead={tr('lookLead')}
      send={(command) => look(at, command)}
      pictures={<Pictures sid={at.sid} choose={(name, src) => look(at, { do: 'picture', src, name })} />}
    >
      <form
        className="lookFoot"
        onSubmit={(e) => {
          e.preventDefault()
          attach()
        }}
      >
        <input
          value={note}
          maxLength={2000}
          placeholder={tr('lookNoteHint')}
          aria-label={tr('lookNoteHint')}
          onChange={(e) => setNote(e.target.value)}
        />
        <button className="primary" data-id="lookAttach" disabled={!edits.length || now.state.before}>
          <MessageSquarePlus />
          {tr('lookAttach')}
        </button>
        <button type="button" data-id="lookEnd" onClick={() => leave.current()}>
          {tr('lookEnd')}
        </button>
      </form>
    </LookDock>
  )
}
