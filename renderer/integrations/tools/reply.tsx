import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import {
  detailKey,
  guessList,
  rowsOf,
  sample,
  type Field,
  type Fields,
  type Sample
} from '../../../core/inbox/reading'
import { at, type Path } from '../../../core/inbox/slots'
import { locale, tr } from '../../i18n'
import { senderName } from '../../inbox/queue'
import { ProviderMark } from '../../shell/providerMark'
import { ago } from '../../sidebar/state'

export const fieldNames: [Field, string][] = [
  ['sender', 'feedSender'],
  ['subject', 'subject'],
  ['body', 'feedBody'],
  ['at', 'feedTime'],
  ['id', 'feedNumber']
]
const same = (a: Path, b: Path) => a.length === b.length && a.every((x, i) => x === b[i])
/** The samples a reply gives when it is read this way, as they would stand in the inbox. */
export const samplesOf = (value: unknown, fields: Fields, most = 3): Sample[] =>
  (rowsOf(value, fields.list) ?? []).slice(0, most).map((row) => sample(row, fields))

/** Looks like the list of the inbox, and says inside of the row what could not be read. */
export function Samples({ rows, still }: { rows: Sample[]; still?: boolean }) {
  const now = Date.now()
  if (!rows.length) return <p className="quiet samplesNone">{tr('feedNothing')}</p>
  const lacking = (name: string) => (
    <em className="lacking">{tr('feedMissing').replace('{name}', () => tr(name))}</em>
  )
  return (
    <ol className="mailSamples" data-still={still} aria-label={tr('feedSamples')}>
      {rows.map((x, n) => (
        <li key={n} className="sampleRow" style={{ '--n': n } as React.CSSProperties}>
          <span className="mailMark">
            <ProviderMark name="mcp" />
          </span>
          <span className="rowText">
            <span className="rowTitle">
              <span className="clip grow">{x.sender ? senderName(x.sender) : lacking('feedSender')}</span>
              {x.at ? <time>{ago(x.at, now, locale)}</time> : lacking('feedTime')}
            </span>
            <span className="mailSubject clip">{x.subject || lacking('subject')}</span>
            <span className="sampleBody">{x.body || lacking('feedBody')}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}
function Leaf({ value }: { value: unknown }) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ') : String(value)
  return <span className="clip treeValue">{text || '—'}</span>
}
/** A reply as it came. Every value is a button that puts its place into the chosen field. */
function Branch({
  name,
  value,
  where,
  used,
  pick
}: {
  name: string
  value: unknown
  where: Path
  used: (where: Path) => string | undefined
  pick: (where: Path) => void
}) {
  const nested = typeof value === 'object' && value !== null
  const list = Array.isArray(value)
  // The first items say enough. The others look the same.
  const [open, toggle] = useState(where.length < 3 && !(list && where.length > 2) && !/^[1-9]/.test(name))
  const label = name === detailKey ? tr('feedDetailReply') : name
  if (!nested) {
    const use = used(where)
    return (
      <button
        type="button"
        className="treeLeaf"
        data-used={!!use}
        data-path={where.join('.')}
        onClick={() => pick(where)}
      >
        <span className="treeKey">{label}</span>
        <Leaf value={value} />
        {use && <small>{use}</small>}
      </button>
    )
  }
  const entries = Object.entries(value)
  return (
    <div className="treeBranch">
      <button type="button" aria-expanded={open} onClick={() => toggle(!open)}>
        <ChevronRight className="chevron" />
        <span className="treeKey">{label || tr('feedReply')}</span>
        <small>{entries.length}</small>
      </button>
      {open && (
        <div>
          {entries.map(([key, x]) => (
            <Branch key={key} name={key} value={x} where={[...where, key]} used={used} pick={pick} />
          ))}
        </div>
      )}
    </div>
  )
}
/** The reply on the left, and what each of its values is used for on the right. */
export function Mapping({
  value,
  fields,
  change
}: {
  value: unknown
  fields: Fields
  change: (fields: Fields) => void
}) {
  const [field, choose] = useState<Field>('sender')
  const { list } = fields
  /** The place inside of one item, if it stands in the list that is read. */
  const inside = (where: Path) => {
    const whole = Array.isArray(at(value, list))
    const start = list.length + (whole ? 1 : 0)
    return where.length > start && same(where.slice(0, list.length), list) ? where.slice(start) : undefined
  }
  const used = (where: Path) => {
    const place = inside(where)
    const names = fieldNames.filter(([x]) => place && fields[x] && same(fields[x], place))
    return names.map(([, name]) => tr(name)).join(', ') || undefined
  }
  const pick = (where: Path) => {
    const place = inside(where)
    if (place) change({ ...fields, [field]: place })
    else {
      // Another list was meant. The outermost one around the value is where its items stand.
      let depth = where.findIndex((_, n) => Array.isArray(at(value, where.slice(0, n))))
      if (depth < 0) depth = guessList(value).length ? where.length - 1 : 0
      const around = where.slice(0, depth)
      const rest = where.slice(depth + (Array.isArray(at(value, around)) ? 1 : 0))
      change({ list: around, [field]: rest })
    }
    const next = fieldNames[fieldNames.findIndex(([x]) => x === field) + 1]
    if (next && !fields[next[0]]) choose(next[0])
  }
  const row = rowsOf(value, list)?.[0]
  return (
    <div className="mapping">
      <div className="replyTree" aria-label={tr('feedReply')} role="group">
        <Branch name="" value={value} where={[]} used={used} pick={pick} />
      </div>
      <div className="fieldPick" role="radiogroup" aria-label={tr('feedFields')}>
        {fieldNames.map(([x, name]) => {
          const shown = row && fields[x] ? at(row, fields[x]) : undefined
          return (
            <button
              type="button"
              key={x}
              role="radio"
              data-field={x}
              aria-checked={field === x}
              data-empty={!fields[x]}
              onClick={() => choose(x)}
            >
              <b>{tr(name)}</b>
              <span className="clip">
                {fields[x]
                  ? typeof shown === 'object'
                    ? fields[x].join(' › ')
                    : String(shown ?? fields[x].join(' › '))
                  : tr(x === 'id' ? 'feedNumberNone' : 'feedNotChosen')}
              </span>
            </button>
          )
        })}
        <small>{tr('feedMapHelp')}</small>
      </div>
    </div>
  )
}
