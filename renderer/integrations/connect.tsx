import { useEffect, useReducer, useRef, useState } from 'react'
import { ChevronRight, Copy, LogIn } from 'lucide-react'
import {
  catalog,
  desktopCallback,
  type Account,
  type Connection,
  type PublicApplication,
  type Service
} from '../../shared/integrations/catalog'
import { validMapping } from '../../shared/integrations/fields'
import { isGoogle, type GoogleService, type GoogleState } from '../../shared/integrations/google'
import { problemOf } from '../../shared/integrations/problems'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { Fold } from '../settings/parts'
import { Modal } from '../shell/modal'
import { ProviderMark } from '../shell/providerMark'
import { GoogleClient, GoogleSetup, Linked, reads, Trouble, Waiting, type Reading } from './google'
import { Mapping } from './mapping'
import { landing, serviceName } from './names'
import { Presets } from './presets'

/** What the target of each service looks like, so nobody has to know the word "resource". */
const places: Record<Service, [label: string, example: string]> = {
  slack: ['placeChannel', 'C0123456789'],
  issues: ['placeIssue', 'SPACE-1'],
  gmail: ['placeLabel', 'INBOX'],
  calendar: ['placeCalendar', 'primary'],
  drive: ['placeFile', '1A2b3C4d…'],
  github: ['placePull', 'owner/repository/1'],
  office: ['placeFolder', 'inbox'],
  notion: ['placePage', '0123abcd…'],
  chatwork: ['placeRoom', '123456789'],
  mail: ['placeFolder', 'INBOX'],
  webhook: ['placeTopic', 'support'],
  custom: ['placeTopic', 'support']
}
/** Connects one service. An existing connection keeps its place and only signs in again. */
export function Connect({
  service,
  entry,
  list,
  problem,
  begin,
  run,
  org,
  rights,
  readings,
  next,
  read,
  again,
  proceed,
  saved,
  renamed,
  close
}: {
  service: Service
  entry?: Account
  list: Account[]
  /** Why signing in again is needed, if that is known. */
  problem?: Reading['problem']
  /** Goes straight to the browser, for a service that was offered with what it reads. */
  begin?: boolean
  run: Run
  org?: string
  rights?: string[]
  readings: Record<string, Reading>
  /** The Google service that is not connected yet and needs no further choice. */
  next?: GoogleService
  read: (entry: Account) => void
  again: (entry: Account, problem: Reading['problem']) => void
  proceed: (service: GoogleService) => void
  /** With `stay` the window remains open to show the first reading. */
  saved: (list: Account[], stay?: boolean) => Account | undefined
  renamed: (list: Account[]) => void
  close: () => void
}) {
  const data = catalog[service]
  const oauth = service !== 'mail' && service !== 'webhook'
  const [config, setConfig] = useState<Connection>(
    entry?.config ?? {
      name: serviceName(service),
      service,
      target: ['INBOX', 'inbox', 'primary'].includes(data.target) ? data.target : '',
      base: '',
      allowWrite: false,
      clientId: '',
      authorize: '',
      tokenUrl: '',
      scope: '',
      writeScope: '',
      account: '',
      smtp: '',
      mapping: '',
      days: 30
    }
  )
  const [shared, share] = useState(!!entry?.organization)
  const [application, setApplication] = useState<PublicApplication>()
  const [way, setWay] = useState<'browser' | 'token'>(entry && !entry.config.clientId ? 'token' : 'browser')
  const [key, setKey] = useState('')
  const [secret, setSecret] = useState('')
  const [manual, setManual] = useState(false)
  const [ticket, setTicket] = useState('')
  const [more, showMore] = useState(!!entry?.config.mapping)
  const [copied, copy] = useState(false)
  const [busy, wait] = useState(false)
  const google = isGoogle(service) ? service : undefined
  const [client, setClient] = useState<GoogleState>()
  const [redoing, redo] = useState(false)
  /** The connection still uses a registration that was replaced since. */
  const [moved, setMoved] = useState(false)
  const [trouble, setTrouble] = useState(problem)
  const [waiting, setWaiting] = useState(!!begin)
  const [done, setDone] = useState<Account>()
  const signButton = useRef<HTMLButtonElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const [placed, place] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (begin) void signIn()
    if (google)
      void run('googleClient', { command: { do: 'look' } }).then((state) => {
        setClient(state)
        if (problem !== 'client' || !state) return
        if (!state.from || state.id === entry?.config.clientId) return redo(true)
        setTrouble(undefined)
        setMoved(true)
      })
  }, [])
  useEffect(() => {
    let live = true
    setApplication(undefined)
    if (shared && rights && oauth)
      void run('connectorApp', { service }).then((value) => {
        if (live) setApplication(value ?? null)
      })
    return () => {
      live = false
    }
  }, [shared])
  const change = (part: Partial<Connection>) => setConfig((old) => ({ ...old, ...part }))
  const looking = shared && oauth && application === undefined
  const registered = shared && oauth ? application : null
  // Without an application of the organization a shared connection can only carry a token.
  const browser = oauth && way === 'browser' && (!shared || application !== null)
  /** A personal Google connection uses the one registration of this computer. */
  const own = google && browser && !shared
  const ready = !redoing && (!!client?.from || !!entry?.config.clientId)
  // Only when what had the focus is gone: after registering, and after the browser.
  useEffect(() => {
    if (!placed) return
    const fields = form.current?.querySelectorAll<HTMLInputElement>('input:required') ?? []
    const empty = [...fields].find((x) => !x.value && !x.closest('[inert]'))
    ;(empty ?? signButton.current)?.focus()
  }, [placed])
  const callback = desktopCallback(service)
  const field = (
    name:
      | 'name'
      | 'target'
      | 'base'
      | 'account'
      | 'smtp'
      | 'authorize'
      | 'tokenUrl'
      | 'scope'
      | 'writeScope'
      | 'clientId',
    label: string,
    options: { hint?: string; required?: boolean; fixed?: boolean; mono?: boolean } = {}
  ) => (
    <label className="field">
      {label}
      <input
        name={name}
        className={options.mono ? 'mono' : undefined}
        required={options.required}
        placeholder={options.hint}
        readOnly={options.fixed}
        value={config[name]}
        onChange={(e) => change({ [name]: e.target.value })}
      />
    </label>
  )
  const fixed = !!entry
  async function save() {
    wait(true)
    try {
      const list = await run('connectors', {
        command: {
          action: 'save',
          organization: shared,
          landing: landing(),
          manual: browser && !!registered?.manual && manual,
          id: entry?.id,
          credentials: { key: browser ? '' : key, secret: browser ? secret : '' },
          config: {
            ...config,
            base: registered?.base ?? config.base,
            clientId: browser ? (registered?.clientId ?? config.clientId) : ''
          }
        }
      })
      if (list) saved(list)
    } finally {
      wait(false)
    }
  }
  async function signIn() {
    // Another account may be chosen this time, and a name that was found belongs to the one before.
    const autoName =
      config.name === (entry?.config.name ?? serviceName(service)) &&
      (!entry || !!entry.naming || config.name === serviceName(service))
    setTrouble(undefined)
    setMoved(false)
    setWaiting(true)
    try {
      const list = await window.shikaki.call('connectors', {
        command: {
          action: 'save',
          registered: true,
          landing: landing(),
          autoName,
          organization: false,
          id: entry?.id,
          credentials: { key: '', secret: '' },
          config: { ...config, clientId: '', name: autoName ? serviceName(service) : config.name }
        }
      })
      setDone(saved(list, true))
      // What the rest of the window shows follows from the connections.
      void run('connectors', { command: { action: 'list' } })
    } catch (error) {
      const found = problemOf(error)
      if (found === 'client') redo(true)
      // Cancelling needs no explanation. Anything without a name of its own just did not finish.
      if (found !== 'stopped') setTrouble(found ?? 'stopped')
      if (found !== 'client') place()
    }
    setWaiting(false)
  }
  const stop = () => run('googleClient', { command: { do: 'stop' } })
  const scopes = [registered?.read ?? data.read, config.allowWrite && (registered?.write ?? data.write)]
    .filter(Boolean)
    .join(' ')
  const target = field('target', tr(places[service][0]), {
    hint: places[service][1],
    required: true,
    fixed
  })
  const names = (
    <div className="formPair">
      {field('name', tr('connectionName'), { required: true })}
      {(google !== 'drive' || fixed) && target}
    </div>
  )
  const notices = (
    <>
      {shared && registered === null && <small>{tr('noOrgApp')}</small>}
      {looking && <small>{tr('loading')}</small>}
    </>
  )
  const orgSwitch = org && rights && !entry && (
    <label className="miniSwitch">
      <input
        type="checkbox"
        role="switch"
        name="org"
        checked={shared}
        onChange={(e) => share(e.target.checked)}
      />
      {tr('useWithOrg').replace('{name}', org)}
    </label>
  )
  const ways = oauth && (
    <div className="field">
      {tr('howToSignIn')}
      <div className="segments" role="group" aria-label={tr('howToSignIn')}>
        <button
          type="button"
          aria-pressed={browser}
          disabled={shared && !registered}
          onClick={() => setWay('browser')}
        >
          {tr('signInBrowser')}
        </button>
        <button type="button" aria-pressed={!browser} onClick={() => setWay('token')}>
          {tr('pasteToken')}
        </button>
      </div>
      {!google && notices}
    </div>
  )
  const changeClient = (state: GoogleState) => {
    setClient(state)
    if (!state.from || state.unfit) return
    redo(false)
    setTrouble(undefined)
    place()
  }
  const redoButton = (
    <button type="button" data-id="redoClient" onClick={() => redo(true)}>
      {tr('clientRedo')}
    </button>
  )
  const view = done ? (
    <Linked
      entry={list.find((x) => x.id === done.id) ?? done}
      reading={readings[done.id]}
      {...{ next, run, proceed, close }}
      read={() => read(done)}
      again={(problem) => again(done, problem)}
      renamed={renamed}
    />
  ) : (
    waiting && (
      <div className="dialogForm">
        <Waiting
          stop={() => void stop()}
          redo={() => {
            void stop()
            redo(true)
          }}
        />
      </div>
    )
  )
  return (
    <Modal
      title={(entry ? tr('relink') + ' · ' : '') + serviceName(service)}
      close={() => (waiting ? void stop() : close())}
      busy={busy}
      kept={waiting || !!done}
      held={waiting}
      wide
      id="connectDialog"
    >
      {view || (
        <form
          ref={form}
          className="dialogForm"
          autoComplete="off"
          onInvalidCapture={(e) => {
            // What is folded away cannot show what it lacks.
            if (e.target instanceof Element && e.target.closest('[inert]')) showMore(true)
          }}
          onSubmit={(e) => {
            e.preventDefault()
            void (own ? signIn() : save())
          }}
        >
          <div className="shelfHead">
            <span className="settingIcon">
              <ProviderMark name={service} />
            </span>
            {google && !fixed ? (
              <p className="grow">
                {tr(reads[google]).replace('{n}', String(config.days))}
                {google !== 'drive' && config.target !== data.target && (
                  <small>{tr(places[google][0]) + ' · ' + config.target}</small>
                )}
              </p>
            ) : (
              <p className="grow">{tr(fixed ? 'relinkHelp' : 'linkHelp')}</p>
            )}
          </div>
          {google && trouble && (
            <Trouble config={config} problem={trouble} run={run}>
              {trouble === 'late' && !redoing && redoButton}
            </Trouble>
          )}
          {moved && (
            <div className="nextStep" role="status" data-id="clientMoved">
              <span>{tr('clientMoved')}</span>
            </div>
          )}
          {org && rights && !entry && (
            <Presets
              {...{ run, org, rights, service }}
              value={{ target: config.target, days: config.days, mapping: config.mapping }}
              apply={(value) => {
                change(value)
                share(true)
              }}
            />
          )}
          {!google && names}
          {google === 'drive' && !fixed && target}
          {!data.base && !registered && (
            <div className="formPair">
              {field('base', tr(service === 'mail' ? 'mailServer' : 'urlDb'), {
                hint: service === 'mail' ? 'imap.example.org' : 'https://example.org',
                required: true,
                fixed
              })}
              {service === 'mail' && field('smtp', tr('sendServer'), { hint: 'smtp.example.org', fixed })}
            </div>
          )}
          {service === 'mail' && field('account', tr('email'), { required: true, fixed })}
          {orgSwitch}
          {google ? notices : ways}
          {own && client && !ready && (
            <GoogleSetup
              service={google}
              {...{ client, run, redoing }}
              change={changeClient}
              back={
                redoing && (client.from || entry?.config.clientId)
                  ? () => {
                      redo(false)
                      place()
                    }
                  : undefined
              }
            />
          )}
          {!google && browser && !registered && !looking && (
            <div className="signSteps" data-id="registration">
              <p>
                {tr('registerApp')} {service === 'slack' && tr('slackSetup')}
              </p>
              <div className="codeLine">
                <code className="clip grow">{callback}</code>
                <button
                  type="button"
                  className="quietButton"
                  onClick={() => {
                    void run('copy', { code: callback })
                    copy(true)
                  }}
                >
                  <Copy />
                  {tr(copied ? 'copied' : 'copy')}
                </button>
              </div>
              <div className="formPair">
                {field('clientId', tr('clientId'), { required: true, mono: true, fixed })}
                {service !== 'slack' && (
                  <label className="field">
                    {tr('clientSecret')}
                    <input
                      name="secret"
                      type="password"
                      value={secret}
                      onChange={(e) => setSecret(e.target.value)}
                    />
                  </label>
                )}
              </div>
              {service === 'custom' && (
                <div className="formPair">
                  {field('authorize', tr('authorizeUrl'), { required: true, fixed })}
                  {field('tokenUrl', tr('tokenAddress'), { required: true, fixed })}
                  {field('scope', tr('scopeRead'), { mono: true })}
                  {field('writeScope', tr('scopeWrite'), { mono: true })}
                </div>
              )}
              {scopes && (
                <small>
                  {tr('scope')} · <code>{scopes}</code>
                </small>
              )}
            </div>
          )}
          {!browser && (
            <label className="field">
              {tr(
                service === 'mail' ? 'mailPassword' : service === 'webhook' ? 'tokenIfAny' : 'accountToken'
              )}
              <input
                name="key"
                type="password"
                required={service !== 'webhook'}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              <small>{tr('keptEncrypted')}</small>
            </label>
          )}
          <label className="miniSwitch">
            <input
              type="checkbox"
              role="switch"
              name="allowWrite"
              checked={config.allowWrite}
              onChange={(e) => change({ allowWrite: e.target.checked })}
            />
            <span>
              {tr('letReply')}
              <small>{tr(config.allowWrite ? 'confirmRecipient' : 'readAccess')}</small>
            </span>
          </label>
          <button
            type="button"
            className="quietButton unfoldLine"
            aria-expanded={more}
            onClick={() => showMore(!more)}
          >
            <ChevronRight className="chevron" />
            {tr('fineSettings')}
          </button>
          <Fold open={more}>
            <div className="dialogForm">
              {google && names}
              {google && ways}
              {own && ready && client?.from === 'own' && (
                <GoogleClient {...{ client, run }} replace={() => redo(true)} change={setClient} />
              )}
              <label className="field">
                {tr('fetchDays')}
                <input
                  type="number"
                  name="days"
                  min={1}
                  max={365}
                  value={config.days}
                  onChange={(e) => change({ days: Math.max(1, Math.min(365, Number(e.target.value) || 1)) })}
                />
              </label>
              {browser && registered?.manual && (
                <label className="miniSwitch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={manual}
                    onChange={(e) => setManual(e.target.checked)}
                  />
                  {tr('manualConsent')}
                </label>
              )}
              <Mapping service={service} value={config.mapping} change={(mapping) => change({ mapping })} />
            </div>
          </Fold>
          {busy && browser && (
            <div className="waitLine" role="status">
              <i className="spinner" />
              <span className="grow">{tr('browserStep')}</span>
              {manual && (
                <span className="row">
                  <input
                    type="password"
                    autoComplete="off"
                    inputMode="numeric"
                    aria-label={tr('privateCode')}
                    placeholder={tr('privateCode')}
                    maxLength={24}
                    value={ticket}
                    onChange={(e) => setTicket(e.target.value.replace(/\D/g, ''))}
                  />
                  <button
                    type="button"
                    disabled={ticket.length !== 24}
                    onClick={() => {
                      void run('connectors', { command: { action: 'ticket', ticket } })
                      setTicket('')
                    }}
                  >
                    {tr('save')}
                  </button>
                </span>
              )}
            </div>
          )}
          <footer className="modalFoot">
            <span className="grow" />
            <button type="button" disabled={busy} onClick={close}>
              {tr('cancelChoice')}
            </button>
            <button
              ref={signButton}
              className="primary"
              data-id="saveConnection"
              disabled={busy || looking || (own && !ready) || !validMapping(config.mapping)}
            >
              {busy ? <i className="spinner" /> : <LogIn />}
              {tr(own ? 'googleLogin' : browser ? 'signInAndLink' : 'linkNow')}
            </button>
          </footer>
        </form>
      )}
    </Modal>
  )
}
