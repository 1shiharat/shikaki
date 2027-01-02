import { useEffect, useRef } from 'react'
import { tr } from '../i18n'
import { useUnsaved, verify } from '../shell/controls'
import { toast } from '../shell/toast'
import { PanelOver } from './over'
import { endLooking, onSaid, type Looking } from './store'

type At = { sid: number; page: number }
/** Asks before changes are lost that nobody was told of. */
export async function leaveLooks(at: At, now: Looking | undefined) {
  if (now?.pending && !(await verify(tr('lookLeave'), true, tr('lookDiscard'), tr('cancelChoice'), true)))
    return false
  if (now) endLooking(at)
  return true
}
/** What was tried out on a page of the browser becomes a request. The page itself is never changed. */
export function PageLooks({
  at,
  now,
  surface,
  shown,
  annotate
}: {
  at: At
  now: Looking
  surface: React.RefObject<HTMLDivElement | null>
  shown: boolean
  annotate: (text: string) => void
}) {
  useUnsaved(now.pending)
  const say = useRef(annotate)
  say.current = annotate
  useEffect(
    () =>
      onSaid((said) => {
        if (said.sid !== at.sid || said.page !== at.page) return
        // The panel has asked already where something would be lost.
        if (said.say === 'leave') endLooking(at)
        if (said.say !== 'attach' || !said.text) return
        say.current(said.text)
        toast(tr('draftAdded'), { kind: 'done' })
      }),
    [at.sid, at.page]
  )
  return <PanelOver {...{ at, surface, shown }} />
}
