import { useEffect, useState } from 'react'
import {
  ArrowLeftRight,
  Building2,
  ChevronsUpDown,
  Copy,
  LogOut,
  Plus,
  RotateCw,
  UserRound,
  WifiOff
} from 'lucide-react'
import type { Run, Snapshot } from '../../shared/model'
import type { Report } from '../../shared/organization/report'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { toast } from '../shell/toast'
import { abilities, Reachable } from './data'
import { Join } from './join'
import { LoginPage } from './login'
import { Overview } from './overview'
import { People } from './people'
import { Records } from './records'
import { RulesPage } from './rules'
import { Shared } from './shared'
import { Usage } from './usage'

export function Organization({
  catalog,
  guided,
  section,
  open,
  show,
  run,
  annotate
}: {
  catalog: Snapshot
  guided?: 'join' | 'admin'
  section?: string
  /** Moves to another part of the organization. */
  open: (section: string) => void
  /** Moves to another page. */
  show: (page: string) => void
  run: Run
  annotate: (text: string) => void
}) {
  const { org, memberships } = catalog
  const [another, addAnother] = useState(section === 'join')
  useEffect(() => {
    addAnother(section === 'join')
  }, [section])
  const [trying, setTrying] = useState(false)
  const [report, setReport] = useState<Report>()
  const direct = !!org && !org.schema
  const load = async () => {
    const next = await run('report')
    if (next) setReport(next)
  }
  useEffect(() => {
    if (direct) void load()
  }, [direct, org?.org, section])
  if (!org || another)
    return (
      <div className={guided ? 'guidedJoin' : 'sheet'}>
        {org && (
          <button
            className="quietButton backLine"
            onClick={() => {
              addAnother(false)
              if (section === 'join') open('overview')
            }}
          >
            <ArrowLeftRight />
            {org.name}
          </button>
        )}
        <Join
          {...{ run, guided }}
          memberships={memberships.filter((x) => x.id !== org?.org)}
          done={() => section === 'join' && open('overview')}
        />
      </div>
    )
  const { can, gateway } = abilities(org)
  const tabs = {
    overview: 'overview',
    ...((gateway || can('manage')) && { team: 'people' }),
    ...(gateway && { shared: 'sharedWork' }),
    usage: 'usageTitle',
    policy: 'policy',
    ...(can('audit') && { audit: 'audit' }),
    ...(gateway && { login: 'signInTab' })
  }
  const tab = section && Object.hasOwn(tabs, section) ? section : 'overview'
  const props = { org, run, open }
  return (
    <div className="sheet orgSheet">
      <header className="orgHead">
        <span className="orgMark">{org.name.slice(0, 1).toUpperCase()}</span>
        <button
          className="orgSwitch"
          data-id="orgMenu"
          aria-haspopup="menu"
          onClick={(e) =>
            openMenu(e, [
              ...memberships
                .filter((x) => x.id !== org.org)
                .map((x) => ({
                  label: x.name,
                  icon: <Building2 />,
                  run: () => void run('membership', { id: x.id })
                })),
              {
                label: tr('personal'),
                hint: tr('onlyHere'),
                icon: <UserRound />,
                run: () => void run('membership', { id: null })
              },
              { label: tr('anotherOrg'), icon: <Plus />, run: () => addAnother(true) },
              '-',
              {
                label: tr('copyOrg'),
                icon: <Copy />,
                run: () =>
                  void run('copy', { code: org.org }).then(() => toast(tr('copied'), { kind: 'done' }))
              },
              '-',
              {
                label: tr('leaveOrg'),
                id: 'disconnect',
                icon: <LogOut />,
                danger: true,
                run: async () => {
                  const text =
                    org.name +
                    '\n' +
                    tr('lostData') +
                    (org.pending ? ' · ' + tr('queue') + ' ' + org.pending : '')
                  if (await verify(text, true, tr('leaveOrg'), tr('keep'), true)) await run('disconnect')
                }
              }
            ])
          }
        >
          <b className="clip">{org.name}</b>
          <ChevronsUpDown />
        </button>
        {org.offline && (
          <button
            className="stateTag"
            data-state="offline"
            data-id="reconnectOrg"
            data-busy={trying}
            disabled={trying}
            title={tr('tryAgain')}
            onClick={async () => {
              setTrying(true)
              try {
                if (gateway) await run('exchange', { command: { action: 'exchange' } })
                else await load()
              } finally {
                setTrying(false)
              }
            }}
          >
            {trying ? <RotateCw /> : <WifiOff />}
            {tr('offline')}
            {org.pending > 0 && ' · ' + tr('queue') + ' ' + org.pending}
          </button>
        )}
        <small className="clip grow">
          {[org.person, tr(org.access), org.team].filter(Boolean).join(' · ')}
        </small>
      </header>
      <nav className="tabRow" aria-label={tr('org')}>
        {Object.entries(tabs).map(([key, label]) => (
          <button
            key={key}
            data-org={key}
            aria-current={tab === key ? 'page' : undefined}
            onClick={() => open(key)}
          >
            {tr(label)}
            {key === 'shared' && !!org.turn && <b className="countBadge">{org.turn}</b>}
          </button>
        ))}
      </nav>
      <Reachable value={!org.offline}>
        <div className="orgBody" key={tab}>
          {tab === 'overview' && <Overview {...{ ...props, show, report, annotate }} />}
          {tab === 'team' && <People {...{ ...props, report }} reload={load} />}
          {tab === 'shared' && (
            <Shared {...{ ...props, annotate }} sid={catalog.t?.id} leave={() => show('')} />
          )}
          {tab === 'usage' && <Usage {...{ ...props, report }} />}
          {tab === 'policy' && <RulesPage {...{ ...props, catalog, annotate }} />}
          {tab === 'audit' && <Records {...{ ...props, report }} />}
          {tab === 'login' && <LoginPage {...props} />}
        </div>
      </Reachable>
    </div>
  )
}
