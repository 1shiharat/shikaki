import { useRef, useState } from 'react'
import { CircleAlert } from 'lucide-react'
import type { Service } from '../../../shared/integrations/catalog'
import type { FeedCommand, FeedReply, Snag } from '../../../shared/integrations/mcp'
import { officialOf } from '../../../shared/integrations/official'
import { fixOf, type Fix } from '../../../shared/integrations/problems'
import type { Run } from '../../../shared/model'
import { tr } from '../../i18n'
import { sentences } from '../google'

export type Ask = (command: FeedCommand) => Promise<FeedReply | undefined>
/** Keeps what went wrong beside what was asked, until the next time. */
export function useAsk(run: Run) {
  const [busy, wait] = useState<FeedCommand['do']>()
  const [snag, setSnag] = useState<Snag>()
  const turn = useRef(0)
  const ask: Ask = async (command) => {
    const mine = ++turn.current
    wait(command.do)
    setSnag(undefined)
    const reply = await run('feeds', { command })
    if (turn.current === mine) wait(undefined)
    // An answer to an earlier question must not show up under a later one.
    if (turn.current !== mine) return
    if (reply?.snag) setSnag(reply.snag)
    return reply?.snag ? undefined : reply
  }
  return { ask, busy, snag, setSnag }
}
const labels: Record<Fix, string> = {
  server: 'feedOtherServer',
  check: 'checkIt',
  tool: 'feedOtherTool',
  args: 'feedOtherArgs',
  key: 'feedGiveKey',
  again: 'tryAgain'
}
/** One sentence and the one button that helps. What the server said itself is only for those who unfold it. */
export function SnagCard({
  snag: { problem, detail },
  name,
  place = '',
  busy,
  fix,
  official
}: {
  snag: Snag
  name: string
  place?: string
  busy?: boolean
  fix: (way: Fix) => void
  official?: (service: Service) => void
}) {
  const way = fixOf(problem)
  // A sign-in that does not work here may well work in the connection made for the service.
  const other = problem === 'needsLogin' && official ? officialOf(name, place) : undefined
  return (
    <div className="snagCard" role="alert" data-problem={problem}>
      <div>
        <CircleAlert />
        <span>{tr(sentences[problem]).replace('{name}', () => name)}</span>
        {other && official ? (
          <button type="button" data-id="openOfficial" data-main onClick={() => official(other)}>
            {tr('feedOfficial')}
          </button>
        ) : (
          <button
            type="button"
            data-id="fixIt"
            data-main
            data-fix={way}
            disabled={busy}
            onClick={() => fix(way)}
          >
            {busy && <i className="spinner" />}
            {tr(labels[way])}
          </button>
        )}
      </div>
      {detail && (
        <details>
          <summary>{tr('details')}</summary>
          <pre>{detail}</pre>
        </details>
      )}
    </div>
  )
}
