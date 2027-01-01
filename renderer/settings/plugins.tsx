import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  Hash,
  ListChecks,
  CalendarClock,
  Plus,
  Puzzle,
  RefreshCw,
  Trash2,
  X
} from 'lucide-react'
import type { Extension, Permission } from '../../shared/extension'
import type { Run, Snapshot } from '../../shared/model'
import { settings, type Preferences } from '../../shared/theme'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import { Group, Row, useMatch } from './parts'

const samples = {
  Review: { icon: ListChecks, text: 'sampleReview' },
  Count: { icon: Hash, text: 'sampleCount' },
  Daily: { icon: CalendarClock, text: 'sampleDaily' }
} as const
export function Plugins({
  data,
  run,
  opt,
  save,
  body,
  write,
  returnToChat
}: {
  data: Snapshot
  run: Run
  opt: Preferences
  save: (value: Preferences) => void
  body: string
  write: (text: string) => void
  returnToChat: () => void
}) {
  const match = useMatch()
  const [pending, review] = useState<Extension>()
  const [tool, setTool] = useState<{ name: string; source: string; result: string; applied: boolean }>()
  const preview = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    preview.current?.scrollIntoView({ block: 'nearest' })
  }, [tool])
  const locked = data.safe || data.blocked
  const names = Object.keys(samples) as (keyof typeof samples)[]
  const offered = names.filter(
    (name) => !data.installed.includes(name) && match(name, tr(samples[name].text))
  )
  async function load(sample?: keyof typeof samples) {
    const result = await run('importJson', sample ? { kind: 'plugin', sample } : { kind: 'plugin' })
    if (result && 'permissions' in result) review(result)
  }
  return (
    <>
      {locked && (
        <p className="notice" role="alert">
          {tr('policyError')}
        </p>
      )}
      <Group
        title={`${tr('installedPlugins')} ${data.installed.length || ''}`}
        action={
          !locked && (
            <button data-id="importPlugin" onClick={() => load()}>
              <Plus />
              {tr('import')}
            </button>
          )
        }
      >
        {!data.installed.length && <p className="groupEmpty">{tr('noPlugins')}</p>}
        {data.installed.map((name) => {
          const plugin = data.plugins.find((p) => p.name === name)
          const grant = data.grants?.find((g) => g.name === name)
          const on = !data.disabled.includes(name) && !locked
          return (
            <div key={name} className="pluginItem">
              <Row
                label={name}
                help={plugin?.panel}
                icon={<Puzzle />}
                words={tr('plugins') + ' ' + tr('permission')}
              >
                {plugin?.command && (
                  <button
                    onClick={() => {
                      write(plugin.command + body)
                      returnToChat()
                    }}
                  >
                    {tr('useNow')}
                  </button>
                )}
                {plugin?.theme && (
                  <button
                    onClick={() => {
                      const next = settings.safeParse({ theme: plugin.theme })
                      if (next.success && next.data.theme)
                        save({ ...opt, system: false, theme: next.data.theme })
                    }}
                  >
                    {tr('useTheme')}
                  </button>
                )}
                {plugin?.tool && (
                  <button
                    data-id="tryTool"
                    onClick={async () => {
                      const result = await run('transform', { input: body, name })
                      if (result !== undefined) setTool({ name, source: body, result, applied: false })
                    }}
                  >
                    {tr('tryTool')}
                  </button>
                )}
                {grant?.reload && !locked && (
                  <button
                    className="iconButton"
                    data-id="reread"
                    title={tr('refresh')}
                    onClick={async () => review(await run('reread', { name }))}
                  >
                    <RefreshCw />
                  </button>
                )}
                <button
                  className="iconButton"
                  data-id="deletePlugin"
                  title={tr('deletePlugin')}
                  onClick={async () => {
                    const sure = tr('deletePlugin') + ' · ' + name
                    if (!(await verify(sure, true, tr('deletePlugin'), tr('keep'), true))) return
                    await run('remove', { name })
                  }}
                >
                  <Trash2 />
                </button>
                <input
                  type="checkbox"
                  role="switch"
                  data-id="enablePlugin"
                  aria-label={tr('enabled') + ' · ' + name}
                  checked={on}
                  disabled={locked}
                  onChange={(e) => run('enable', { name, enabled: e.target.checked })}
                />
              </Row>
              {!!grant?.permissions.length && (
                <div className="grantList">
                  <small>{tr('permission')}</small>
                  {grant.permissions.map((key) => (
                    <button
                      key={key}
                      data-id="withdraw"
                      title={tr('revoke') + ' · ' + tr(key)}
                      onClick={() => run('withdraw', { name, permission: key })}
                    >
                      {tr(key)}
                      <X />
                    </button>
                  ))}
                </div>
              )}
              {tool?.name === name && (
                <div ref={preview} className="toolPreview">
                  <small>{tr('preview')}</small>
                  <pre role="status" data-id="toolResult">
                    {tool.result}
                  </pre>
                  <button
                    data-id="replaceTool"
                    disabled={body !== (tool.applied ? tool.result : tool.source)}
                    onClick={() => {
                      write(tool.applied ? tool.source : tool.result)
                      setTool({ ...tool, applied: !tool.applied })
                    }}
                  >
                    {tr(tool.applied ? 'undoReplace' : 'replace')}
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </Group>
      {!locked && offered.length > 0 && (
        <Group title={tr('samples')} help={tr('samplesHelp')} plain>
          <div className="samples">
            {offered.map((name) => {
              const { icon: Icon, text } = samples[name]
              return (
                <button key={name} data-sample={name} onClick={() => load(name)}>
                  <Icon />
                  <b>{name}</b>
                  <span>{tr(text)}</span>
                  <small>
                    {tr('seePermissions')}
                    <ArrowRight />
                  </small>
                </button>
              )
            })}
          </div>
        </Group>
      )}
      {pending && (
        <Approval
          plugin={pending}
          close={(approved) => {
            review(undefined)
            void (approved ? run('approve', { name: pending.name }) : run('reject'))
          }}
        />
      )}
    </>
  )
}
/** Nothing is installed before the person has seen everything the plugin may do. */
function Approval({ plugin, close }: { plugin: Extension; close: (approved: boolean) => void }) {
  const { command, schedule: plan, tool, provider } = plugin
  const details: Partial<Record<Permission, string>> = {
    command,
    schedule: plan && [plan.expr, plan.zone, plan.body].join(' · '),
    tool,
    provider: typeof provider === 'object' ? provider.connection + ' · ' + provider.model : provider
  }
  return (
    <dialog
      ref={(d) => {
        if (d && !d.open) d.showModal()
      }}
      className="approval"
      aria-label={tr('permission')}
      onCancel={(e) => {
        e.preventDefault()
        close(false)
      }}
    >
      <header>
        <span className="settingIcon">
          <Puzzle />
        </span>
        <div>
          <h2>{plugin.name}</h2>
          <small>{tr('approvalHelp')}</small>
        </div>
      </header>
      {plugin.panel && <p>{plugin.panel}</p>}
      <ul className="approvalList">
        {plugin.permissions.map((key) => (
          <li key={key}>
            {tr(key)}
            {details[key] && <pre>{details[key]}</pre>}
          </li>
        ))}
      </ul>
      <details>
        <summary>
          <ChevronRight className="chevron" />
          JSON
        </summary>
        <pre>{JSON.stringify(plugin, null, 2)}</pre>
      </details>
      <footer>
        <button onClick={() => close(false)}>{tr('deny')}</button>
        <button className="primary" autoFocus onClick={() => close(true)}>
          {tr('installApproved')}
        </button>
      </footer>
    </dialog>
  )
}
