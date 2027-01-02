import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Check, ChevronRight, CircleAlert, FileUp, RotateCw, Unplug, X } from 'lucide-react'
import type { Account, Connection } from '../../shared/integrations/catalog'
import {
  enablePage,
  googlePages,
  isGoogle,
  type GoogleService,
  type GoogleState,
  type Unfit
} from '../../shared/integrations/google'
import type { Problem } from '../../shared/integrations/problems'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { Fold } from '../settings/parts'
import { verify } from '../shell/controls'
import { apiNames, serviceName } from './names'

export const reads: Record<GoogleService, string> = {
  gmail: 'readsMail',
  calendar: 'readsCalendar',
  drive: 'readsDrive'
}
export const sentences: Record<Problem, string> = {
  stopped: 'loginUnfinished',
  denied: 'signDenied',
  late: 'signLate',
  client: 'signClient',
  expired: 'signExpired',
  scope: 'signScope',
  disabled: 'apiOff',
  network: 'unreachable',
  busy: 'signBusy',
  launch: 'signNoBrowser',
  keys: 'keysUnavailable',
  unsaved: 'signUnsaved',
  serverGone: 'feedServerGone',
  serverChanged: 'feedServerChanged',
  serverStart: 'feedServerStart',
  serverStopped: 'feedServerStopped',
  toolGone: 'feedToolGone',
  toolChanged: 'feedToolChanged',
  toolWrites: 'feedToolWrites',
  needsKey: 'feedNeedsKey',
  needsLogin: 'feedNeedsLogin',
  slow: 'feedSlow',
  large: 'feedLarge',
  toolFailed: 'feedToolFailed',
  unreadable: 'feedUnreadable',
  valueMissing: 'feedValueMissing',
  readerSilent: 'feedReaderSilent',
  rules: 'feedRules'
}
/** What the last reading of a connection came to. */
export type Reading = { busy?: boolean; count?: number; problem?: Problem | 'unknown' }
/** Signing in again would not help with these. */
export const rereads = (problem: Problem | 'unknown') =>
  ['disabled', 'network', 'keys', 'unknown'].includes(problem)
/** These sentences describe pages of Google and would mislead about any other service. */
const atGoogle: (Problem | 'unknown')[] = ['client', 'scope', 'disabled']
export const explained = ({ name, service }: Connection, problem: Problem | 'unknown') =>
  problem === 'unknown' || (atGoogle.includes(problem) && !isGoogle(service))
    ? tr('linkFailed').replace('{name}', () => name)
    : tr(sentences[problem]).replace('{name}', isGoogle(service) ? apiNames[service] : serviceName(service))

function Outside({ url, run, children }: { url: string; run: Run; children: ReactNode }) {
  return (
    <button type="button" data-url={url} onClick={() => void run('link', { url })}>
      {children}
      <ArrowUpRight />
    </button>
  )
}
/** Says what went wrong, next to what can be done about it. */
export function Trouble({
  config,
  problem,
  run,
  children
}: {
  config: Connection
  problem: Problem | 'unknown'
  run: Run
  children?: ReactNode
}) {
  const { service } = config
  return (
    <div className="nextStep trouble" role="alert" data-problem={problem}>
      <CircleAlert />
      <span>{explained(config, problem)}</span>
      <div>
        {problem === 'disabled' && isGoogle(service) && (
          <Outside url={enablePage(service)} run={run}>
            {tr('enableApi')}
          </Outside>
        )}
        {children}
      </div>
    </div>
  )
}

