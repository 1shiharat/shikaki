import { useState } from 'react'
import { Download, Search, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react'
import type { Report } from '../../shared/organization/report'
import { locale, tr } from '../i18n'
import { Group, PageHead, Row } from '../settings/parts'
import { verify } from '../shell/controls'
import { toast } from '../shell/toast'
import { abilities, useDirectory, useRead, type OrgProps } from './data'
import { Face } from './figures'

/** Actions that change something, in the words of the pages they come from. */
const names: Record<string, string> = {
  register: 'didJoin',
  invite: 'didInvite',
  bulk: 'didInvite',
  assign: 'didAssign',
  unit: 'didUnit',
  role: 'didRole',
  retire: 'didRetire',
  revoke: 'didRetire',
  withdraw: 'didWithdraw',
  policy: 'didPolicy',
  scopeRules: 'didPolicy',
  allocate: 'didLimit',
  privacy: 'didMinimum',
  purge: 'didPurge',
  share: 'didShare',
  resolve: 'didResolve',
  offer: 'didOffer',
  accept: 'didAccept',
  cancel: 'didCancel',
  deliver: 'didDeliver',
  decide: 'didDecide',
  propose: 'didPropose',
  publish: 'didPublish',
  feedback: 'didFeedback',
  outcome: 'didFeedback',
  loginEnable: 'didLogin',
  loginApprove: 'didApprove',
  loginReject: 'didReject',
  loginDrop: 'didDrop',
  loginRestore: 'didRestore',
  loginTransfer: 'didTransfer'
}
type Entry = { ts: string; actor: string; action: string; target?: string | null; hash?: string }
export function Records({ org, run, report }: OrgProps & { report?: Report }) {
  const { gateway, can } = abilities(org)
  const { data, state, reload } = useRead(
    async () => (gateway ? run('operations', { command: { action: 'history' } }) : null),
    org.org
  )
  const directory = useDirectory(run, gateway)
  const [query, search] = useState('')
  const [changes, onlyChanges] = useState(true)
  const [limit, setLimit] = useState(80)
  const all: Entry[] = gateway ? (data?.history ?? []) : (report?.audit ?? [])
  const target = (x: Entry) => {
    const id = x.target ?? ''
    const person = directory.data?.people.find((p) => p.id === id)?.person
    const place = directory.data?.departments.find((u) => u.id === id)?.name
    // An identifier nobody can read adds nothing. It stays in the exported file.
    return person ?? place ?? (/^[a-f0-9-]{16,}$/i.test(id) ? '' : id)
  }
  const label = (x: Entry) => (names[x.action] ? tr(names[x.action]) : tr('didLook') + ' · ' + x.action)
  const words = query.trim().toLocaleLowerCase()
  const list = all.filter(
    (x) =>
      (!changes || names[x.action]) &&
      (x.actor + ' ' + label(x) + ' ' + target(x)).toLocaleLowerCase().includes(words)
  )
  const groups = new Map<string, Entry[]>()
  for (const x of list.slice(0, limit)) {
    const day = new Date(x.ts).toLocaleDateString(locale, { month: 'long', day: 'numeric', weekday: 'short' })
    groups.set(day, [...(groups.get(day) ?? []), x])
  }
  return (
    <>
      <PageHead title={tr('audit')} help={tr('auditHelp')}>
        <button
          disabled={!list.length}
          onClick={() => run('csv', { rows: list.map((x) => ({ ...x, target: x.target ?? '' })) })}
        >
          <Download />
          CSV
        </button>
      </PageHead>
      {data?.valid !== undefined && (
        <div className="notice" data-kind={data.valid ? 'info' : 'error'} role="status">
          {data.valid ? <ShieldCheck /> : <ShieldAlert />}
          <span>{tr(data.valid ? 'auditWhole' : 'auditBroken')}</span>
        </div>
      )}
      <div className="filterBar">
        <label className="sideSearch grow">
          <Search />
          <input
            type="search"
            placeholder={tr('findRecord')}
            aria-label={tr('findRecord')}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div className="segments" role="group" aria-label={tr('status')}>
          {[true, false].map((key) => (
            <button key={String(key)} aria-pressed={changes === key} onClick={() => onlyChanges(key)}>
              {tr(key ? 'changes' : 'all')}
            </button>
          ))}
        </div>
      </div>
      {[...groups].map(([day, items]) => (
        <Group key={day} title={day}>
          {items.map((x, i) => (
            <div key={x.hash ?? i} className="recordRow">
              <Face name={x.actor} />
              <span className="grow">
                <b>{x.actor}</b> {label(x)}
                {target(x) && target(x) !== x.actor && <small> · {target(x)}</small>}
              </span>
              <time dateTime={x.ts}>
                {new Date(x.ts).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
              </time>
            </div>
          ))}
        </Group>
      ))}
      {list.length > limit && (
        <button className="quietButton moreRows" onClick={() => setLimit(limit + 200)}>
          {tr('showMore')} · {list.length - limit}
        </button>
      )}
      {!list.length && (
        <div className="emptyCard" role="status">
          <p>{tr(state === 'loading' ? 'loading' : state === 'failed' ? 'readFailed' : 'noRecords')}</p>
          {state === 'failed' && <button onClick={reload}>{tr('tryAgain')}</button>}
        </div>
      )}
      {(gateway ? can('administer') : can('admin')) && (
        <Group title={tr('eraseContent')}>
          <Row label={tr('purge')} help={tr('purgeHelp')}>
            <button
              className="dangerText"
              data-id="purge"
              onClick={async () => {
                if (!(await verify(tr('purgeHelp'), true, tr('purge'), tr('cancelChoice'), true))) return
                await run('purge')
                toast(tr('purged'), { kind: 'done' })
              }}
            >
              <Trash2 />
              {tr('purge')}
            </button>
          </Row>
        </Group>
      )}
    </>
  )
}
