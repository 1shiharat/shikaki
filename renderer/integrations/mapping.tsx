import { RotateCcw } from 'lucide-react'
import type { Service } from '../../shared/integrations/catalog'
import { defaults, readPaths } from '../../shared/integrations/fields'
import { tr } from '../i18n'

const labels = ['collectionPath', '', 'senderName', 'title', 'fileContent', 'receivedAt']
const path = /^[\w-]+(\.[\w-]+)*$/
/** Which part of an answer is the sender, the title and so on, for services that answer differently. */
export function Mapping({
  service,
  value,
  change
}: {
  service: Service
  value: string
  change: (value: string) => void
}) {
  const fields = value ? (JSON.parse(value) as string[]) : readPaths(service, '')
  return (
    <div className="field" data-id="mapFields">
      <span className="row">
        <span className="grow">{tr('mapping')}</span>
        {value && (
          <button type="button" className="quietButton" onClick={() => change('')}>
            <RotateCcw />
            {tr('reset')}
          </button>
        )}
      </span>
      <small>{tr('mapHelp')}</small>
      <div className="fieldMap">
        {fields.map((at, i) =>
          service === 'mail' && i === 0 ? null : (
            <label key={i}>
              <span>{labels[i] ? tr(labels[i]) : 'ID'}</span>
              <input
                className="mono"
                data-path={i}
                value={at}
                required={i !== 0}
                maxLength={128}
                aria-invalid={!!at && !path.test(at)}
                placeholder={defaults[service][i]}
                onChange={(e) => {
                  const next = fields.slice()
                  next[i] = e.target.value
                  change(JSON.stringify(next))
                }}
              />
            </label>
          )
        )}
      </div>
    </div>
  )
}
