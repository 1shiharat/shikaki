import { RotateCcw } from 'lucide-react'
import { linesOf, shortName, type Edit } from '../../../core/looks/edits'
import { readColor } from '../../../core/looks/color'
import { hexOf } from '../../../core/looks/values'
import { tr } from '../../i18n'
import { swatch } from './color'
import { send, useDesk } from './bridge'

type Told = { key: string; name: string; from: string; to: string; back: () => void }
function rows(x: Edit): Told[] {
  const back = (keys: Edit['styles'][number]['key'][], what?: 'texts' | 'picture') => () =>
    send({ do: 'back', id: x.id, keys, what })
  return [
    ...(x.texts.length
      ? [
          {
            key: 'texts',
            name: tr('lookText'),
            from: x.texts.map((t) => t.from.trim().replace(/\s+/g, ' ')).join(' / '),
            to: x.texts.map((t) => t.to).join(' / '),
            back: back([], 'texts')
          }
        ]
      : []),
    ...(x.picture
      ? [{ key: 'picture', name: tr('lookPicture'), ...x.picture, back: back([], 'picture') }]
      : []),
    ...linesOf(x).map((line) => ({
      key: line.name,
      name: line.name === 'translate' ? tr('lookPlace') : line.name === 'scale' ? tr('lookScale') : line.name,
      from: line.from,
      to: line.to,
      back: back(line.keys)
    }))
  ]
}
/** Colors are shown as well as said. */
const Value = ({ children }: { children: string }) => (
  <span>
    {readColor(children) && <i className="swatch" style={swatch(children)} />}
    {readColor(children) ? hexOf(children) : children || '—'}
  </span>
)
/** Everything that was changed: what, from what, to what. Each of it can be taken back while its page is there. */
export function Changes({ edits, over }: { edits: Edit[]; over: boolean }) {
  const { picks } = useDesk()
  if (!edits.length) return <p className="empty">{tr('lookNoChanges')}</p>
  return (
    <div className="changes" onPointerLeave={() => send({ do: 'point' })}>
      <h2>{tr('lookChanged')}</h2>
      <ul>
        {edits.map((x) => {
          const all = x.gone ? [] : rows(x)
          return (
            <li key={x.id} data-on={picks.some((y) => y.id === x.id)}>
              <div className="one">
                <button
                  type="button"
                  data-change={x.id}
                  disabled={x.gone || over}
                  title={x.name}
                  onPointerEnter={() => send({ do: 'point', id: x.id })}
                  onFocus={() => send({ do: 'point', id: x.id })}
                  onClick={() => send({ do: 'pick', id: x.id })}
                >
                  <b className="clip">{shortName(x.name)}</b>
                  <small>
                    {x.gone ? tr('lookGone') : tr('lookItems').replace('{n}', () => String(all.length))}
                  </small>
                </button>
                {x.gone && !over && (
                  <button
                    type="button"
                    className="plain"
                    data-id="lookUngone"
                    onClick={() => send({ do: 'back', id: x.id, keys: [], what: 'gone' })}
                  >
                    {tr('lookBack')}
                  </button>
                )}
              </div>
              {all.length > 0 && (
                <dl>
                  {all.map((y) => (
                    <div key={y.key} data-line={y.key}>
                      <dt>{y.name}</dt>
                      <dd>
                        <Value>{y.from}</Value> <i aria-hidden>→</i> <Value>{y.to}</Value>
                      </dd>
                      {!over && (
                        <button
                          type="button"
                          className="icon"
                          title={tr('lookBackOne')}
                          aria-label={`${tr('lookBackOne')}: ${y.name}`}
                          onClick={y.back}
                        >
                          <RotateCcw />
                        </button>
                      )}
                    </div>
                  ))}
                </dl>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
