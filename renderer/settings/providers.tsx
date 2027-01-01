import { useState, type FormEvent } from 'react'
import {
  ArrowUpCircle,
  Check,
  ChevronDown,
  Copy,
  FolderOpen,
  Plus,
  RefreshCw,
  SquareTerminal,
  UsersRound
} from 'lucide-react'
import { installCommands, isolated } from '../../shared/aiAccounts'
import type { Reply } from '../../shared/ipc'
import type { Run, Snapshot } from '../../shared/model'
import type { ProgramVersion } from '../../shared/servers'
import { providerName, tr } from '../i18n'
import { acknowledgeForm, verify } from '../shell/controls'
import { toast } from '../shell/toast'
import { ProviderMark } from '../shell/providerMark'
import { ModelChoices } from './modelChoices'
import { OptionalModel } from './optionalModel'
import { ToolServers } from './servers'
import { Fold, Group, PageHead, Row } from './parts'

type Props = {
  manageAccounts: (provider: string) => void
  data: Snapshot
  run: Run
  launch: (id: string) => void
}
type Updatable = 'claude' | 'codex'
const updatable = (name: string): name is Updatable => name === 'claude' || name === 'codex'
export function Providers(props: Props) {
  const { data, run } = props
  const [versions, setVersions] = useState<Partial<Record<Updatable, ProgramVersion | null>>>({})
  const [checking, check] = useState(false)
  const names = data.detected.filter(updatable)
  return (
    <div className="sheet">
      <PageHead title={tr('providers')} help={tr('providersHelp')} />
      <Group
        title={tr('found')}
        help={tr('cliHelp')}
        action={
          names.length > 0 && (
            <button
              data-id="checkVersions"
              disabled={checking}
              title={tr('versionHelp')}
              onClick={async () => {
                check(true)
                const found = await Promise.all(
                  names.map(async (name) => [name, await run('programVersion', { provider: name })])
                )
                setVersions(Object.fromEntries(found))
                check(false)
              }}
            >
              <RefreshCw className={checking ? 'spin' : undefined} />
              {tr('versionCheck')}
            </button>
          )
        }
      >
        {data.detected.map((k) => (
          <Cli
            key={k}
            {...props}
            name={k}
            version={updatable(k) ? versions[k] : undefined}
            updated={(version) => setVersions((old) => ({ ...old, [k]: { version, behind: false } }))}
          />
        ))}
        {!data.detected.length &&
          isolated.map((k) => (
            <Row
              key={k}
              label={providerName(k)}
              help={<code>{installCommands[k]}</code>}
              icon={<ProviderMark name={k} />}
            >
              <button onClick={() => run('copy', { code: installCommands[k] })}>
                <Copy />
                {tr('guideInstall')}
              </button>
            </Row>
          ))}
      </Group>
      <ToolServers run={run} sid={data.folderTrust?.accepted ? data.t?.id : undefined} />
      <Apis {...{ data, run }} />
      <Group title="ACP / MCP" help={tr('rpcHelp')}>
        {['ACP', 'MCP'].map((k, i) => (
          <Custom key={k} name={k} program={data.rpc[i]} run={run} />
        ))}
      </Group>
      <OptionalModel data={data} run={run} />
    </div>
  )
}
function Cli({
  data,
  run,
  launch,
  manageAccounts,
  name,
  version,
  updated
}: Props & {
  name: string
  version?: ProgramVersion | null
  updated: (version: string) => void
}) {
  const [replacing, replace] = useState(false)
  const [open, toggle] = useState(false)
  const [pending, wait] = useState(false)
  const [result, setResult] = useState<Reply<'probe'>>()
  const trusted = !!data.folderTrust?.accepted
  const chat = data.providers.includes(name)
  const picked = data.modelPicks?.[name]?.length
  return (
    <div className="provider" data-provider={name}>
      <Row
        label={providerName(name)}
        icon={<ProviderMark name={name} />}
        help={
          <span role="status">
            {pending ? (
              tr('loading')
            ) : result ? (
              <span className="readiness" data-state={result.status === false ? 'loginAI' : 'readyAI'}>
                {[
                  result.version,
                  tr(result.status === null ? 'unknown' : result.status ? 'signed' : 'unsigned')
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            ) : (
              tr(chat ? 'cliChat' : 'cliTerminal')
            )}
            {version && (
              <span className="programVersion" data-id="version">
                {version.version}
                {version.behind ? (
                  <>
                    {' → '}
                    <b>{version.latest}</b>
                    {!version.words && tr('versionOwn')}
                  </>
                ) : (
                  ' · ' + tr(version.latest ? 'versionNewest' : 'versionUnknown')
                )}
              </span>
            )}
          </span>
        }
      >
        {version?.behind && version.words && updatable(name) && (
          <button
            className="primary"
            data-id="updateProgram"
            disabled={replacing}
            onClick={async () => {
              const words = tr('versionAsk').replace('{command}', version.words!)
              if (!(await verify(words, true, tr('versionGet')))) return
              replace(true)
              const next = await run('updateProgram', { provider: name })
              replace(false)
              if (!next) return
              updated(next)
              toast(tr('versionDone').replace('{name}', providerName(name)).replace('{version}', next), {
                kind: 'done'
              })
            }}
          >
            {replacing ? <i className="spinner" /> : <ArrowUpCircle />}
            {tr('versionGet')}
          </button>
        )}
        {trusted && (
          <button
            className="iconButton"
            data-id="probe"
            title={tr('check')}
            disabled={pending}
            onClick={async () => {
              wait(true)
              setResult(await run('probe', { provider: name }))
              wait(false)
            }}
          >
            <RefreshCw className={pending ? 'spin' : undefined} />
          </button>
        )}
        {trusted && data.terminal.includes(name) && (
          <button className="iconButton" title={tr('openInTerminal')} onClick={() => launch(name)}>
            <SquareTerminal />
          </button>
        )}
        {isolated.includes(name) && (
          <button className="iconButton" title={tr('aiAccounts')} onClick={() => manageAccounts(name)}>
            <UsersRound />
          </button>
        )}
        {chat && (
          <button className="unfold" aria-expanded={open} onClick={() => toggle(!open)}>
            {tr('pickerModels')}
            {!!picked && <em className="tabular">{picked}</em>}
            <ChevronDown />
          </button>
        )}
      </Row>
      <Fold open={open}>
        <form
          className="providerForm"
          onSubmit={async (e) => {
            e.preventDefault()
            const saved = acknowledgeForm(e.currentTarget)
            const models = new FormData(e.currentTarget).getAll('models').map(String)
            if (await run('cliModels', { provider: name, models })) {
              saved()
              toggle(false)
            }
          }}
        >
          <ModelChoices provider={name} data={data} />
          <footer>
            <button className="primary">{tr('save')}</button>
          </footer>
        </form>
      </Fold>
    </div>
  )
}
function Apis({ data, run }: Pick<Props, 'data' | 'run'>) {
  const names = Object.keys(data.apis)
  const [adding, add] = useState<string>()
  const ready = names.filter((k) => data.configured.includes(k) || data.modelPicks?.[k] || k === adding)
  const rest = names.filter((k) => !ready.includes(k))
  return (
    <Group title="API" help={tr('apiHelp')}>
      {ready.map((k) => (
        <Api key={k} name={k} {...{ data, run }} start={k === adding} />
      ))}
      {rest.length > 0 && (
        <div className="providerPicks">
          <small>{tr('addApi')}</small>
          <div className="chips">
            {rest.map((k) => (
              <button key={k} data-provider={k} onClick={() => add(k)}>
                <ProviderMark name={k} />
                {k}
                <Plus />
              </button>
            ))}
          </div>
        </div>
      )}
    </Group>
  )
}
function Api({ name, data, run, start }: Pick<Props, 'data' | 'run'> & { name: string; start: boolean }) {
  const [open, toggle] = useState(start)
  const [saving, setSaving] = useState(false)
  const configured = data.configured.includes(name)
  const picked = data.modelPicks?.[name]?.length
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const saved = acknowledgeForm(form)
    const fields = new FormData(form)
    const key = String(fields.get('key') || '')
    const models = fields.getAll('models').map(String)
    setSaving(true)
    const done = await run('configure', { provider: name, key, url: String(fields.get('url')), models })
    setSaving(false)
    if (!done) return
    const input = form.elements.namedItem('key')
    if (input instanceof HTMLInputElement && input.value === key) input.value = ''
    saved()
    toggle(false)
  }
  return (
    <div className="provider" data-provider={name}>
      <Row
        label={name}
        icon={<ProviderMark name={name} />}
        help={
          <span className="readiness" data-state={configured ? 'readyAI' : undefined}>
            {tr(configured ? 'keySaved' : 'keyMissing')}
            {!!picked && ` · ${tr('model')} ${picked}`}
          </span>
        }
      >
        <button className="unfold" aria-expanded={open} onClick={() => toggle(!open)}>
          {tr('edit')}
          <ChevronDown />
        </button>
      </Row>
      <Fold open={open}>
        <form className="providerForm" onSubmit={submit}>
          <label>
            {tr('apiKey')}
            <input
              name="key"
              type="password"
              autoComplete="off"
              placeholder={configured ? '••••••••' : undefined}
              autoFocus={start}
            />
            {configured && <small>{tr('keyKept')}</small>}
          </label>
          <label>
            URL
            <input name="url" required defaultValue={data.apis[name]} className="mono" />
          </label>
          <ModelChoices provider={name} data={data} />
          <footer>
            {configured && (
              <button
                type="button"
                className="dangerText"
                onClick={() => run('clearKey', { provider: name })}
              >
                {tr('clearKey')}
              </button>
            )}
            <button className="primary" disabled={saving}>
              {!saving && <Check />}
              {tr(saving ? 'loading' : 'save')}
            </button>
          </footer>
        </form>
      </Fold>
    </div>
  )
}
/** Any program that speaks ACP or MCP over its standard streams. */
function Custom({ name, program, run }: { name: string; program: string; run: Run }) {
  const [open, toggle] = useState(false)
  return (
    <div className="provider" data-provider={name}>
      <Row
        label={name}
        icon={<ProviderMark name={name} />}
        help={program ? <code>{program}</code> : tr(name === 'ACP' ? 'acpHelp' : 'mcpHelp')}
      >
        <button className="unfold" aria-expanded={open} onClick={() => toggle(!open)}>
          {tr(program ? 'edit' : 'connect')}
          <ChevronDown />
        </button>
      </Row>
      <Fold open={open}>
        <form
          className="providerForm"
          onSubmit={(e) => {
            e.preventDefault()
            const value = String(new FormData(e.currentTarget).get('args'))
            void run('rpc', { provider: name, args: value ? value.split('\n') : [] })
          }}
        >
          <label>
            {tr('args')}
            <textarea name="args" rows={3} className="mono" />
          </label>
          {name === 'MCP' && <code>{'* / {"name":"tool","arguments":{}}'}</code>}
          <footer>
            <small>{tr('trust')}</small>
            <button className="primary">
              <FolderOpen />
              {tr('executable')}
            </button>
          </footer>
        </form>
      </Fold>
    </div>
  )
}
