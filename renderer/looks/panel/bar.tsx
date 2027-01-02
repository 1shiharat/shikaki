import { Redo2, Undo2 } from 'lucide-react'
import { tr } from '../../i18n'
import { send, useDesk } from './bridge'

/** What is needed also while the panel is folded up. */
export function Bar({ folded, fold, leave }: { folded: boolean; fold: () => void; leave: () => void }) {
  const { state } = useDesk()
  return (
    <>
      <button
        type="button"
        className="icon"
        data-id="lookUndo"
        title={tr('undoStep')}
        aria-label={tr('undoStep')}
        disabled={!state.undo}
        onClick={() => send({ do: 'undo' })}
      >
        <Undo2 />
      </button>
      <button
        type="button"
        className="icon"
        data-id="lookRedo"
        title={tr('redoStep')}
        aria-label={tr('redoStep')}
        disabled={!state.redo}
        onClick={() => send({ do: 'redo' })}
      >
        <Redo2 />
      </button>
      <i className="rule" />
      <button
        type="button"
        className="plain"
        data-id="lookBefore"
        title={tr('lookBefore')}
        aria-pressed={state.before}
        disabled={!state.edits.length}
        onClick={() => send({ do: 'before', on: !state.before })}
      >
        {tr('lookCompare')}
      </button>
      <button type="button" className="plain" data-id="lookPanel" aria-pressed={!folded} onClick={fold}>
        {tr('lookPanel')}
      </button>
      <i className="rule" />
      <button type="button" className="plain" data-id="lookEnd" onClick={leave}>
        {tr('lookFinish')}
      </button>
    </>
  )
}