const unfit: Record<Unfit, string> = {
  web: 'clientWeb',
  bare: 'clientNoSecret',
  unreadable: 'clientUnreadable',
  mistyped: 'clientMistyped'
}
/** Registering the app at Google, which is needed once for all Google services. */
export function GoogleSetup({
  service,
  client,
  run,
  redoing,
  change,
  back
}: {
  service: GoogleService
  client: GoogleState
  run: Run
  /** The one in use did not do, so it is not offered again. */
  redoing: boolean
  change: (state: GoogleState) => void
  back?: () => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const choose = useRef<HTMLButtonElement>(null)
  const [over, setOver] = useState(false)
  const [own, setOwn] = useState(redoing)
  useEffect(() => {
    if (redoing) choose.current?.focus()
  }, [redoing])
  const [typing, type] = useState(false)
  const [id, setId] = useState('')
  const [secret, setSecret] = useState('')
  const act = async (command: Parameters<typeof run<'googleClient'>>[1]) => {
    const state = await run('googleClient', command)
    if (state) change(state)
  }
  const load = (file?: File) => {
    const path = file && window.shikaki.placeOf(file)
    if (path) void act({ command: { do: 'load', path } })
  }
  const paste = () => void act({ command: { do: 'paste', clientId: id, secret } })
  const typed = (
    label: string,
    name: string,
    value: string,
    set: (value: string) => void,
    hidden = false
  ) => (
    <label className="field">
      {label}
      <input
        // The sign-in form around this must not be sent by it.
        form=""
        name={name}
        type={hidden ? 'password' : 'text'}
        className="mono"
        autoComplete="off"
        value={value}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          e.preventDefault()
          if (id && secret) paste()
        }}
      />
    </label>
  )
  if (client.offer && !own)
    return (
      <div className="signSteps" data-id="googleOffer">
        <p>{tr('clientOffer').replace('{name}', () => client.offer!.name)}</p>
        <code>{client.offer.id}</code>
        <span className="row">
          <button
            type="button"
            className="primary"
            data-id="adoptClient"
            onClick={() => void act({ command: { do: 'adopt' } })}
          >
            {tr('clientAdopt')}
          </button>
          <button type="button" className="quietButton" onClick={() => setOwn(true)}>
            {tr('clientOther')}
          </button>
        </span>
      </div>
    )
  return (
    <div className="signSteps" data-id="googleSteps">
      <p>{tr('registerOnce')}</p>
      <ol>
        <li>
          <span>{tr('stepProject')}</span>
          <Outside url={googlePages.project} run={run}>
            {tr('openIt')}
          </Outside>
        </li>
        <li data-stack>
          <span>
            {tr('stepApi')}
            <small>{tr('stepApiHelp')}</small>
          </span>
          <span className="row">
            {(['gmail', 'calendar', 'drive'] satisfies GoogleService[]).map((x) => (
              <Outside key={x} url={enablePage(x)} run={run}>
                {x === 'drive' && service !== x
                  ? tr('ifUsed').replace('{name}', serviceName(x))
                  : serviceName(x)}
              </Outside>
            ))}
          </span>
        </li>
        <li data-stack>
          <span>
            {tr('stepAudience')}
            <small>{tr('stepTesting')}</small>
          </span>
          <span className="row">
            <Outside url={googlePages.company} run={run}>
              {tr('audienceWork')}
            </Outside>
            <Outside url={googlePages.personal} run={run}>
              {tr('audienceSelf')}
            </Outside>
          </span>
        </li>
        <li>
          <span>
            {tr('stepClient')}
            <small>{tr('stepDownload')}</small>
          </span>
          <Outside url={googlePages.clients} run={run}>
            {tr('openIt')}
          </Outside>
        </li>
      </ol>
      <div
        className="dropFile"
        data-over={over}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          load(e.dataTransfer.files[0])
        }}
      >
        <FileUp />
        <span>
          {tr('dropClient')}
          <small>{tr('keptEncrypted')}</small>
        </span>
        <button type="button" ref={choose} data-id="chooseClient" onClick={() => picker.current?.click()}>
          {tr('chooseFile')}
        </button>
        <input
          ref={picker}
          type="file"
          hidden
          accept="application/json,.json"
          onChange={(e) => {
            load(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      {client.unfit && (
        <div className="nextStep trouble" role="alert" data-unfit={client.unfit}>
          <CircleAlert />
          <span>{tr(unfit[client.unfit])}</span>
        </div>
      )}
      <div>
        <div className="row">
          <button
            type="button"
            className="quietButton unfoldLine"
            data-id="typeClient"
            aria-expanded={typing}
            onClick={() => type(!typing)}
          >
            <ChevronRight className="chevron" />
            {tr('clientByHand')}
          </button>
          <span className="grow" />
          {back && (
            <button type="button" className="quietButton" data-id="keepClient" onClick={back}>
              {tr('clientKeep')}
            </button>
          )}
        </div>
        <Fold open={typing}>
          <div className="dialogForm">
            <div className="formPair">
              {typed(tr('clientId'), 'googleId', id, setId)}
              {typed(tr('clientSecret'), 'googleSecret', secret, setSecret, true)}
            </div>
            <button type="button" data-id="pasteClient" disabled={!id || !secret} onClick={paste}>
              {tr('clientUse')}
            </button>
          </div>
        </Fold>
      </div>
    </div>
  )
}
/** The registration that is kept, with the ways to replace and remove it. */
export function GoogleClient({
  client,
  run,
  replace,
  change
}: {
  client: GoogleState
  run: Run
  replace: () => void
  change: (state: GoogleState) => void
}) {
  async function forget() {
    if (!(await verify(tr('clientForget'), true, tr('clientRemove'), tr('cancelChoice'), true))) return
    const state = await run('googleClient', { command: { do: 'forget' } })
    if (state) change(state)
  }
  return (
    <div className="field" data-id="googleClient">
      {tr('clientKept')}
      <div className="codeLine">
        <code className="clip grow">{client.id}</code>
        <button type="button" className="quietButton" data-id="replaceClient" onClick={replace}>
          <RotateCw />
          {tr('clientReplace')}
        </button>
        <button type="button" className="quietButton dangerText" data-id="removeClient" onClick={forget}>
          <Unplug />
          {tr('clientRemove')}
        </button>
      </div>
    </div>
  )
}
/** Shown while the browser is open. Errors Google only shows there are explained here. */
export function Waiting({ stop, redo }: { stop: () => void; redo: () => void }) {
  return (
    <>
      <div className="nextStep" role="status" data-id="googleWaiting">
        <i className="spinner" />
        <span>{tr('googleWaiting')}</span>
        <button type="button" autoFocus data-id="stopSignIn" onClick={stop}>
          <X />
          {tr('cancelChoice')}
        </button>
      </div>
      <div className="waitHint">
        <small>{tr('googleStuck')}</small>
        <button type="button" className="quietButton" data-id="redoClient" onClick={redo}>
          {tr('clientRedo')}
        </button>
      </div>
      <div className="waitHint">
        <small>
          {tr('googleBarred')}
          <ul>
            <li>{tr('barredTester')}</li>
            <li>{tr('barredOutside')}</li>
            <li>{tr('barredAdmin')}</li>
          </ul>
        </small>
      </div>
    </>
  )
}
/** The end of a sign-in: whether reading works, and the next service with one press. */
export function Linked({
  entry,
  reading,
  next: free,
  run,
  read,
  again,
  proceed,
  renamed,
  close
}: {
  entry: Account
  reading?: Reading
  next?: GoogleService
  run: Run
  read: () => void
  again: (problem: Problem | 'unknown') => void
  proceed: (service: GoogleService) => void
  renamed: (list: Account[]) => void
  close: () => void
}) {
  const problem = reading?.problem
  const next = reading?.count === undefined ? undefined : free
  const main = useRef<HTMLButtonElement>(null)
  useEffect(() => main.current?.focus(), [problem, next])
  const retry = !!problem && rereads(problem)
  const [name, setName] = useState(entry.config.name)
  // The service did not say whose account this is, so the person gives it a name to tell it by.
  const nameless = reading?.count !== undefined && entry.naming === 'wanted'
  const rename = async () => {
    const list = await run('connectors', { command: { action: 'rename', id: entry.id, name } })
    if (!list) return
    renamed(list)
    main.current?.focus()
  }
  return (
    <div className="dialogForm" data-id="googleLinked">
      {!problem && (
        <div className="linkedLine">
          <span aria-hidden="true">
            <Check />
          </span>
          <div role="status">
            <b>{tr('linkedTo').replace('{name}', () => entry.config.name)}</b>
            <small>
              {reading?.busy
                ? tr('trying')
                : reading?.count !== undefined && tr('lettersRead').replace('{n}', String(reading.count))}
            </small>
          </div>
        </div>
      )}
      {problem && (
        <Trouble config={entry.config} problem={problem} run={run}>
          <button
            type="button"
            ref={main}
            data-id={retry ? 'readAgain' : 'signAgain'}
            onClick={() => (retry ? read() : again(problem))}
          >
            {tr(retry ? 'tryAgain' : 'googleLogin')}
          </button>
        </Trouble>
      )}
      {nameless && (
        <form
          className="nameLine"
          onSubmit={(e) => {
            e.preventDefault()
            void rename()
          }}
        >
          <label className="field">
            {tr('connectionName')}
            <input name="name" data-loose required value={name} onChange={(e) => setName(e.target.value)} />
            <small>{tr('nameHelp')}</small>
          </label>
          <button data-id="saveName" disabled={!name.trim() || name.trim() === entry.config.name}>
            {tr('save')}
          </button>
        </form>
      )}
      {next && (
        <small>
          <b>{serviceName(next)}</b>
          {' · ' + tr('readonly') + ' · ' + tr(reads[next]).replace('{n}', '30')}
        </small>
      )}
      <footer className="modalFoot">
        <span className="grow" />
        <button type="button" ref={next || problem ? undefined : main} onClick={close}>
          {tr('close')}
        </button>
        {next && (
          <button
            type="button"
            className="primary"
            ref={main}
            data-id="linkNext"
            onClick={() => proceed(next)}
          >
            {tr('linkNext').replace('{name}', serviceName(next))}
          </button>
        )}
      </footer>
    </div>
  )
}
