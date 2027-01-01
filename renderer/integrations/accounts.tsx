import { useState } from 'react'
import { CircleAlert, Inbox, MoreHorizontal, Plus, RotateCw, Unplug } from 'lucide-react'
import { sources, type Account, type Service } from '../../shared/integrations/catalog'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { Group, PageHead } from '../settings/parts'
import { verify } from '../shell/controls'
import { useInitialLoad } from '../shell/initialLoad'
import { openMenu } from '../shell/menu'
import { ProviderMark } from '../shell/providerMark'
import { toast } from '../shell/toast'
import { Connect, serviceName } from './connect'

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
export function Accounts({ run, org, rights }: { run: Run; org?: string; rights?: string[] }) {
  const { data, setData, placeholder } = useInitialLoad(
    () => run('connectors', { command: { action: 'list' } }),
    org || 'personal'
  )
  const [editing, edit] = useState<{ service: Service; entry?: Account }>()
  // Saving a sign-in proves nothing. The first read tells whether the service really answers.
  const [checks, setChecks] = useState<Record<string, 'checking' | 'failed'>>({})
  const check = async (entry: Account) => {
    const mark = (state?: 'checking' | 'failed') =>
      setChecks(({ [entry.id]: _, ...rest }) => (state ? { ...rest, [entry.id]: state } : rest))
    mark('checking')
    try {
      const box = await window.shikaki.call('inbox', { command: { action: 'refresh', account: entry.id } })
      const count = box.items.filter((x) => x.account === entry.id).length
      mark()
      toast(tr('linked') + ' · ' + tr('lettersRead').replace('{n}', String(count)), { kind: 'done' })
    } catch {
      mark('failed')
      toast(tr('linkFailed').replace('{name}', entry.config.name), { kind: 'error' })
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
  return (
    <div className="sheet connections">
      <PageHead title={tr('connectors')} help={tr('connectorsHelp')} />
      {data.length > 0 && (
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
            return (
              <article key={entry.id} className="setting" data-account={entry.id} onContextMenu={actions}>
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
                {checks[entry.id] === 'checking' ? (
                  <span className="stateTag" role="status">
                    <i className="spinner" />
                    {tr('trying')}
                  </span>
                ) : checks[entry.id] === 'failed' ? (
                  <button className="quietButton dangerText" onClick={() => edit({ service, entry })}>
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
            )
          })}
        </Group>
      )}
      <Group title={tr(data.length ? 'addService' : 'firstService')} plain>
        <div className="serviceGrid">
          {sources.map((id) => (
            <button key={id} data-service={id} onClick={() => edit({ service: id })}>
              <ProviderMark name={id} />
              <b className="clip">{serviceName(id)}</b>
              <small>{tr(about[id])}</small>
              <Plus />
            </button>
          ))}
        </div>
      </Group>
      {editing && (
        <Connect
          key={editing.service + (editing.entry?.id ?? '')}
          {...{ ...editing, run, org, rights }}
          saved={(list) => {
            const entry = list.find((x) => !data.some((y) => y.id === x.id && y.revision === x.revision))
            setData(list)
            edit(undefined)
            if (entry) void check(entry)
          }}
          close={() => edit(undefined)}
        />
      )}
    </div>
  )
}
