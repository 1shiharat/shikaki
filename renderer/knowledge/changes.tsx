import { ArrowRight, MessageSquare, Minus, Plus, Undo2 } from 'lucide-react'
import type { Changed } from '../../shared/knowledge'
import { fmt, locale, tr } from '../i18n'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { useNow } from '../shell/useNow'
import { ago } from '../sidebar/state'
import type { Place } from './usePlace'

/** Puts everything back that changed at once, and says what had to stay. */
export async function undo(act: Place['act'], id: number) {
  const result = (await act({ do: 'undo', id }))?.undone
  if (!result) return
  if (result.left) toast(tr('changeLeft').replace('{n}', String(result.left)), { kind: 'info' })
  else toast(tr('changeUndone'), { kind: 'done' })
}
/** What was remembered, corrected and forgotten lately, by whom, and the way back. */
export function Changes({
  changes,
  name,
  act,
  show,
  close
}: {
  changes: Changed[]
  /** The bot it belongs to. In a folder it is any AI. */
  name?: string
  act: Place['act']
  show?: (sid: number) => void
  close: () => void
}) {
  const now = useNow(30000)
  const by = { you: tr('you'), ai: name ?? 'AI', tidy: tr('tidyName') }
  return (
    <Modal title={tr('memoryChanges')} close={close} id="memoryChanges">
      <p className="keptHelp">{tr('changesHelp')}</p>
      <ol className="memoryChanges">
        {changes.map((x) => (
          <li key={x.id} data-change={x.id} data-undone={x.undone}>
            <header>
              <b className="clip">{by[x.by]}</b>
              <time title={fmt(x.at)}>{ago(x.at, now, locale)}</time>
              <span className="grow" />
              {x.sid && show && (
                <button
                  className="iconButton"
                  title={tr('openIt')}
                  onClick={() => {
                    close()
                    show(x.sid!)
                  }}
                >
                  <MessageSquare />
                </button>
              )}
              {x.undone ? (
                <small>{tr('changeUndone')}</small>
              ) : (
                <button className="quietButton" data-id="undoChange" onClick={() => void undo(act, x.id)}>
                  <Undo2 />
                  {tr('takeBack')}
                </button>
              )}
            </header>
            <ul>
              {x.items.map(({ before, after }, i) => (
                <li key={i} data-act={!before ? 'new' : after ? 'change' : 'gone'}>
                  {!before ? <Plus /> : after ? <ArrowRight /> : <Minus />}
                  <span>
                    {before && <del>{before.body}</del>}
                    {after && <ins>{after.body}</ins>}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </Modal>
  )
}
