import { useState } from 'react'
import { Check, ChevronRight, ShieldCheck, ShieldX } from 'lucide-react'
import { rules, type IssueKind } from '../../core/policy/rules'
import type { Reply } from '../../shared/ipc'
import type { Run, Snapshot } from '../../shared/model'
import { pickerModels } from '../../shared/modelChoices'
import { providerName, tr } from '../i18n'

const reasons: Record<IssueKind, string> = {
  providers: 'gateProvider',
  models: 'gateModel',
  tools: 'gatePlugin',
  permissions: 'gateWrite',
  cli: 'gateCli',
  network: 'gateNetwork',
  personal: 'gateAccount',
  full: 'gateFull',
  budget: 'gateUsage'
}
/** Answers "may this run?" before anybody tries, and names the rule that says no. */
export function PolicyCheck({ sid, run, snapshot }: { sid: number; run: Run; snapshot: Snapshot }) {
  const [provider, setProvider] = useState(snapshot.t?.provider ?? 'claude')
  const [model, setModel] = useState(snapshot.t?.model || '')
  const [write, setWrite] = useState(true)
  const [own, setOwn] = useState('')
  const [result, setResult] = useState<Reply<'simulate'>>()
  const [busy, wait] = useState(false)
  const readable = () => {
    try {
      return !own.trim() || rules.safeParse(JSON.parse(own)).success
    } catch {
      return false
    }
  }
  const ready = readable()
  async function ask(save = false) {
    wait(true)
    setResult(await run('simulate', { sid, provider, model, write, tool: '', preview: own.trim(), save }))
    wait(false)
  }
  const names = (source: string) =>
    source === 'personal' ? tr('yourOwnRule') : source === 'preview' ? tr('triedRule') : source
  return (
    <div className="policyCheck" onChange={() => setResult(undefined)}>
      <div className="formPair">
        <label className="field">
          {tr('provider')}
          <select
            value={provider}
            onChange={(e) => {
              setProvider(e.target.value)
              setModel('')
            }}
          >
            {[...new Set([provider, ...snapshot.providers])].map((x) => (
              <option key={x} value={x}>
                {providerName(x)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {tr('model')}
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="">{tr('auto')}</option>
            {[...new Set([model, ...pickerModels(snapshot, provider)])].filter(Boolean).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="miniSwitch">
        <input type="checkbox" role="switch" checked={write} onChange={(e) => setWrite(e.target.checked)} />
        {tr('mayWrite')}
      </label>
      <details>
        <summary>
          <ChevronRight className="chevron" />
          {tr('ownRules')}
        </summary>
        <textarea
          className="mono"
          aria-label={tr('ownRules')}
          rows={3}
          value={own}
          placeholder={JSON.stringify({ version: 1, network: false })}
          onChange={(e) => setOwn(e.target.value)}
        />
        {!ready && <p className="dangerText">{tr('invalid')}</p>}
        <button disabled={!ready || busy} onClick={() => ask(true)}>
          {tr('ownRulesSave')}
        </button>
      </details>
      <button className="checkNow" disabled={!ready || busy} onClick={() => ask()}>
        {busy ? <i className="spinner" /> : <Check />}
        {tr('checkRules')}
      </button>
      {result && (
        <div className="notice" data-kind={result.allowed ? 'info' : 'error'} role="status">
          {result.allowed ? <ShieldCheck /> : <ShieldX />}
          <div>
            {result.allowed ? (
              <p>{tr(result.approvals.length ? 'gateApproval' : 'allowedHere')}</p>
            ) : (
              result.issues.map((x, i) => (
                <p key={i}>
                  {tr(reasons[x.kind])} <small>{names(x.source)}</small>
                </p>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
