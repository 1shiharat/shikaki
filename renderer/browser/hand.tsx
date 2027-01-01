import { Bot, Hand, MousePointer2, Square, Undo2 } from 'lucide-react'
import type { PageAt, PageState } from '../../shared/browser'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'

/** Whose page it is. A name on it matters most while somebody signs in. */
export const AgentMark = () => (
  <span className="agentMark" title={tr('agentPageHelp')}>
    <Bot />
    {tr('agentPage')}
  </span>
)
/** Stands above a page while the agent uses it, so that taking it over is always one step away. */
export function HandBar({
  sid,
  page,
  hand,
  run
}: PageAt & { hand: NonNullable<PageState['hand']>; run: Run }) {
  const held = hand === 'held'
  return (
    <div className="handBar" data-hand={hand} role="status">
      <span className="handSign">{held ? <Hand /> : <MousePointer2 />}</span>
      <p key={hand}>
        <b>{tr(held ? 'agentHeld' : 'agentWorks')}</b>
        <span>{tr(held ? 'agentHeldHelp' : 'agentWorksHelp')}</span>
      </p>
      <div>
        <button
          className={held ? 'primary' : ''}
          data-id={held ? 'givePage' : 'takePage'}
          onClick={() => void run('handPage', { sid, page, take: !held })}
        >
          {held ? <Undo2 /> : <Hand />}
          {tr(held ? 'pageGiveBack' : 'pageTake')}
        </button>
        <button data-id="stopAgent" title={tr('stop')} onClick={() => void run('stop', { sid })}>
          <Square />
          {tr('stop')}
        </button>
      </div>
    </div>
  )
}
