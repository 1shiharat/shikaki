import { useEffect, useRef, useState } from 'react'
import { ability, serves } from '../../shared/abilities'
import { modelTitle, pickerModels } from '../../shared/modelChoices'
import { tui } from '../../shared/catalog'
import type { Run, Snapshot } from '../../shared/model'
import { providerName, tr } from '../i18n'
import { levels } from '../sessions/modelBar'
import { ProviderMark } from '../shell/providerMark'

/** What the app itself says when it does not let an agent begin, or go on. */
const plain: Record<string, string> = {
  policyError: 'policyError',
  Images: 'picturesKept',
  'CLI requires write access': 'aiUnheld',
  'CLI cannot run scheduled tasks without read-only isolation': 'aiUnheld',
  'Not held to reading': 'aiUnheld',
  'Asked by one that only reads': 'aiAskedByReader',
  'Agent settings': 'aiUnread',
  'Agent too old': 'aiTooOld',
  'Model ID': 'aiModel',
  'Model without tools': 'aiModelNoTools',
  'Too many rounds': 'aiRounds'
}
export const plainly = (said: string) => (Object.hasOwn(plain, said) ? tr(plain[said]) : undefined)
type Known = Pick<Snapshot, 'ready' | 'bridged' | 'apis'>
/** Those a bot can work with on this computer now. */
export const usableAI = (s: Known) => s.ready.filter((x) => serves(x, s.bridged))
/** The model it begins with. A service has to be told one, the others have one of their own. */
export const firstModel = (s: Snapshot, provider: string) =>
  Object.hasOwn(s.apis, provider) ? (pickerModels(s, provider)[0] ?? '') : ''
/** A service cannot be asked before somebody says which of its models is meant. */
export const unnamed = (s: Known, { provider, model }: { provider: string; model: string }) =>
  !model && Object.hasOwn(s.apis, provider)
/** Whether nothing is missing for a request. */
export const answerable = (s: Snapshot, way: { provider: string; model: string }) =>
  usableAI(s).includes(way.provider) && !unnamed(s, way)

/** What the chosen AI cannot do, in one line. */
export function limitOf(s: Known, provider: string) {
  if (!serves(provider, s.bridged)) return whyNot(provider)
  if (!s.ready.includes(provider)) return 'aiNotReady'
  const { hands, alone } = ability(provider)
  if (!hands) return 'aiWordsOnly'
  return alone === 'none' ? 'aiNotAlone' : alone === 'read' ? 'aiReadsAlone' : undefined
}
const whyNot = (provider: string) =>
  Object.hasOwn(tui, provider)
    ? 'aiInTerminal'
    : ability(provider).tools === 'bridge'
      ? 'aiNoBridge'
      : 'aiNoTools'
