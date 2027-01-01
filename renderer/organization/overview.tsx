import type { ReactNode } from 'react'
import {
  ArrowRight,
  BadgeCheck,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Gauge,
  History,
  Inbox,
  KeyRound,
  Quote,
  RefreshCw,
  UserRoundX
} from 'lucide-react'
import type { Report } from '../../shared/organization/report'
import { daysOf, monthEnd } from '../../shared/organization/usage'
import { fmt, providerName, tr } from '../i18n'
import { Group, Row, Switch } from '../settings/parts'
import { kindName } from '../settings/aiAccounts'
import {
  abilities,
  count,
  money,
  percent,
  today,
  useDirectory,
  useRead,
  useStatistics,
  type OrgProps
} from './data'
import { Change, DayBars, Figure, Limit } from './figures'

/** The first page: what needs a decision, then where the month stands. */
export function Overview({
  org,
  run,
  open,
  show,
  report,
  annotate
}: OrgProps & { report?: Report; show: (page: string) => void; annotate: (text: string) => void }) {
  const { can, gateway, everyone } = abilities(org)
  const period = { from: today(-29), until: today(), filters: {}, mine: !everyone }
  const all = useStatistics(org, run, { ...period, axis: 'org' }, report)
  const daily = useStatistics(org, run, { ...period, axis: 'day' }, report)
  const work = useRead(
    async () => (gateway ? run('exchange', { command: { action: 'exchange' } }) : null),
    org.org
  )
  const directory = useDirectory(run, gateway)
  const login = useRead(
    async () =>
      gateway && org.access === 'owner' && org.login
        ? run('companyLogin', { command: { action: 'admin' } })
        : null,
    org.org
  )
  const attention = all.data?.attention
  const name = (id: string) => directory.data?.people.find((x) => x.id === id)?.person ?? ''
  const mine = (work.data ?? []).filter(
    (x) =>
      !x.packet.artifact &&
      ((x.state === 'pending' && x.to === org.self) || (x.state === 'review' && x.approver === org.self))
  )
  const { budget, warning } = org.policy
  const near = [
    ...(budget > 0 && org.known >= (warning || budget)
      ? [{ unit: '', name: org.name, spent: org.known, budget }]
      : []),
    ...org.funds.filter((x) => x.spent >= (x.warning || x.budget))
  ]
  const waiting = login.data?.status === 'admin' ? login.data.pending.length : 0
  const total = all.data?.rows[0]
  const todo: { key: string; icon: ReactNode; label: string; note?: string; run: () => void }[] = [
    ...mine.slice(0, 4).map((x) => ({
      key: x.id,
      icon: <Inbox />,
      label: x.packet.goal,
      note: [tr(x.state === 'review' ? 'waitsApproval' : 'waitsPickup'), name(x.from), fmt(x.sent * 1000)]
        .filter(Boolean)
        .join(' · '),
      run: () => open('shared')
    })),
    ...near.map((x) => ({
      key: 'near' + x.unit,
      icon: <Gauge />,
      label: tr(x.spent >= x.budget ? 'overLimit' : 'nearLimit').replace('{name}', x.name),
      note: money(x.spent) + ' / ' + money(x.budget),
      run: () => open('policy')
    })),
    ...(waiting
      ? [
          {
            key: 'login',
            icon: <KeyRound />,
            label: tr('waitingPeople'),
            note: count(waiting),
            run: () => open('login')
          }
        ]
      : []),
    ...(attention?.reviews
      ? [
          {
            key: 'reviews',
            icon: <BadgeCheck />,
            label: tr('waitingReviews'),
            note: count(attention.reviews),
            run: () => show('library')
          }
        ]
      : []),
    ...(attention?.older
      ? [
          {
            key: 'older',
            icon: <History />,
            label: tr('waitingOlder'),
            note: count(attention.older),
            run: () => show('library')
          }
        ]
      : []),
    ...(attention?.failed
      ? [
          {
            key: 'failed',
            icon: <CircleAlert />,
            label: tr('failedToday'),
            note: count(attention.failed),
            run: () => open('usage')
          }
        ]
      : []),
    // Before anybody has used it, this would only list the people who just joined.
    ...(can('manage') && total && all.data?.inactive
      ? [
          {
            key: 'idle',
            icon: <UserRoundX />,
            label: tr('idlePeople'),
            note: count(all.data.inactive),
            run: () => open('team')
          }
        ]
      : [])
  ]
  const reading = [all, work, login].some((x) => x.state === 'loading')
  const unknown = all.state === 'loading' ? undefined : '—'
  const again = () => [all, daily, work, directory, login].forEach((x) => void x.reload())
  const values = new Map(daily.data?.rows.map((x) => [x.value, x]))
  const days = daysOf(period).map((day) => ({ day, value: values.get(day)?.calls ?? 0 }))
  return (
    <>
      <Group
        id="attention"
        title={tr('attention')}
        action={
          <button className="iconButton" title={tr('refresh')} data-busy={reading} onClick={again}>
            <RefreshCw />
          </button>
        }
      >
        {todo.length ? (
          todo.map((x) => (
            <button key={x.key} className="todoRow" onClick={x.run}>
              <span className="settingIcon">{x.icon}</span>
              <span className="settingText">
                <b className="clip">{x.label}</b>
                {x.note && <small>{x.note}</small>}
              </span>
              <ChevronRight />
            </button>
          ))
        ) : (
          <p className="groupEmpty calmLine" role="status">
            {reading ? (
              tr('loading')
            ) : (
              <>
                <CircleCheck />
                {tr('allCalm')}
              </>
            )}
          </p>
        )}
      </Group>

      <Group
        title={tr(everyone ? 'lastDays' : 'yourLastDays')}
        plain
        action={
          <button className="quietButton" onClick={() => open('usage')}>
            {tr('seeDetails')}
            <ArrowRight />
          </button>
        }
      >
        <div className="monthCard" data-reading={all.state === 'loading' && !!total}>
          <div className="figures">
            <Figure
              label={tr(everyone ? 'costThisMonth' : 'orgCost')}
              value={money(org.spent ?? org.known)}
              note={org.spent === null && org.known > 0 ? tr('somePricesMissing') : undefined}
            />
            <Figure
              label={tr('callCount')}
              value={total ? count(total.calls) : unknown}
              note={total && <Change now={total.calls} prior={total.prior} />}
            />
            <Figure
              label={tr(everyone ? 'activePeople' : 'didWell')}
              value={
                !total ? unknown : everyone ? count(total.active) : percent(1 - total.failures / total.calls)
              }
              note={
                total && everyone && total.retained != null && tr('retained') + ' ' + count(total.retained)
              }
            />
            {everyone && (
              <Figure
                label={tr('didWell')}
                value={total ? percent(1 - total.failures / total.calls) : unknown}
                note={total && tr('retries') + ' ' + count(total.retries ?? null)}
              />
            )}
          </div>
          {budget > 0 && (
            <div className="limitLine">
              <Limit spent={org.known} budget={budget} warning={warning} label={tr('orgCost')} />
              <small>
                {tr('monthEstimate')} {money(monthEnd(org.known))}
              </small>
              <small>
                {tr('budgetOf')} {money(budget)}
              </small>
            </div>
          )}
          <DayBars
            state={all.state}
            days={days}
            label={tr('callCount')}
            format={count}
            open={() => open('usage')}
          />
          {!!org.skipped && (
            <small className="leftOut" role="status">
              <CircleAlert />
              {tr('leftOut').replace('{n}', count(org.skipped))}
            </small>
          )}
        </div>
      </Group>

      {org.funds.length > 0 && (
        <Group
          title={tr('unitLimits')}
          action={
            can('govern') && (
              <button className="quietButton" onClick={() => open('policy')}>
                {tr('edit')}
              </button>
            )
          }
        >
          {org.funds.map((x) => (
            <Fund key={x.unit} fund={x} />
          ))}
        </Group>
      )}
      <Rules {...{ org, run, annotate }} />
    </>
  )
}
export function Fund({
  fund: x,
  children
}: {
  fund: OrgProps['org']['funds'][number]
  children?: ReactNode
}) {
  return (
    <div className="fundRow">
      <b className="clip">{x.name}</b>
      <Limit spent={x.spent} budget={x.budget} warning={x.warning} label={x.name} />
      <span className="tabular">
        {money(x.spent)}
        <small> / {money(x.budget)}</small>
      </span>
      {children}
    </div>
  )
}
/** The rules as they apply to whoever reads this, in words instead of a form. */
export function Rules({ org, run, annotate }: Omit<OrgProps, 'open'> & { annotate: (text: string) => void }) {
  const { policy: p } = org
  const listed = (names: string[]) => (names.length ? names.join('、') : tr('noLimits'))
  const notes = (['instructions', 'skills', 'pluginsUrl', 'themeUrl'] as const).filter((k) => p[k])
  return (
    <Group title={tr('rulesForYou')} help={tr('rulesForYouHelp')}>
      <Row label={tr('allowedAI')}>
        <span className="rowValue">{listed(p.providers.map(providerName))}</span>
      </Row>
      <Row label={tr('models')}>
        <span className="rowValue">{listed(p.models)}</span>
      </Row>
      {!!p.accountKinds?.length && (
        <Row label={tr('aiAllowed')}>
          <span className="rowValue">{p.accountKinds.map(kindName).join('、')}</span>
        </Row>
      )}
      {(!p.schedule || !p.plugins) && (
        <Row label={tr('notAllowed')}>
          <span className="rowValue">
            {[!p.schedule && tr('schedule'), !p.plugins && tr('plugins')].filter(Boolean).join('、')}
          </span>
        </Row>
      )}
      {p.content && (
        <Switch
          id="shareContent"
          label={tr('content')}
          help={tr('contentHelp')}
          checked={org.consent}
          change={(enabled) => void run('consent', { enabled })}
        />
      )}
      {notes.map((k) => (
        <div key={k} className="sharedText">
          <header>
            <b>{tr(k)}</b>
            <button className="quietButton" data-note={k} onClick={() => annotate(p[k])}>
              <Quote />
              {tr('note')}
            </button>
          </header>
          <p>{p[k]}</p>
        </div>
      ))}
    </Group>
  )
}
