import { useState } from 'react'
import { ArrowDown, ChevronRight, Download, EyeOff, Search, X } from 'lucide-react'
import { summarize } from '../../core/playbooks/library'
import type { Report } from '../../shared/organization/report'
import { axes, type Query, type Statistics } from '../../shared/organization/statistics'
import { daysOf, reportAxes, sum } from '../../shared/organization/usage'
import { providerName, tr } from '../i18n'
import { Group, PageHead } from '../settings/parts'
import { abilities, count, money, percent, span, today, useStatistics, type OrgProps } from './data'
import { Change, DayBars, Face, Figure } from './figures'

type Line = Statistics['rows'][number]
const periods = [7, 30, 90] as const
const columns = {
  calls: { label: 'callCount', value: (x: Line) => x.calls, show: count },
  cost: { label: 'cost', value: (x: Line) => x.cost, show: money },
  tokens: { label: 'tokens', value: (x: Line) => x.tokens, show: count },
  failures: { label: 'failRate', value: (x: Line) => x.failures / x.calls, show: percent },
  ms: { label: 'averageTime', value: (x: Line) => (x.ms === null ? null : x.ms / x.calls), show: span }
} as const
type Column = keyof typeof columns
/** Where a click on a row leads: the next smaller question about the same thing. */
const next: Partial<Record<Query['axis'], Query['axis']>> = {
  org: 'department',
  department: 'team',
  team: 'person',
  day: 'model',
  provider: 'model'
}
/** The word for a person elsewhere labels a field to type a name into. */
const titleOf = (axis: Query['axis']) => (axis === 'person' ? 'people' : axis)
export function Usage({ org, run, report }: OrgProps & { report?: Report }) {
  const { gateway, everyone } = abilities(org)
  const [query, setQuery] = useState<Query>({
    axis: gateway && everyone ? 'department' : 'provider',
    from: today(-29),
    until: today(),
    filters: {},
    mine: !everyone
  })
  const [column, sort] = useState<Column>('calls')
  const [measure, setMeasure] = useState<'calls' | 'cost'>('calls')
  const [limit, setLimit] = useState(30)
  const [search, find] = useState('')
  const hits = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase())
  const change = (part: Partial<Query>) => {
    setLimit(30)
    find('')
    setQuery((old) => ({ ...old, ...part }))
  }
  const main = useStatistics(org, run, query, report)
  const daily = useStatistics(org, run, { ...query, axis: 'day' }, report)
  const people = query.axis === 'person'
  const label = (axis: Query['axis'], value: string) =>
    !value || value === '?'
      ? tr('unset')
      : axis === 'provider'
        ? providerName(value)
        : axis === 'outcome'
          ? tr(value === 'none' ? 'noAnswer' : value)
          : value
  // People are listed by name: this page is for planning, not for ranking colleagues.
  const rows = [...(main.data?.rows ?? [])].sort((a, b) =>
    people
      ? a.name.localeCompare(b.name)
      : query.axis === 'day'
        ? b.value.localeCompare(a.value)
        : (columns[column].value(b) ?? -1) - (columns[column].value(a) ?? -1)
  )
  const found = rows.filter((x) => hits(label(query.axis, x.name)))
  const peak = Math.max(1e-9, ...rows.map((x) => columns[column].value(x) ?? 0))
  const byDay = new Map(daily.data?.rows.map((x) => [x.value, x]))
  const every = daily.data?.rows ?? []
  const totals = {
    calls: every.reduce((n, x) => n + x.calls, 0),
    failures: every.reduce((n, x) => n + x.failures, 0),
    cost: sum(every.map((x) => x.cost)),
    ms: sum(every.map((x) => x.ms))
  }
  /** Totals are known only once the days are. */
  const known = (value: string) => (daily.data ? value : daily.state === 'loading' ? undefined : '—')
  const priors = rows.map((x) => x.prior)
  const prior = priors.includes(null) ? null : sum(priors)
  const length = daysOf(query).length
  const preset = query.until === today() ? periods.find((n) => n === length) : undefined
  const list = gateway ? axes : reportAxes
  const crumbs = Object.entries(query.filters) as [Query['axis'], string][]
  const named = (field: Query['axis'], value: string) =>
    field === 'department' ? names.get(value) || value : label(field, value)
  const [names, remember] = useState(new Map<string, string>())
  const failed = main.state === 'failed'
  return (
    <>
      <PageHead title={tr('usageTitle')} help={tr(everyone ? 'usageHelp' : 'usageMine')}>
        <button disabled={!rows.length} onClick={() => run('csv', { rows })}>
          <Download />
          CSV
        </button>
      </PageHead>
      <div className="filterBar">
        <div className="segments" role="group" aria-label={tr('period')}>
          {periods.map((n) => (
            <button
              key={n}
              aria-pressed={preset === n}
              onClick={() => change({ from: today(1 - n), until: today() })}
            >
              {tr('lastN').replace('{n}', String(n))}
            </button>
          ))}
        </div>
        <span className="dateRange" data-on={!preset}>
          <input
            type="date"
            aria-label={tr('from')}
            data-autosave
            max={query.until}
            value={query.from}
            onChange={(e) => e.target.value && change({ from: e.target.value })}
          />
          –
          <input
            type="date"
            aria-label={tr('until')}
            data-autosave
            min={query.from}
            max={today()}
            value={query.until}
            onChange={(e) => e.target.value && change({ until: e.target.value })}
          />
        </span>
        {everyone && (
          <label className="miniSwitch">
            <input
              type="checkbox"
              role="switch"
              data-autosave
              checked={query.mine}
              onChange={(e) => change({ mine: e.target.checked })}
            />
            {tr('onlyMe')}
          </label>
        )}
      </div>
      {crumbs.length > 0 && (
        <div className="crumbs">
          {crumbs.map(([field, value]) => (
            <button
              key={field}
              title={tr('removeFilter')}
              onClick={() => {
                const filters = { ...query.filters }
                delete filters[field]
                change({ filters, axis: field })
              }}
            >
              <small>{tr(titleOf(field))}</small>
              {named(field, value)}
              <X />
            </button>
          ))}
        </div>
      )}
      <div className="monthCard" data-reading={daily.state === 'loading' && every.length > 0}>
        <div className="figures">
          <Figure
            label={tr('callCount')}
            value={known(count(totals.calls))}
            note={daily.data && main.data && !main.data.hidden && <Change now={totals.calls} prior={prior} />}
          />
          <Figure label={tr('cost')} value={known(money(totals.cost))} />
          <Figure
            label={tr('didWell')}
            value={known(totals.calls ? percent(1 - totals.failures / totals.calls) : '—')}
          />
          <Figure
            label={tr('averageTime')}
            value={known(span(totals.ms === null || !totals.calls ? null : totals.ms / totals.calls))}
          />
        </div>
        <div className="chartHead">
          <b>{tr('day')}</b>
          <div className="segments" role="group" aria-label={tr('day')}>
            {(['calls', 'cost'] as const).map((key) => (
              <button key={key} aria-pressed={measure === key} onClick={() => setMeasure(key)}>
                {tr(columns[key].label)}
              </button>
            ))}
          </div>
        </div>
        <DayBars
          state={daily.state}
          label={tr(columns[measure].label)}
          format={columns[measure].show}
          days={daysOf(query).map((day) => {
            const row = byDay.get(day)
            return { day, value: row ? row[measure] : 0 }
          })}
          open={(day) => change({ filters: { ...query.filters, day }, axis: 'model' })}
        />
        {daily.data?.hidden && (
          <p className="footnote">
            <EyeOff />
            {tr('suppressed')}
          </p>
        )}
      </div>
      <Group title={tr('breakdown')} plain>
        <div className="chips" role="group" aria-label={tr('breakdown')}>
          {list
            .filter((axis) => axis !== 'org')
            .map((axis) => (
              <button key={axis} aria-pressed={axis === query.axis} onClick={() => change({ axis })}>
                {tr(titleOf(axis))}
              </button>
            ))}
        </div>
        {rows.length > 6 && (
          <label className="findBox usageFind">
            <Search />
            <input
              type="search"
              data-autosave
              data-id="usageFind"
              aria-label={tr('search')}
              placeholder={tr('search')}
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </label>
        )}
        {query.axis === 'playbook' && <Versions rows={rows} />}
        {rows.length ? (
          <div className="statTable" data-reading={main.state === 'loading'}>
            <table>
              <thead>
                <tr>
                  <th>{tr(titleOf(query.axis))}</th>
                  {Object.entries(columns).map(([key, { label }]) => (
                    <th key={key} aria-sort={!people && column === key ? 'descending' : undefined}>
                      <button disabled={people || query.axis === 'day'} onClick={() => sort(key as Column)}>
                        {tr(label)}
                        {!people && query.axis !== 'day' && column === key && <ArrowDown />}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {found.slice(0, limit).map((x) => {
                  const shown = columns[column].value(x)
                  const to = next[query.axis] ?? 'day'
                  const go = () => {
                    remember((old) => new Map(old).set(x.value, x.name))
                    change({
                      filters: { ...query.filters, [query.axis]: x.value },
                      axis: list.some((axis) => axis === to) ? to : 'day'
                    })
                  }
                  return (
                    <tr key={x.value} onClick={go}>
                      <th scope="row">
                        <button>
                          {people && <Face name={x.name} />}
                          <span className="clip">{label(query.axis, x.name)}</span>
                          <ChevronRight />
                        </button>
                        {!people && <i style={{ width: ((shown ?? 0) / peak) * 100 + '%' }} />}
                      </th>
                      {Object.entries(columns).map(([key, { value, show }]) => (
                        <td key={key} data-on={!people && column === key}>
                          {show(value(x))}
                          {key === 'failures' && x.failures > 0 && <small> {count(x.failures)}</small>}
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!found.length && <p className="groupEmpty">{tr('noHits')}</p>}
            {found.length > limit && (
              <button className="quietButton moreRows" onClick={() => setLimit(limit + 100)}>
                {tr('showMore')} · {found.length - limit}
              </button>
            )}
          </div>
        ) : (
          <div className="emptyCard" role="status">
            <p>{tr(main.state === 'loading' ? 'loading' : failed ? 'readFailed' : 'noUsage')}</p>
            {failed && <button onClick={main.reload}>{tr('tryAgain')}</button>}
          </div>
        )}
        {main.data?.hidden && (
          <p className="footnote">
            <EyeOff />
            {tr('suppressed')}
          </p>
        )}
      </Group>
    </>
  )
}
/** Whether a newer version of a procedure really does better than the one before. */
function Versions({ rows }: { rows: Line[] }) {
  return rows.map((row) => {
    const [name, version] = row.name.split(/@(?=[0-9]+$)/)
    const previous = version && rows.find((x) => x.name === name + '@' + (Number(version) - 1))
    if (!previous) return null
    const old = summarize(previous),
      now = summarize(row)
    return (
      <article key={row.value} className="versionCard">
        <header>
          <b>{name}</b>
          <small>
            v{Number(version) - 1} → v{version}
          </small>
        </header>
        {old && now ? (
          <dl>
            <dt>{tr('didWell')}</dt>
            <dd>
              {percent(old.rate)} → <b>{percent(now.rate)}</b>
            </dd>
            <dt>{tr('retries')}</dt>
            <dd>
              {count(old.redo)} → <b>{count(now.redo)}</b>
            </dd>
            <dt>{tr('costPerRun')}</dt>
            <dd>
              {money(old.cost)} → <b>{money(now.cost)}</b>
            </dd>
          </dl>
        ) : (
          <p>{tr('insufficient')}</p>
        )}
      </article>
    )
  })
}