/** What is here but cannot work for a bot, by the reason. */
function unable(s: Known & Pick<Snapshot, 'detected'>) {
  const here = new Set([...s.ready, ...s.detected.filter((x) => Object.hasOwn(tui, x))])
  const reasons = new Map<string, string[]>()
  for (const x of here) {
    if (serves(x, s.bridged) || x === 'MCP' || x === 'local' || x.startsWith('@')) continue
    reasons.set(whyNot(x), [...(reasons.get(whyNot(x)) ?? []), x])
  }
  return [...reasons]
}
type Chosen = { provider: string; model: string; effort: string }
/** Chooses the AI of a bot, and its model. */
export function AIFields({
  way,
  snapshot: s,
  run,
  draft,
  change
}: {
  way: Chosen
  snapshot: Snapshot
  run: Run
  /** Nothing of it counts yet, because something is missing. */
  draft?: boolean
  change: (next: Partial<Chosen>) => void
}) {
  const grid = useRef<HTMLDivElement>(null)
  const [loading, load] = useState(false)
  const [custom, write] = useState('')
  const usable = usableAI(s)
  // What it has now stays, or nobody would see why it does not answer.
  const shown = usable.includes(way.provider) || !way.provider ? usable : [way.provider, ...usable]
  const api = Object.hasOwn(s.apis, way.provider)
  const models = [...new Set([way.model, ...pickerModels(s, way.provider)])].filter(Boolean)
  const steps = levels(s, way.provider, way.model)
  const limit = way.provider && limitOf(s, way.provider)
  const program = s.acp.includes(way.provider)
  const others = unable(s)
  // A program knows its own models. They are asked for when somebody looks at them.
  useEffect(() => {
    if (!program) return
    let here = true
    load(true)
    void run('listModels', { provider: way.provider }).finally(() => here && load(false))
    return () => {
      here = false
      load(false)
    }
  }, [way.provider])
  const name = () => custom.trim() && change({ model: custom.trim(), effort: '' })
  const choose = (provider: string) =>
    provider !== way.provider && change({ provider, model: firstModel(s, provider), effort: '' })
  return (
    <>
      <div className="wayRow wayAI">
        <span>{tr('botAI')}</span>
        <div
          className="aiGrid"
          role="radiogroup"
          aria-label={tr('botAI')}
          ref={grid}
          onKeyDown={(e) => {
            const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
            if (!by) return
            e.preventDefault()
            const all = [...grid.current!.querySelectorAll('button')]
            const at = all.indexOf(document.activeElement as HTMLButtonElement)
            // Every conversation follows the choice, so passing by chooses nothing yet.
            all[(at + by + all.length) % all.length].focus()
          }}
        >
          {shown.map((x, i) => (
            <button
              type="button"
              key={x}
              role="radio"
              data-provider={x}
              aria-checked={way.provider === x}
              tabIndex={way.provider === x || (!way.provider && !i) ? 0 : -1}
              title={providerName(x)}
              onClick={() => choose(x)}
            >
              <ProviderMark name={x} />
              <span className="clip">{providerName(x)}</span>
              {Object.hasOwn(s.apis, x) && <small>API</small>}
            </button>
          ))}
        </div>
        {limit && (
          <small className="aiLimit" data-id="aiLimit" data-limit={limit} key={way.provider}>
            {tr(limit)}
          </small>
        )}
        {others.length > 0 && (
          <ul className="aiOthers" data-id="aiOthers">
            {others.map(([reason, list]) => (
              <li key={reason} data-reason={reason}>
                <span aria-hidden>
                  {list.slice(0, 6).map((x) => (
                    <ProviderMark key={x} name={x} />
                  ))}
                </span>
                <small>
                  {list.map(providerName).join(', ')} — {tr(reason)}
                </small>
              </li>
            ))}
          </ul>
        )}
      </div>
      <label className="wayRow wayModel">
        <span>
          {tr('model')}
          {loading && models.length < 2 && <small role="status">{tr('modelsLoading')}</small>}
          {draft && (
            <small role="status" data-id="aiDraft">
              {tr('aiModelDraft')}
            </small>
          )}
        </span>
        {api && !models.length ? (
          <div className="row">
            <input
              data-id="botModelId"
              placeholder={tr('customModel')}
              maxLength={200}
              value={custom}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
                // It may stand in a form, which would take this as the end.
                e.preventDefault()
                name()
              }}
            />
            <button type="button" disabled={!custom.trim()} onClick={name}>
              {tr('save')}
            </button>
          </div>
        ) : (
          <select
            data-id="botModel"
            value={way.model}
            onChange={(e) => change({ model: e.target.value, effort: '' })}
          >
            {(!api || !way.model) && <option value="">{tr(api ? 'aiModel' : 'auto')}</option>}
            {models.map((x) => (
              <option key={x} value={x}>
                {modelTitle(s, way.provider, x)}
              </option>
            ))}
          </select>
        )}
      </label>
      {(steps.length > 1 || way.effort) && (
        <label className="wayRow">
          <span>{tr('effort')}</span>
          <select data-id="botEffort" value={way.effort} onChange={(e) => change({ effort: e.target.value })}>
            {[...new Set([...steps, way.effort])].map((x) => (
              <option key={x} value={x}>
                {tr(x || 'auto')}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  )
}
