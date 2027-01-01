import { useState } from 'react'
import { CircleCheck, CircleDashed, CircleDotDashed, Eye, OctagonPause, StickyNote } from 'lucide-react'
import type { Run } from '../../shared/model'
import { treeStates, type Checkout, type TreeMark } from '../../shared/worktree'
import { tr } from '../i18n'
import { Modal } from '../shell/modal'

const looks = {
  todo: [CircleDashed, 'treeTodo'],
  doing: [CircleDotDashed, 'treeDoing'],
  review: [Eye, 'treeReview'],
  stuck: [OctagonPause, 'treeStuck'],
  done: [CircleCheck, 'treeDone']
} as const
export const markWords = (mark?: TreeMark) =>
  [mark?.state && tr(looks[mark.state][1]), mark?.note].filter(Boolean).join(' · ')

/** What the person said about a folder, beside its name. */
export function TreeMarkIcon({ mark }: { mark?: TreeMark }) {
  if (!mark) return null
  const Icon = mark.state ? looks[mark.state][0] : StickyNote
  return (
    <span className="treeMark" data-mark={mark.state || 'note'} title={markWords(mark)}>
      <Icon />
    </span>
  )
}
export function MarkTree({
  checkout,
  name,
  run,
  close,
  saved
}: {
  checkout: Checkout
  name: string
  run: Run
  close: () => void
  saved: () => void
}) {
  const [state, setState] = useState<TreeMark['state']>(checkout.mark?.state ?? '')
  const [note, setNote] = useState(checkout.mark?.note ?? '')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true)
    try {
      if (await run('markTree', { project: checkout.project, mark: { state, note: note.trim() } })) saved()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={tr('markTree') + ' · ' + name} close={close} busy={busy} id="markTreeDialog">
      <form
        className="treeForm"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
          e.preventDefault()
          void submit()
        }}
      >
        <div className="markChoices" role="radiogroup" aria-label={tr('treeState')}>
          {treeStates.map((x) => {
            const Icon = x ? looks[x][0] : undefined
            return (
              <button
                key={x}
                type="button"
                role="radio"
                aria-checked={state === x}
                data-mark={x || 'none'}
                onClick={() => setState(x)}
              >
                {Icon && <Icon />}
                {tr(x ? looks[x][1] : 'treeNone')}
              </button>
            )
          })}
        </div>
        <label className="field">
          <span>{tr('treeNote')}</span>
          <textarea
            rows={4}
            maxLength={2000}
            placeholder={tr('treeNoteHint')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <div className="modalFoot">
          <small className="grow">{tr('treeNoteWhere')}</small>
          <button type="button" disabled={busy} onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button className="primary" data-id="saveMark" disabled={busy}>
            {tr('save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
