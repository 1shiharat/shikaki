import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { Draft } from '../../core/knowledge/collect'
import { ownKinds, type OwnKind } from '../../core/knowledge/model'
import type { MemoryView } from '../../shared/knowledge'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { kindLabels } from './memories'

/** Brings what another AI remembers here: ask it, paste its answer, choose from it. */
export function Bring({
  run,
  take,
  close
}: {
  run: Run
  take: (items: { kind: OwnKind; body: string }[]) => Promise<MemoryView | undefined>
  close: () => void
}) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<(Draft & { on: boolean })[]>()
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!text.trim()) return setFound(undefined)
    let live = true
    const timer = setTimeout(
      () =>
        void run('memoryDrafts', { text }).then(
          (items) => live && items && setFound(items.map((x) => ({ ...x, on: !x.known })))
        ),
      250
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [text])
  const chosen = found?.filter((x) => x.on) ?? []
  const change = (at: number, value: Partial<Draft & { on: boolean }>) =>
    setFound((old) => old?.map((x, i) => (i === at ? { ...x, ...value } : x)))
  async function finish() {
    setBusy(true)
    const next = await take(chosen.map((x) => ({ kind: x.kind, body: x.text })))
    setBusy(false)
    if (!next) return
    toast(tr('bringDone').replace('{n}', String(chosen.length - (next.known ?? 0))), { kind: 'done' })
    close()
  }
  return (
    <Modal title={tr('bringMemory')} close={close} busy={busy} wide id="bring">
      <form
        className="bring"
        onSubmit={(e) => {
          e.preventDefault()
          if (chosen.length && !busy) void finish()
        }}
      >
        <ol>
          <li>
            <h3>{tr('bringAsk')}</h3>
            <div className="bringAsk">
              <p>{tr('bringRequest')}</p>
              <button
                type="button"
                data-id="copyRequest"
                onClick={() =>
                  void run('copy', { code: tr('bringRequest') }).then(() => {
                    setCopied(true)
                    setTimeout(() => setCopied(false), 1600)
                  })
                }
              >
                {copied ? <Check /> : <Copy />}
                {tr(copied ? 'copied' : 'copy')}
              </button>
            </div>
          </li>
          <li>
            <h3>{tr('bringPaste')}</h3>
            <textarea
              rows={5}
              data-id="bringText"
              value={text}
              maxLength={200000}
              placeholder={tr('bringPasteHere')}
              aria-label={tr('bringPaste')}
              onChange={(e) => setText(e.target.value)}
            />
          </li>
          {found && (
            <li>
              <h3>{tr('bringChoose')}</h3>
              {found.length ? (
                <ul className="bringList">
                  {found.map((x, i) => (
                    <li key={i} data-known={x.known}>
                      <input
                        type="checkbox"
                        aria-label={x.text}
                        checked={x.on}
                        onChange={(e) => change(i, { on: e.target.checked })}
                      />
                      <span className="grow">
                        {x.text}
                        {(x.known || x.short) && <small>{tr(x.known ? 'bringKnown' : 'bringShort')}</small>}
                      </span>
                      <select
                        aria-label={tr('memoryKind')}
                        value={x.kind}
                        onChange={(e) => change(i, { kind: e.target.value as OwnKind })}
                      >
                        {/* Something with a day needs that day, which an old answer rarely has. */}
                        {ownKinds
                          .filter((kind) => kind !== 'plan')
                          .map((kind) => (
                            <option key={kind} value={kind}>
                              {tr(kindLabels[kind])}
                            </option>
                          ))}
                      </select>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{tr('bringNothing')}</p>
              )}
            </li>
          )}
        </ol>
        <footer className="row">
          <small className="grow">{tr('bringSafe')}</small>
          <button type="button" className="quietButton" onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button
            className="primary"
            type="submit"
            data-id="bringTake"
            disabled={!chosen.length || busy}
            data-busy={busy}
          >
            {tr('bringTake').replace('{n}', String(chosen.length))}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
