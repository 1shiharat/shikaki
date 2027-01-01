import { CirclePause, CircleX } from 'lucide-react'
import type { Preparation } from '../../core/work/commands'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'

/** What a new worktree is still waiting for, above the requests that wait with it. */
export function Preparing({
  sid,
  state: { state, code },
  waits,
  show,
  run
}: {
  sid: number
  state: Preparation
  waits: boolean
  show: () => void
  run: Run
}) {
  const over = state === 'failed' || state === 'stopped'
  return (
    <div className="heldBar" data-id="preparing" data-state={state} role="status">
      {state === 'failed' ? <CircleX /> : state === 'stopped' ? <CirclePause /> : <i className="spinner" />}
      <span className="grow">
        <b>
          {tr(
            {
              waiting: 'prepWaiting',
              running: 'prepRunning',
              failed: 'cmdSetupFailed',
              stopped: 'prepStopped'
            }[state]
          )}
          {state === 'failed' && code !== undefined && ` (${code})`}
        </b>
        {waits && <span>{tr(over ? 'prepKept' : 'prepThen')}</span>}
      </span>
      {state !== 'waiting' && (
        <button data-id="prepareShow" onClick={show}>
          {tr('cmdShow')}
        </button>
      )}
      {over && (
        <button data-id="prepareAgain" onClick={() => void run('prepare', { sid, action: 'again' })}>
          {tr('cmdAgain')}
        </button>
      )}
      <button data-id="prepareSkip" onClick={() => void run('prepare', { sid, action: 'skip' })}>
        {tr(waits ? (over ? 'prepSend' : 'prepNow') : 'close')}
      </button>
    </div>
  )
}
