import { useState } from 'react'
import { Check, Download, HardDrive } from 'lucide-react'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { Group, Row } from './parts'

export function OptionalModel({ data, run }: { data: Snapshot; run: Run }) {
  const [busy, setBusy] = useState(false)
  if (!data.hasEngine) return null
  async function select(source: 'import' | 'download') {
    setBusy(true)
    try {
      await run('installModel', { source, confirmed: true })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Group title={tr('offlineModel')} help={tr('offlineModelHelp')} id="optionalModel">
      <Row
        label="Qwen2.5 Coder 0.5B · Q4_K_M · 469 MiB"
        icon={<HardDrive />}
        help={
          data.offlineModel ? (
            <span className="readiness" data-state="readyAI">
              {tr('readyAI')}
            </span>
          ) : (
            tr('modelOffer')
          )
        }
      >
        {data.offlineModel ? (
          <Check className="doneMark" />
        ) : (
          <>
            <button data-id="importModel" disabled={busy} onClick={() => select('import')}>
              {tr('importModel')}
            </button>
            <button data-id="fetchModel" disabled={busy} onClick={() => select('download')}>
              {busy ? <i className="spinner" /> : <Download />}
              {tr(busy ? 'loading' : 'fetchModel')}
            </button>
          </>
        )}
      </Row>
    </Group>
  )
}
