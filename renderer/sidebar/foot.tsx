import { ArrowRight, Building2, CalendarClock, Settings, UserRound } from 'lucide-react'
import type { Snapshot } from '../../shared/model'
import { fmt, tr, providerName } from '../i18n'
import { openMenu } from '../shell/menu'
import { ProviderMark } from '../shell/providerMark'
import { keyLabel } from '../shell/tooltip'
import { everyTalk } from './rows'

/** Everything that waits for this person, whichever conversation or service it came from. */
export function turns(snapshot: Snapshot) {
  return {
    questions: snapshot.waiting.filter((id) => id !== snapshot.t?.id || !snapshot.question).length,
    review: Number(snapshot.focus?.state === 'review'),
    handoffs: snapshot.org?.turn || 0,
    inbox: snapshot.unread
  }
}
export function Foot({
  snapshot,
  keys,
  execute,
  showInbox
}: {
  snapshot: Snapshot
  keys: Record<string, string>
  execute: (key: string) => void
  showInbox: () => void
}) {
  const { org, t, ai } = snapshot
  const mine = turns(snapshot)
  const total = Object.values(mine).reduce((sum, n) => sum + n, 0)
  const account =
    t && ai?.list.find((a) => a.provider === t.provider && a.id === ai.scoped[t.provider]?.current)
  const budget = account?.limits
    .filter((x) => x.remaining != null && ['claude', 'primary', 'secondary'].includes(x.unit))
    .sort((a, b) => a.remaining! - b.remaining!)[0]
  const ready = !!t && !!snapshot.folderTrust?.accepted
  const jobs = snapshot.jobs.filter((x) => !x.paused && x.due).length
  function next(e: React.MouseEvent) {
    const waiting = snapshot.waiting.filter((id) => id !== t?.id)
    const items = [
      ...waiting.map((id) => ({
        label: everyTalk(snapshot).find((x) => x.id === id)?.title || tr('new'),
        hint: tr('waiting'),
        run: () => execute('session:' + id)
      })),
      mine.review > 0 && { label: tr('reviewing'), id: 'turnReview', run: () => execute('work') },
      mine.handoffs > 0 && {
        label: tr('handoff'),
        id: 'turnHandoff',
        hint: String(mine.handoffs),
        run: () => execute('work')
      },
      mine.inbox > 0 && {
        label: tr('inbox'),
        id: 'turnInbox',
        hint: String(mine.inbox),
        run: showInbox
      }
    ].filter((x) => !!x)
    if (items.length === 1) items[0].run()
    else openMenu(e, items)
  }
  // What goes to the organization is said where its name stands, for as long as it goes there.
  const talks = !!org?.consent && org.policy.content
  return (
    <footer className="sideFoot">
      {total > 0 && (
        <button className="yourTurn" data-id="yourTurn" key={total} onClick={next}>
          <b className="countBadge">{total}</b>
          <span className="clip grow">{tr('yourTurn')}</span>
          <ArrowRight />
        </button>
      )}
      <div className="footRow">
        <button
          className="orgButton"
          data-id="org"
          title={
            org
              ? [org.name, org.person, org.team, tr('metadata'), talks && tr('content')]
                  .filter(Boolean)
                  .join(' · ')
              : tr('orgIntro')
          }
          onClick={() => execute('org')}
        >
          <span
            className="avatar"
            // Reading only is a role, not a fault.
            data-state={
              org?.blocked && (!org.schema || org.rights.includes('use'))
                ? 'blocked'
                : org?.offline
                  ? 'offline'
                  : ''
            }
          >
            {org ? org.name.slice(0, 1).toUpperCase() : <UserRound />}
          </span>
          <span className="clip">
            <b className="clip">{org?.name || tr('personal')}</b>
            <small className="clip">
              {org
                ? org.offline
                  ? tr('offline')
                  : org.pending
                    ? tr('queue') + ' ' + org.pending
                    : talks
                      ? tr('content')
                      : org.person
                : tr('onlyHere')}
            </small>
          </span>
          {!org && <Building2 className="onHover" />}
        </button>
        {ready && (
          <button
            className="iconButton"
            data-id="schedule"
            data-keys={keyLabel(keys.schedule)}
            title={tr('schedule')}
            onClick={() => execute('schedule')}
          >
            <CalendarClock />
            {jobs > 0 && <b className="dotCount">{jobs}</b>}
          </button>
        )}
        {account && budget ? (
          <button
            className="iconButton budget"
            data-id="aiAccounts"
            data-low={budget.low || budget.blocked}
            title={`${tr('aiAccounts')} · ${providerName(account.provider)} · ${tr('aiLeft')} ${Math.round(budget.remaining!)}%${budget.reset ? ` · ${tr('aiReset')} ${fmt(budget.reset)}` : ''}`}
            onClick={() => execute('aiAccounts')}
          >
            <svg viewBox="0 0 36 36" className="ring" aria-hidden="true">
              <circle cx="18" cy="18" r="15.5" />
              <circle cx="18" cy="18" r="15.5" pathLength="100" strokeDasharray={`${budget.remaining} 100`} />
            </svg>
            <ProviderMark name={account.provider} />
          </button>
        ) : (
          <button
            className="iconButton"
            data-id="aiAccounts"
            title={tr('aiAccounts')}
            onClick={() => execute('aiAccounts')}
          >
            <ProviderMark name={t?.provider || 'claude'} />
          </button>
        )}
        <button
          className="iconButton"
          data-id="settings"
          data-keys={keyLabel(keys.settings)}
          title={tr('settings')}
          onClick={() => execute('settings')}
        >
          <Settings />
        </button>
      </div>
    </footer>
  )
}
