import { Fragment, useEffect, useRef, useState } from 'react'
import { CircleAlert, Inbox, MoreHorizontal, Plus, RotateCw, Sparkles, Unplug } from 'lucide-react'
import { sources, type Account, type Service } from '../../shared/integrations/catalog'
import { isGoogle, type GoogleService } from '../../shared/integrations/google'
import { problemOf } from '../../shared/integrations/problems'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { Group, PageHead } from '../settings/parts'
import { verify } from '../shell/controls'
import { useInitialLoad } from '../shell/initialLoad'
import { openMenu } from '../shell/menu'
import { ProviderMark } from '../shell/providerMark'
import { toast } from '../shell/toast'
import { Connect } from './connect'
import { explained, rereads, Trouble, type Reading } from './google'
import { serviceName } from './names'
import { TalkDialog } from './talk/window'
import { announceLinked, ToolDialog } from './tools/form'
import { FeedRows, useFeeds } from './tools/rows'

export const about: Record<Service, string> = {
  slack: 'aboutChannel',
  issues: 'aboutIssues',
  gmail: 'aboutMail',
  calendar: 'aboutCalendar',
  drive: 'aboutDrive',
  github: 'aboutPulls',
  office: 'aboutMail',
  notion: 'aboutPage',
  chatwork: 'aboutRoom',
  mail: 'aboutMail',
  webhook: 'aboutWebhook',
  custom: 'aboutCustom'
}
/** Where messages come from. What arrives is read and answered in the inbox. */
export function Accounts({
  run,
  snapshot,
  providers,
  openInbox,
  org,
  rights
}: {
  run: Run
  snapshot: Snapshot
  providers: () => void
  openInbox: () => void
  org?: string
  rights?: string[]
}) {
  const { data, setData, placeholder } = useInitialLoad(
    () => run('connectors', { command: { action: 'list' } }),
    org || 'personal'
  )
  type Editing = { service: Service; entry?: Account; problem?: Reading['problem']; begin?: boolean }
  const [editing, setEditing] = useState<Editing & { turn: number }>()
  // Every opening starts afresh, also when it follows another one for the same connection.
  const turn = useRef(0)
  const edit = (next?: Editing) => setEditing(next && { ...next, turn: ++turn.current })
  const { feeds = [], load } = useFeeds(run)
  const [picking, pick] = useState(false)
  const [asking, ask] = useState(false)
  useEffect(() => {
    // Somebody was sent here for one of them.
    const wanted = sources.find((x) => x === sessionStorage.getItem('openService'))
    sessionStorage.removeItem('openService')
    if (wanted && data) edit({ service: wanted })
  }, [!data])
  // Saving a sign-in proves nothing. The first read tells whether the service really answers.
  const [readings, setReadings] = useState<Record<string, Reading>>({})
  const rounds = useRef<Record<string, number>>({})
  /** An open window shows the outcome itself, so nothing else announces it. */
  const check = async (entry: Account, quiet = false) => {
    const round = (rounds.current[entry.id] = (rounds.current[entry.id] ?? 0) + 1)
    // What began before signing in again says nothing about the connection as it is now.
    const late = () => rounds.current[entry.id] !== round
    const mark = (reading: Reading) => setReadings((old) => ({ ...old, [entry.id]: reading }))
    mark({ busy: true })
    try {
      const box = await window.shikaki.call('inbox', { command: { action: 'refresh', account: entry.id } })
      const count = box.items.filter((x) => x.account === entry.id).length
      const list = entry.naming === 'wanted' && (await run('connectors', { command: { action: 'list' } }))
      if (list) setData(list)
      if (late()) return
      mark({ count })
      if (quiet) return
      toast(tr('linked') + ' · ' + tr('lettersRead').replace('{n}', String(count)), { kind: 'done' })
    } catch (error) {
      if (late()) return
      const problem = problemOf(error) ?? 'unknown'
      mark({ problem })
      if (!quiet) toast(explained(entry.config, problem), { kind: 'error' })
    }
  }
  if (!data) return placeholder
  const remove = async (entry: Account) => {
    const text = tr('unlinkHelp').replace('{name}', entry.config.name)
    if (!(await verify(text, true, tr('unlink'), tr('cancelChoice'), true))) return
    const next = await run('connectors', { command: { action: 'remove', id: entry.id } })
    if (!next) return
    setData(next)
    toast(tr('unlinked'), { kind: 'done' })
  }
  const unlinked = (['gmail', 'calendar'] satisfies GoogleService[]).find(
    (x) => !data.some((a) => a.config.service === x && !a.organization)
  )
  const place = {
    run,
    snapshot,
    providers,
    official: (service: Service) => {
      pick(false)
      ask(false)
      edit({ service })
    }
  }
  return (
    <div className="sheet connections">
      <PageHead title={tr('connectors')} help={tr('connectorsHelp')}>
        <button className="primary" data-id="askToLink" onClick={() => ask(true)}>
          <Sparkles />
          {tr('askToLink')}
        </button>
      </PageHead>
      {data.length + feeds.length > 0 && (
        <Group title={tr('linkedServices')}>
          {data.map((entry) => {
            const { service, name, target, allowWrite } = entry.config
            const actions = (e: React.MouseEvent) =>
              openMenu(e, [
                { label: tr('readNow'), id: 'readNow', icon: <Inbox />, run: () => void check(entry) },
                {
                  label: tr('relink'),
                  id: 'relink',
                  icon: <RotateCw />,
                  run: () => edit({ service, entry })
                },
                '-',
                {
                  label: tr('unlink'),
                  id: 'unlink',
                  icon: <Unplug />,
                  danger: true,
                  run: () => void remove(entry)
                }
              ])
            const { busy, problem } = readings[entry.id] ?? {}
            return (
              <Fragment key={entry.id}>
                <article className="setting" data-account={entry.id} onContextMenu={actions}>
                  <span className="settingIcon">
                    <ProviderMark name={service} />
                  </span>
                  <span className="settingText">
                    <b className="clip">{name}</b>
                    <small className="clip">
                      {[
                        name === serviceName(service) ? '' : serviceName(service),
                        target,
                        entry.organization && org
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  {busy ? (
                    <span className="stateTag" role="status">
                      <i className="spinner" />
                      {tr('trying')}
                    </span>
                  ) : problem ? (
                    <button
                      className="quietButton dangerText"
                      onClick={() => edit({ service, entry, problem })}
                    >
                      <CircleAlert />
                      {tr('cannotRead')}
                    </button>
                  ) : (
                    <span className="stateTag" data-state={allowWrite ? 'open' : undefined}>
                      {tr(allowWrite ? 'readAndReply' : 'readonly')}
                    </span>
                  )}
                  <button className="iconButton" title={tr('more')} aria-haspopup="menu" onClick={actions}>
                    <MoreHorizontal />
                  </button>
                </article>
                {problem && problem !== 'unknown' && isGoogle(service) && (
                  <Trouble config={entry.config} problem={problem} run={run}>
                    {rereads(problem) ? (
                      <button onClick={() => void check(entry)}>{tr('tryAgain')}</button>
                    ) : (
                      <button onClick={() => edit({ service, entry, problem })}>{tr('googleLogin')}</button>
                    )}
                  </Trouble>
                )}
              </Fragment>
            )
          })}
          <FeedRows {...{ ...place, feeds, load }} />
        </Group>
      )}
      <Group title={tr(data.length + feeds.length ? 'addService' : 'firstService')} plain>
        <div className="serviceGrid">
          {sources.map((id) => (
            <button key={id} data-service={id} onClick={() => edit({ service: id })}>
              <ProviderMark name={id} />
              <b className="clip">{serviceName(id)}</b>
              <small>{tr(about[id])}</small>
              <Plus />
            </button>
          ))}
          <button data-service="mcp" onClick={() => pick(true)}>
            <ProviderMark name="mcp" />
            <b className="clip">{tr('feedFromTools')}</b>
            <small>{tr('feedFromToolsHelp')}</small>
            <Plus />
          </button>
        </div>
      </Group>
      {asking && <TalkDialog {...{ ...place, openInbox }} close={() => ask(false)} />}
      {picking && (
        <ToolDialog
          {...place}
          close={() => pick(false)}
          done={(_, count = 0) => {
            pick(false)
            announceLinked(count)
            void load()
          }}
        />
      )}
      {editing && (
        <Connect
          key={editing.turn}
          {...{ ...editing, run, org, rights, readings, list: data }}
          next={unlinked}
          read={(entry) => void check(entry, true)}
          again={(entry, problem) => edit({ service: entry.config.service, entry, problem })}
          proceed={(service) => edit({ service, begin: true })}
          saved={(list, stay) => {
            const entry = list.find((x) => !data.some((y) => y.id === x.id && y.revision === x.revision))
            setData(list)
            if (!stay) edit()
            if (entry) void check(entry, stay)
            return entry
          }}
          renamed={setData}
          close={() => edit()}
        />
      )}
    </div>
  )
}
