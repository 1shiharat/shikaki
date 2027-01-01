import { Archive, ArchiveRestore, MailOpen, Trash2, X } from 'lucide-react'
import type { Run, ThreadSummary } from '../../shared/model'
import type { Payload } from '../../shared/ipc'
import { dirty } from '../files/documents'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import { toast } from '../shell/toast'
import { forgetTalks } from '../workspace/useArea'

type Act = Payload<'tidy'>['act']
const count = (key: string, n: number) => tr(key).replace('{n}', String(n))

/** Does one thing with several conversations, and says what became of them. */
export async function tidy(run: Run, list: ThreadSummary[], act: Act, everyone: number[]) {
  const sids = list.map((x) => x.id)
  if (act !== 'remove') {
    const result = await run('tidy', { sids, act })
    if (!result?.done.length) return false
    if (act === 'archive')
      toast(
        list.length === 1
          ? tr('archivedNow') + ' · ' + (list[0].title || tr('new'))
          : count('archivedMany', result.done.length),
        {
          action: { label: tr('restore'), run: () => void run('tidy', { sids: result.done, act: 'restore' }) }
        }
      )
    return true
  }
  // What was typed into a file and not saved is only in this window.
  const free = sids.filter((sid) => !dirty([sid]))
  if (!free.length) {
    toast(tr('deleteUnsaved'), { kind: 'error' })
    return false
  }
  const lead =
    list.length === 1
      ? tr('deleteAsk').replace('{title}', () => list[0].title || tr('new'))
      : count('deleteAskMany', list.length)
  if (!(await verify(lead + '\n' + tr('deleteWhat'), true, tr('deleteIt'), tr('cancelChoice'), true)))
    return false
  const result = await run('tidy', { sids: free, act })
  if (!result) return false
  const gone = new Set(result.done)
  forgetTalks(
    result.done,
    everyone.filter((sid) => !gone.has(sid))
  )
  const left = list.length - gone.size
  toast(
    [gone.size > 0 && count('deletedMany', gone.size), left > 0 && count('deleteLeft', left)]
      .filter(Boolean)
      .join(' · '),
    { kind: gone.size ? 'done' : 'error' }
  )
  return gone.size > 0
}
/** Stands under the list while conversations are being picked. */
export function PickBar({
  picked,
  archived,
  every,
  all,
  act,
  close
}: {
  picked: number
  archived: boolean
  every: boolean
  all: (on: boolean) => void
  act: (act: Act) => void
  close: () => void
}) {
  return (
    <div className="manyBar" role="toolbar" aria-label={tr('pickMany')}>
      <label className="checkField">
        <input
          type="checkbox"
          data-id="pickEvery"
          aria-label={tr('all')}
          checked={every}
          ref={(x) => {
            if (x) x.indeterminate = !every && picked > 0
          }}
          onChange={() => all(!every)}
        />
        <b>{count('pickedCount', picked)}</b>
      </label>
      <span className="grow" />
      <button
        className="iconButton"
        data-id="pickArchive"
        disabled={!picked}
        title={tr(archived ? 'restore' : 'archive')}
        onClick={() => act(archived ? 'restore' : 'archive')}
      >
        {archived ? <ArchiveRestore /> : <Archive />}
      </button>
      <button
        className="iconButton"
        data-id="pickUnread"
        disabled={!picked}
        title={tr('markUnread')}
        onClick={() => act('unread')}
      >
        <MailOpen />
      </button>
      <button
        className="iconButton danger"
        data-id="pickRemove"
        disabled={!picked}
        title={tr('deleteIt')}
        onClick={() => act('remove')}
      >
        <Trash2 />
      </button>
      <button className="iconButton" data-id="pickDone" title={tr('pickDone')} onClick={close}>
        <X />
      </button>
    </div>
  )
}
