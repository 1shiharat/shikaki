import { useEffect, useRef } from 'react'
import type { Learned } from '../../shared/knowledge'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { toast } from '../shell/toast'

/** Says what was remembered, and takes it back when it was not meant. */
export function useLearned(run: Run, snapshot?: Snapshot) {
  const threads = useRef(snapshot?.threads)
  threads.current = snapshot?.threads
  const current = useRef(run)
  current.current = run
  function tell(sid: number, { kept, offered }: Learned, asked: boolean) {
    const project = threads.current?.find((x) => x.id === sid)?.project
    if (kept.length)
      return toast(tr('learned') + ' · ' + kept[0].body + (kept.length > 1 ? ' +' + (kept.length - 1) : ''), {
        kind: 'done',
        action: {
          label: tr('takeBack'),
          run: () => {
            for (const { id, folder } of kept)
              if (!folder) void current.current('memory', { command: { do: 'forget', id } })
              else if (project) void current.current('place', { project, command: { do: 'forget', id } })
          }
        }
      })
    // What was only noticed waits in the bar above and disturbs nobody.
    if (asked) toast(offered ? tr('learnedOffer').replace('{n}', String(offered)) : tr('learnedNothing'))
  }
  useEffect(
    () =>
      window.shikaki.listen((...[kind, data]) => {
        if (kind === 'learned') tell(data.sid, data, data.asked)
      }),
    []
  )
  return async (sid: number) => {
    toast(tr('learnBusy'))
    const result = await run('collect', { sid })
    if (result) tell(sid, result, true)
  }
}
