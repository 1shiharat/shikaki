import { useState } from 'react'
import {
  Check,
  ChevronRight,
  Copy,
  LogIn,
  MoreHorizontal,
  RefreshCw,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react'
import type { Run } from '../../shared/model'
import type { LoginState, LoginCommand, LoginTarget, LoginReply } from '../../shared/organization/login'
import { tr, fmt } from '../i18n'
import { Fold, Group, PageHead, Row } from '../settings/parts'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { toast } from '../shell/toast'
import { useRead, type OrgProps } from './data'
import { Face } from './figures'

const names = { google: 'Google Workspace', microsoft: 'Microsoft Entra ID', oidc: 'OpenID Connect' }
const buttons = { google: 'googleLogin', microsoft: 'msLogin', oidc: 'oidcLogin' }
type Admin = Extract<LoginReply, { status: 'admin' }>
type Method = LoginState['method']
const delay = (days: number) => tr('signDelay').replace('{days}', String(days))
const stamp = (value: number) => fmt(value * 1000)

function Waiting({ run }: { run: Run }) {
  return (
    <div className="waitLine" role="status">
      <i className="spinner" />
      <span className="grow">{tr('browserStep')}</span>
      <button type="button" onClick={() => run('companyLogin', { command: { action: 'cancel' } })}>
        {tr('close')}
      </button>
    </div>
  )
}

export function SignIn({ run, target, initial }: { run: Run; target?: LoginTarget; initial?: Method }) {
  const [method, setMethod] = useState<Method | undefined>(initial)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const available = method && method !== 'none'
  async function begin(button: HTMLButtonElement) {
    const values = button.form && new FormData(button.form)
    const source = target ?? {
      url: String(values?.get('url') ?? '').trim(),
      code: String(values?.get('invite') ?? '').trim()
    }
    if ('url' in source && (!source.url.startsWith('https://') || !source.code)) {
      setStatus('loginInput')
      return
    }
    setStatus('')
    setBusy(true)
    const result = await run('companyLogin', {
      command: { action: available ? 'signin' : 'discover', target: source }
    })
    setBusy(false)
    if (result?.status === 'info') {
      setMethod(result.method)
      if (result.method === 'none') setStatus('inviteOnly')
    } else if (result?.status === 'pending') setStatus('pendingLogin')
    else if (!result) setStatus('loginHelp')
  }
  return (
    <div className="signIn">
      {busy ? (
        <Waiting run={run} />
      ) : (
        <button
          type="button"
          className={available || !target ? 'primary' : ''}
          data-id="signIn"
          onClick={(e) => begin(e.currentTarget)}
        >
          <LogIn />
          {tr(available ? buttons[method] : 'companyLogin')}
        </button>
      )}
      {status && (
        <p className="footnote" role="status">
          {tr(status)}
        </p>
      )}
    </div>
  )
}

function Setup({ run, data, saved }: { run: Run; data: Admin; saved: () => Promise<void> }) {
  const [method, setMethod] = useState<keyof typeof names>(
    data.login.method === 'none' ? 'google' : data.login.method
  )
  const [days, setDays] = useState(data.login.days)
  const [mode, setMode] = useState(data.login.mode)
  const [required, setRequired] = useState(data.login.method === 'none' || data.login.required)
  const [proof, setProof] = useState<Extract<LoginReply, { status: 'tested' }>>()
  const [busy, setBusy] = useState(false)
  const [copied, copy] = useState(false)
  const secure = data.callback.startsWith('https://')
  /** Any edit after a successful test needs a new one. */
  const edited = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      setProof(undefined)
      set(value)
    }
  }
  async function test(form: HTMLFormElement) {
    const values = new FormData(form)
    const read = (key: string) => String(values.get(key) ?? '').trim()
    const settings: Extract<LoginCommand, { action: 'test' }>['settings'] = {
      method,
      mode,
      days,
      required,
      clientId: read('clientId'),
      secret: read('secret'),
      domain: read('domain'),
      issuer: read('issuer')
    }
    // The key is only needed for this one request.
    form.querySelector<HTMLInputElement>('[name=secret]')!.value = ''
    setProof(undefined)
    setBusy(true)
    const result = await run('companyLogin', { command: { action: 'test', settings } })
    setBusy(false)
    if (result?.status === 'tested') setProof(result)
    else toast(tr('loginHelp'), { kind: 'error' })
  }
  async function enable() {
    if (!proof) return
    setBusy(true)
    const result = await run('companyLogin', { command: { action: 'enable', proof: proof.proof } })
    setProof(undefined)
    setBusy(false)
    if (result?.status !== 'joined') return toast(tr('loginHelp'), { kind: 'error' })
    toast(tr('saved'), { kind: 'done' })
    await saved()
  }
  const steps = ['loginStepApp', 'loginStepRules', 'loginStepTest']
  return (
    <form
      className="loginSetup"
      data-id="loginSettings"
      onChange={() => setProof(undefined)}
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void test(event.currentTarget)
      }}
    >
      <fieldset disabled={busy}>
        <div className="step">
          <i>1</i>
          <b>{tr(steps[0])}</b>
          <div className="segments" role="group" aria-label={tr('companyLogin')}>
            {(['google', 'microsoft', 'oidc'] as const).map((key) => (
              <button
                type="button"
                key={key}
                data-id={key}
                aria-pressed={method === key}
                onClick={() => edited(setMethod)(key)}
              >
                {names[key]}
              </button>
            ))}
          </div>
          {secure ? (
            <div className="field">
              {tr('signCallback')}
              <span className="codeLine">
                <code className="clip grow">{data.callback}</code>
                <button
                  type="button"
                  onClick={async () => {
                    await run('copy', { code: data.callback })
                    copy(true)
                  }}
                >
                  {copied ? <Check /> : <Copy />}
                  {tr('copy')}
                </button>
              </span>
            </div>
          ) : (
            <div className="notice">
              <ShieldAlert />
              <span>{tr('loginHttps')}</span>
            </div>
          )}
          <div className="formPair" key={method}>
            {method === 'oidc' && (
              <label className="field">
                {tr('signIssuer')}
                <input type="url" required name="issuer" placeholder="https://" />
              </label>
            )}
            <label className="field">
              {tr(method === 'microsoft' ? 'signTenant' : 'signDomain')}
              <input
                required
                name="domain"
                autoComplete="off"
                placeholder={method === 'microsoft' ? '' : 'example.org'}
              />
            </label>
            <label className="field">
              {tr('clientId')}
              <input name="clientId" autoComplete="off" required />
            </label>
            <label className="field">
              {tr('clientSecret')}
              <input name="secret" type="password" autoComplete="new-password" required={!proof} />
            </label>
          </div>
        </div>
        <div className="step">
          <i>2</i>
          <b>{tr(steps[1])}</b>
          <div className="formPair">
            <label className="field">
              {tr('newMembers')}
              <select
                name="mode"
                value={mode}
                onChange={(e) => edited(setMode)(e.target.value as typeof mode)}
              >
                <option value="approval">{tr('ownerApproval')}</option>
                <option value="invite">{tr('invitedOnly')}</option>
                <option value="auto">{tr('autoMember')}</option>
              </select>
            </label>
            <label className="field">
              {tr('signDays')}
              <input
                name="days"
                type="number"
                value={days || ''}
                min={1}
                max={30}
                required
                onChange={(e) => edited(setDays)(Number(e.target.value))}
              />
            </label>
          </div>
          <label className="miniSwitch">
            <input
              type="checkbox"
              role="switch"
              name="required"
              checked={required}
              onChange={(e) => edited(setRequired)(e.target.checked)}
            />
            {tr('signRequired')}
          </label>
          <small>
            {delay(days)} {!required && tr('noInviteExpiry')} {tr('rotateLogin')}
          </small>
        </div>
        <div className="step">
          <i>3</i>
          <b>{tr(steps[2])}</b>
          {proof ? (
            <div className="notice" data-kind="info" role="status">
              <ShieldCheck />
              <span>{proof.display}</span>
            </div>
          ) : (
            <small>{tr('loginStepTestHelp')}</small>
          )}
          <div className="row wrap">
            <button data-id="testLogin" disabled={!secure || !!proof} className={proof ? '' : 'primary'}>
              {proof ? <Check /> : <LogIn />}
              {tr('testLogin')}
            </button>
            <button
              type="button"
              data-id="enableLogin"
              disabled={!proof}
              className={proof ? 'primary' : ''}
              onClick={enable}
            >
              {tr('enableLogin')}
            </button>
          </div>
        </div>
      </fieldset>
      {busy && <Waiting run={run} />}
    </form>
  )
}

