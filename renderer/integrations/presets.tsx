import { useEffect, useState } from 'react'
import { ChevronRight, ClipboardPaste, Save, Trash2 } from 'lucide-react'
import type { Preset, Service } from '../../shared/integrations/catalog'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { toast } from '../shell/toast'

type Value = NonNullable<Preset>['value']
/** Settings prepared by the organization. People with the right can store the current ones for a department. */
export function Presets({
  service,
  org,
  rights,
  run,
  value,
  apply
}: {
  service: Service
  org: string
  rights: string[]
  run: Run
  value: Value
  apply: (value: Value) => void
}) {
  const [mine, setMine] = useState<Preset>()
  const [units, setUnits] = useState<{ id: string; name: string }[]>([])
  const [unit, setUnit] = useState('')
  const [stored, setStored] = useState<Preset>()
  const [busy, wait] = useState(false)
  const editor = rights.includes('govern')
  useEffect(() => {
    void run('preset', { service }).then(setMine)
    if (editor)
      void run('directory', { command: { action: 'directory' } }).then((x) => {
        const list = x?.departments ?? []
        setUnits(list)
        if (!rights.includes('audit') && list[0]) setUnit(list[0].id)
      })
  }, [service])
  useEffect(() => {
    if (editor) void run('preset', { service, unit }).then(setStored)
  }, [service, unit])
  async function store(next: Value | null) {
    wait(true)
    const done = await run('preset', { service, unit, value: next })
    wait(false)
    if (done === undefined) return
    setStored(done)
    // The one just stored may be the one that applies here.
    void run('preset', { service }).then(setMine)
    toast(tr('saved'), { kind: 'done' })
  }
  if (!mine && !editor) return null
  return (
    <div className="presetBox" data-id="preset">
      {mine && (
        <div className="row">
          <span className="grow">
            <b>{tr('presetReady').replace('{name}', mine.source || org)}</b>
            <small className="clip">
              {mine.value.target} · {tr('lastN').replace('{n}', String(mine.value.days))}
            </small>
          </span>
          <button type="button" onClick={() => apply(mine.value)}>
            <ClipboardPaste />
            {tr('fillPreset')}
          </button>
        </div>
      )}
      {editor && (
        <details>
          <summary>
            <ChevronRight className="chevron" />
            {tr('makePreset')}
          </summary>
          <small>{tr('presetFields')}</small>
          <div className="row">
            <select aria-label={tr('department')} value={unit} onChange={(e) => setUnit(e.target.value)}>
              {rights.includes('audit') && <option value="">{org}</option>}
              {units.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <button type="button" disabled={busy || !value.target.trim()} onClick={() => store(value)}>
              <Save />
              {tr('savePreset')}
            </button>
            {stored && (
              <button
                type="button"
                className="iconButton"
                data-danger
                title={tr('removePreset')}
                disabled={busy}
                onClick={() => store(null)}
              >
                <Trash2 />
              </button>
            )}
          </div>
        </details>
      )}
    </div>
  )
}
