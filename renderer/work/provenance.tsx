import { useState } from 'react'
import { Search, Stamp } from 'lucide-react'
import type { TraceResult } from '../../core/provenance/trace'
import type { Request } from '../../shared/ipc'
import type { Run } from '../../shared/model'
import { providerName, tr } from '../i18n'

type Action = Request<'provenance'>['trace']['action']
const shown = ['requester', 'agent', 'model', 'approver', 'playbook', 'policy', 'commit'] as const
const labels: Record<(typeof shown)[number], string> = {
  requester: 'whoAsked',
  agent: 'provider',
  model: 'model',
  approver: 'whoApproved',
  playbook: 'playbook',
  policy: 'policy',
  commit: 'commitName'
}
/** Who asked for these lines, which AI wrote them and who approved the result. */
export function Provenance({ run, sid, approved }: { run: Run; sid: number; approved: boolean }) {
  const [path, setPath] = useState('')
  const [start, setStart] = useState(1)
  const [end, setEnd] = useState(1)
  const [result, setResult] = useState<TraceResult>()
  const [busy, wait] = useState(false)
  async function ask(action: Action) {
    wait(true)
    setResult(
      await run('provenance', {
        sid,
        trace: { action, path: path.trim(), start, end: Math.max(start, end), expected: result?.digest }
      })
    )
    wait(false)
  }
  const { record } = result ?? {}
  return (
    <form
      className="policyCheck"
      onChange={() => setResult(undefined)}
      onSubmit={(e) => {
        e.preventDefault()
        void ask('lookup')
      }}
    >
      <label className="field">
        {tr('fileName')}
        <input
          name="path"
          className="mono"
          required
          placeholder="src/report/summary.ts"
          value={path}
          onChange={(e) => setPath(e.target.value)}
        />
      </label>
      <div className="lineRange">
        {tr('line')}
        <input
          type="number"
          aria-label={tr('line')}
          min={1}
          value={start}
          onChange={(e) => setStart(Math.max(1, Number(e.target.value) || 1))}
        />
        –
        <input
          type="number"
          aria-label={tr('lastLine')}
          min={start}
          value={Math.max(start, end)}
          onChange={(e) => setEnd(Math.max(1, Number(e.target.value) || 1))}
        />
        <span className="grow" />
        <button disabled={!path.trim() || busy}>
          <Search />
          {tr('lookUp')}
        </button>
        {approved && (
          <button type="button" disabled={!path.trim() || busy} onClick={() => ask('preview')}>
            <Stamp />
            {tr('leaveRecord')}
          </button>
        )}
      </div>
      {result && !record && (
        <p className="footnote" role="status">
          {tr(
            {
              unknown: 'noTrace',
              invalid: 'brokenTrace',
              saved: 'saved',
              check: 'traceCheck',
              preview: 'preview'
            }[result.status]
          )}
        </p>
      )}
      {record && (
        <div className="traceCard" role="status">
          <dl>
            {shown
              .filter((key) => record[key])
              .map((key) => (
                <div key={key}>
                  <dt>{tr(labels[key])}</dt>
                  <dd>
                    {key === 'agent'
                      ? providerName(record.agent)
                      : key === 'commit'
                        ? record.commit.slice(0, 10)
                        : record[key]}
                  </dd>
                </div>
              ))}
            {record.tests.length > 0 && (
              <div>
                <dt>{tr('testing')}</dt>
                <dd>{record.tests.join('\n')}</dd>
              </div>
            )}
          </dl>
          {result?.status === 'preview' && (
            <button type="button" className="primary" disabled={busy} onClick={() => ask('record')}>
              {tr('noteConsent')}
            </button>
          )}
        </div>
      )}
    </form>
  )
}