const actions = {
  drop: { label: 'dropLogin', warning: 'dropHelp' },
  suspend: { label: 'suspendLogin', warning: 'suspendHelp' },
  restore: { label: 'restoreLogin', warning: 'restoreWarning' },
  transfer: { label: 'transferOwner', warning: 'transferWarning' }
} as const
function AdminPanel({ run, org }: Omit<OrgProps, 'open'>) {
  const read = async (command: LoginCommand) => {
    const result = await run('companyLogin', { command })
    return result?.status === 'admin' ? result : undefined
  }
  const { data, setData, state, reload } = useRead(() => read({ action: 'admin' }), org.org)
  const [busy, setBusy] = useState(false)
  const [restored, setRestored] = useState(false)
  const [setup, showSetup] = useState(false)
  const [expanded, expand] = useState<string>()
  if (!data)
    return (
      <div className="emptyCard" role="status">
        <p>{tr(state === 'failed' ? 'readFailed' : 'loading')}</p>
        {state === 'failed' && <button onClick={reload}>{tr('tryAgain')}</button>}
      </div>
    )
  async function update(command: LoginCommand) {
    if (busy) return
    setBusy(true)
    setRestored(false)
    const result = await read(command)
    if (result) {
      setData(result)
      setRestored(command.action === 'restore')
      if (command.action !== 'admin') toast(tr('saved'), { kind: 'done' })
    }
    setBusy(false)
  }
  async function decide(id: string, action: keyof typeof actions, name: string) {
    const { label, warning } = actions[action]
    if (
      !(await verify(
        name + '\n' + tr(warning),
        true,
        tr(label),
        tr('cancelChoice'),
        action !== 'restore' && action !== 'transfer'
      ))
    )
      return
    await update(
      action === 'restore' || action === 'transfer' ? { action, id, confirmed: true } : { action, id }
    )
  }
  const person = (id: string) => data.members.find((row) => row.id === id)?.person
  const none = data.login.method === 'none'
  return (
    <>
      {restored && (
        <div role="status" className="notice" data-kind="info">
          <ShieldCheck />
          <div>
            {data.claim ? (
              <>
                <p>{tr('restoreCode')}</p>
                <span className="codeLine">
                  <code className="grow" data-id="restorationCode">
                    {data.claim}
                  </code>
                  <button onClick={() => run('copy', { code: data.claim! })}>
                    <Copy />
                    {tr('copy')}
                  </button>
                </span>
              </>
            ) : (
              tr('restoreSignIn')
            )}
          </div>
        </div>
      )}
      {data.pending.length > 0 && (
        <Group title={tr('waitingPeople')}>
          {data.pending.map((item) => (
            <div className="setting" key={item.id}>
              <Face name={item.display} />
              <span className="settingText">
                <b>
                  <bdi>{item.display}</bdi>
                </b>
                <small>
                  {item.invitee && (
                    <>
                      {tr('invitee')} · <bdi>{item.invitee}</bdi>
                    </>
                  )}
                  {item.member && (
                    <>
                      {' '}
                      → {person(item.member)} · {item.member.slice(0, 8)}
                    </>
                  )}
                </small>
              </span>
              <span className="settingControl">
                <button disabled={busy} onClick={() => update({ action: 'reject', id: item.id })}>
                  {tr('deny')}
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => update({ action: 'approve', id: item.id })}
                >
                  {tr(item.member ? 'approveMerge' : 'approve')}
                </button>
              </span>
            </div>
          ))}
        </Group>
      )}
      <Group title={tr('loginWay')}>
        <Row
          icon={<LogIn />}
          label={none ? tr('inviteOnlyNow') : names[data.login.method as keyof typeof names]}
          help={
            none
              ? tr('noInviteExpiry')
              : tr(data.login.required ? 'required' : 'optional') + ' · ' + delay(data.login.days)
          }
        >
          <button data-id="setupLogin" aria-expanded={setup} onClick={() => showSetup(!setup)}>
            {tr(setup ? 'cancelChoice' : none ? 'setupLogin' : 'changeLogin')}
          </button>
        </Row>
        <Fold open={setup}>
          <Setup
            {...{ run, data }}
            saved={async () => {
              showSetup(false)
              await reload()
            }}
          />
        </Fold>
      </Group>
      <Group
        title={tr('signDevices')}
        help={tr('devicesTotal').replace('{n}', String(data.sessions.length))}
        action={
          <button
            className="iconButton"
            data-id="refreshLogin"
            data-busy={state === 'loading'}
            title={tr('refresh')}
            disabled={busy}
            onClick={reload}
          >
            <RefreshCw />
          </button>
        }
      >
        {data.members.map((row) => {
          const sessions = data.sessions.filter((s) => s.member === row.id)
          const open = expanded === row.id
          const menu = (e: React.MouseEvent) =>
            openMenu(e, [
              row.revoked && {
                label: tr('restoreLogin'),
                id: 'restore',
                run: () => void decide(row.id, 'restore', row.person)
              },
              !row.revoked &&
                row.eligible && {
                  label: tr('transferOwner'),
                  id: 'transfer',
                  run: () => void decide(row.id, 'transfer', row.person)
                },
              !row.revoked && {
                label: tr('suspendLogin'),
                id: 'suspend',
                danger: true,
                run: () => void decide(row.id, 'suspend', row.person)
              }
            ])
          return (
            <div key={row.id} className="memberDevices" data-revoked={row.revoked}>
              <div className="setting">
                <Face name={row.person} />
                <button
                  className="settingText"
                  aria-expanded={open}
                  disabled={!sessions.length}
                  onClick={() => expand(open ? undefined : row.id)}
                >
                  <b>
                    {row.person}
                    {row.id === org.self && <small> {tr('you')}</small>}
                  </b>
                  <small>
                    {tr(row.access)} ·{' '}
                    {row.revoked ? tr('blocked') : tr('devicesTotal').replace('{n}', String(sessions.length))}
                  </small>
                </button>
                {row.id !== org.self && (
                  <button
                    className="iconButton"
                    title={tr('more')}
                    aria-haspopup="menu"
                    disabled={busy}
                    onClick={menu}
                  >
                    <MoreHorizontal />
                  </button>
                )}
                {sessions.length > 0 && (
                  <button
                    className="iconButton"
                    title={tr(open ? 'showLess' : 'details')}
                    onClick={() => expand(open ? undefined : row.id)}
                  >
                    <ChevronRight className="chevron" data-open={open} />
                  </button>
                )}
              </div>
              <Fold open={open}>
                {sessions.map((s) => (
                  <div className="runItem" key={s.id}>
                    <code>{s.id.slice(0, 8)}</code>
                    <span className="grow quiet">
                      {s.created ? stamp(s.created) + ' → ' + stamp(s.until) : tr('invite')}
                      {!s.valid && ' · ' + tr('blocked')}
                    </span>
                    {s.current ? (
                      <small>{tr('deviceHere')}</small>
                    ) : (
                      <button
                        className="quietButton dangerText"
                        disabled={busy}
                        onClick={() => decide(s.id, 'drop', row.person)}
                      >
                        {tr('dropLogin')}
                      </button>
                    )}
                  </div>
                ))}
              </Fold>
            </div>
          )
        })}
      </Group>
    </>
  )
}

/** How people prove who they are, and for the owner which devices may still connect. */
export function LoginPage({ org, run }: OrgProps) {
  const login = org.login
  const method = login?.method ?? 'none'
  return (
    <>
      <PageHead title={tr('companyLogin')} help={tr('companyLoginHelp')} />
      {login && login.recovery > Date.now() / 1000 && (
        <div className="notice">
          <ShieldAlert />
          <span>
            {tr('recoveryOpen')} · {stamp(login.recovery)}
          </span>
        </div>
      )}
      {!login && !org.offline && (
        <div className="notice">
          <ShieldAlert />
          <span>{tr('loginUpgrade')}</span>
        </div>
      )}
      {(method !== 'none' || org.offline) && (
        <Group title={tr('yourLogin')}>
          <Row
            icon={<ShieldCheck />}
            label={method === 'none' ? tr('companyLogin') : names[method]}
            help={login?.until ? tr('signUntil') + ' · ' + stamp(login.until) : undefined}
          >
            <SignIn key={method} run={run} target={{ active: true }} initial={login?.method} />
          </Row>
        </Group>
      )}
      {login && org.access === 'owner' ? (
        <AdminPanel run={run} org={org} />
      ) : (
        login &&
        method === 'none' && (
          <Group>
            <Row icon={<LogIn />} label={tr('inviteOnlyNow')} help={tr('noInviteExpiry')} />
          </Group>
        )
      )}
    </>
  )
}
