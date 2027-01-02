import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, Copy, Gauge, LogIn, MoreHorizontal, Plus, RefreshCw, Undo2 } from 'lucide-react'
import { colors, installCommands, isolated, usable, type AccountView } from '../../shared/aiAccounts'
import { commands } from '../../shared/catalog'
import type { Run, Snapshot } from '../../shared/model'
import { providerName, tr } from '../i18n'
import { acknowledgeForm, verify } from '../shell/controls'
import { openMenu, type MenuItem } from '../shell/menu'
import { ProviderMark } from '../shell/providerMark'
import { askLeft, checkedAt, limitLine, Limits, limitText, money, useLeft, warnings } from './limits'
import { Fold, Group, PageHead, Row, Switch } from './parts'
import { SignInSteps, Step, useSignIn } from './signIn'

type Props = { data: Snapshot; run: Run }
type Accounts = NonNullable<Snapshot['ai']>
type Scope = 'thread' | 'folder' | 'global'
export const kindName = (kind: string) => tr(kind === 'default' ? 'aiDefault' : kind)
const scopes = { global: 'aiGlobal', folder: 'aiFolder', thread: 'aiThread' } as const
const nameOf = (a: AccountView) => a.name || tr('aiDefault')
type LeftStyle = React.CSSProperties & Record<'--left', string>
export function AccountAlerts({ data }: Pick<Props, 'data'>) {
  const t = data.t,
    ai = data.ai
  if (!t || !ai || !ai.scoped[t.provider]) return null
  const id = ai.scoped[t.provider].current
  const choices = ai.list.filter((a) => a.provider === t.provider && !a.removed)
  const current = choices.find((a) => a.id === id)
  const running = choices.find((a) => a.id === ai.running)
  const notices = warnings(current?.limits ?? [], t.model, ai.notify)
  return (
    <>
      {running && running.id !== id && (
        <small>
          {tr('running')} · {nameOf(running)} · {tr('aiNext')}
        </small>
      )}
      {!current?.allowed ? (
        <small role="alert">{tr('policyError')}</small>
      ) : (
        ai.changed && data.messages.length > 0 && <small role="status">{tr('aiTransfer')}</small>
      )}
      {notices.length > 0 && (
        <div role="alert" className="ai-alert">
          {notices.map((v) => {
            const { left, share, note } = limitText(v)
            return (
              <span key={v.id ?? v.unit} data-blocked={v.blocked} title={limitLine(v)}>
                {share !== undefined && <i style={{ '--left': share + '%' } as LeftStyle} />}
                {v.blocked ? note : left}
              </span>
            )
          })}
        </div>
      )}
    </>
  )
}
function Card({
  a,
  run,
  current,
  select,
  scope,
  fresh
}: {
  a: AccountView
  run: Run
  current: boolean
  select: () => void
  scope: string
  /** Just added, so the next thing to do is signing in. */
  fresh: boolean
}) {
  const { provider, id } = a
  const cli = Object.hasOwn(commands, provider) ? provider : undefined
  const install = Object.hasOwn(installCommands, provider) ? installCommands[provider] : undefined
  const entry = useSignIn(a, cli, run)
  const { state, pending, login, home, check, signIn } = entry
  const manage = (mode: 'remove' | 'erase' | 'restore') =>
    run('aiAccount', { change: { action: 'manage', id, mode } })
  useEffect(() => {
    if (fresh) home.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    if ((fresh || current) && !login) void check()
  }, [])
  // A new login says anew what is left.
  useLeft([a], run, state !== 'loginAI' && !pending)
  const leave = async (mode: 'remove' | 'erase') => {
    const label = tr(mode === 'erase' ? 'aiErase' : 'aiDetach')
    const text = nameOf(a) + ' · ' + tr(mode === 'erase' ? 'aiWipe' : 'aiKeep')
    if (await verify(text, true, label, tr('cancelChoice'), mode === 'erase')) await manage(mode)
  }
  const items: (MenuItem | false | undefined)[] = [
    !!cli && {
      label: tr('check'),
      icon: <RefreshCw />,
      disabled: pending || !!login,
      run: () => void check()
    },
    a.tells === 'ask' && {
      label: tr('updateLimits'),
      icon: <Gauge />,
      disabled: a.asking || !!login,
      run: () => void askLeft(a, run)
    },
    !!a.command &&
      a.permitted && {
        label: tr(!isolated.includes(provider) ? 'signInTab' : state === 'readyAI' ? 'aiRelogin' : 'aiLogin'),
        icon: <LogIn />,
        // A menu keeps what was true when it opened. Signing in looks for itself first, so it need not wait.
        disabled: !!login,
        run: () => void signIn()
      },
    ...(id === 'default'
      ? []
      : [
          '-' as const,
          { label: tr('aiDetach'), run: () => void leave('remove') },
          { label: tr('aiErase'), danger: true, run: () => void leave('erase') }
        ])
  ]
  const installs = !!install && (state === 'missingAI' || state === 'oldAI')
  // What to do next already says it there.
  const step =
    !!login ||
    pending ||
    (a.permitted && (installs || (!!a.command && (state === 'loginAI' || state === 'unknownAI'))))
  const counts = a.totals.map((v) => v.calls)
  const cost = a.totals[2]?.cost
  const told = [
    ...counts.flatMap((n, i) =>
      n ? [tr(['aiToday', 'aiWeek', 'aiMonth'][i]) + ' ' + tr('callTimes').replace('{n}', String(n))] : []
    ),
    ...(cost ? [money(cost)] : [])
  ].join(' · ')
  return (
    <article
      ref={home}
      tabIndex={-1}
      onKeyDown={entry.onKeyDown}
      className="accountCard"
      data-current={current}
      data-fresh={fresh}
      style={{ '--tint': a.color }}
    >
      <header>
        <span className="tintAvatar" aria-hidden="true" data-usual={id === 'default'}>
          {id === 'default' ? <ProviderMark name={provider} /> : [...nameOf(a)][0].toUpperCase()}
        </span>
        <div>
          <b>{nameOf(a)}</b>
          <small>
            {id !== 'default' && tr(a.kind) + ' · '}
            {!a.allowed ? (
              tr('policyError')
            ) : cli ? (
              <span role="status" className="readiness" data-state={login || pending ? 'busy' : state}>
                {tr(
                  login?.step === 'open'
                    ? 'loginWaiting'
                    : login || pending
                      ? 'trying'
                      : (state ?? 'notChecked')
                )}
              </span>
            ) : (
              tr('apiKey')
            )}
            {a.allowed && a.plan && state !== 'loginAI' && ' · ' + a.plan}
            {a.version && !isolated.includes(provider) && ' · ' + a.version}
          </small>
        </div>
        {current ? (
          <span className="inUse">
            <Check />
            {tr(scope)}
          </span>
        ) : (
          a.allowed && (
            <button data-id="useAccount" title={tr(scope)} onClick={select}>
              {tr('useAccount')}
            </button>
          )
        )}
        {items.some(Boolean) && (
          <button
            ref={entry.back}
            className="iconButton"
            title={tr('more')}
            aria-haspopup="menu"
            onClick={(e) => openMenu(e, items)}
          >
            <MoreHorizontal />
          </button>
        )}
      </header>
      <SignInSteps {...{ entry, run }} />
      {isolated.includes(provider) && !login && !pending && a.permitted && state === 'loginAI' && (
        <Step entry={entry}>
          <span>{tr('loginHelp')}</span>
          <button className="primary" data-id="loginAccount" data-next onClick={signIn}>
            <LogIn />
            {tr('aiLogin')}
          </button>
        </Step>
      )}
      {installs && !login && !pending && a.permitted && (
        <Step entry={entry}>
          <code>{install}</code>
          <button data-next onClick={() => run('copy', { code: install })}>
            <Copy />
            {tr('copy')}
          </button>
        </Step>
      )}
      {a.allowed && (!a.state || usable(a.state) || a.limits.length > 0 || !step) && (
        <Limits {...{ a, run }} fix={step ? undefined : { label: tr('checkAgain'), run: check }} />
      )}
      {(told || !!a.seen) && (
        <footer>
          <small className="tabular">{told}</small>
          {!!a.seen && <small className="tabular">{checkedAt(a.seen)}</small>}
          {a.tells === 'ask' && (
            <button
              className="iconButton"
              data-id="updateLimits"
              title={tr('updateLimits')}
              aria-disabled={a.asking}
              data-busy={a.asking}
              onClick={() => !a.asking && askLeft(a, run)}
            >
              <RefreshCw />
            </button>
          )}
        </footer>
      )}
    </article>
  )
}
function AddAccount({
  provider,
  url,
  run,
  added
}: {
  provider: string
  /** Only accounts for an API need a key. */
  url?: string
  run: Run
  added: (id: string) => void
}) {
  const [open, toggle] = useState(false)
  const [saving, setSaving] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (open) form.current?.querySelector('input')?.focus({ preventScroll: true })
  }, [open])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fields = new FormData(form)
    const saved = acknowledgeForm(form)
    setSaving(true)
    const id = await run('aiAccount', {
      change: {
        action: 'add',
        provider,
        name: String(fields.get('label')),
        color: colors[Number(fields.get('color'))],
        kind: fields.get('kind') === 'work' ? 'work' : 'personal',
        key: url === undefined ? undefined : String(fields.get('key'))
      }
    })
    setSaving(false)
    if (typeof id !== 'string') return
    saved()
    form.reset()
    toggle(false)
    added(id)
  }
  async function cancel() {
    const dirty = !!form.current?.querySelector('[data-unsent]')
    if (dirty && !(await verify(tr('discard'), true, tr('discardEdits'), tr('cancelChoice'), true))) return
    for (const field of form.current?.querySelectorAll<HTMLElement>('[data-unsent]') ?? [])
      delete field.dataset.unsent
    form.current?.reset()
    toggle(false)
  }
  return (
    <div className="addCard" data-open={open}>
      {!open && (
        <button data-id="addAccount" onClick={() => toggle(true)}>
          <Plus />
          {tr('addAccount')}
        </button>
      )}
      <Fold open={open}>
        <form
          ref={form}
          data-id="registerAI"
          onSubmit={submit}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
            e.preventDefault()
            e.stopPropagation()
            void cancel()
          }}
        >
          <label>
            {tr('profileLabel')}
            <input name="label" required maxLength={60} placeholder={tr('accountExample')} />
          </label>
          <div className="formPair">
            <div role="radiogroup" className="segments" aria-label={tr('accountUse')}>
              {(['work', 'personal'] as const).map((kind, i) => (
                <label key={kind}>
                  <input type="radio" name="kind" value={kind} defaultChecked={!i} />
                  {tr(kind)}
                </label>
              ))}
            </div>
            <div className="swatches" role="radiogroup" aria-label={tr('accent')}>
              {colors.map((color, i) => (
                <label key={color} style={{ '--tint': color }}>
                  <input type="radio" name="color" aria-label={color} value={i} defaultChecked={!i} />
                  <Check aria-hidden="true" />
                </label>
              ))}
            </div>
          </div>
          {url !== undefined && (
            <label>
              {tr('apiKey')}
              <input type="password" autoComplete="off" name="key" required />
              <small>{url}</small>
            </label>
          )}
          <footer>
            {provider === 'claude' && <small>claude.ai · Claude Code ≥ 2.1.354</small>}
            {provider === 'codex' && <small>Codex CLI ≥ 0.153.3</small>}
            <button type="button" onClick={cancel}>
              {tr('cancelChoice')}
            </button>
            <button className="primary" disabled={saving}>
              {tr(saving ? 'loading' : 'addAccount')}
            </button>
          </footer>
        </form>
      </Fold>
    </div>
  )
}
/** The common ones stay visible, everything else that keeps totals is one menu away. */
function ProviderChips({
  data,
  ai,
  value,
  change
}: {
  data: Snapshot
  ai: Accounts
  value: string
  change: (provider: string) => void
}) {
  const all = Object.keys(ai.scoped)
  const used = ai.list.filter((a) => a.id !== 'default' || a.totals[2]?.calls).map((a) => a.provider)
  const shown = [...new Set([...isolated, ...data.configured, ...data.detected, ...used, value])]
    .filter((p) => all.includes(p))
    .slice(0, 8)
  if (!shown.includes(value)) shown.push(value)
  const rest = all.filter((p) => !shown.includes(p))
  return (
    <div className="chips providerChips" role="radiogroup" aria-label="AI" data-id="accountProvider">
      {shown.map((p) => (
        <button
          key={p}
          role="radio"
          aria-checked={p === value}
          data-provider={p}
          onClick={() => p !== value && change(p)}
        >
          <ProviderMark name={p} />
          {providerName(p)}
        </button>
      ))}
      {rest.length > 0 && (
        <button
          aria-haspopup="menu"
          onClick={(e) =>
            openMenu(
              e,
              rest.map((p) => ({
                label: providerName(p),
                icon: <ProviderMark name={p} />,
                run: () => change(p)
              }))
            )
          }
        >
          {tr('otherAI')}
          <ChevronDown />
        </button>
      )}
    </div>
  )
}
export function AiAccounts({ data, run, initial }: Props & { initial?: string }) {
  const ai = data.ai,
    t = data.t
  const [provider, setProvider] = useState(
    initial && ai?.scoped[initial] ? initial : t && ai?.scoped[t.provider] ? t.provider : 'claude'
  )
  const [added, setAdded] = useState('')
  const page = useRef<HTMLDivElement>(null)
  if (!ai) return <p className="blank">{tr('loading')}</p>
  const sid = t?.id,
    chosen = ai.scoped[provider],
    api = Object.hasOwn(data.apis, provider)
  const rows = ai.list.filter((a) => a.provider === provider)
  const listed = rows.filter((a) => !a.removed)
  const removed = rows.filter((a) => a.removed)
  const choose = (scope: Scope, id: string) => {
    if (sid) return run('aiAccount', { change: { action: 'select', provider, scope, sid, id: id || null } })
    if (scope === 'global' && id) return run('aiAccount', { change: { action: 'default', provider, id } })
  }
  const change = async (next: string) => {
    if (
      page.current?.querySelector('form [data-unsent]') &&
      !(await verify(tr('discard'), true, tr('discardEdits'), tr('cancelChoice'), true))
    )
      return
    setProvider(next)
    setAdded('')
  }
  return (
    <div className="sheet" ref={page}>
      <PageHead title={tr('aiAccounts')} help={tr('accountsHelp')} />
      <ProviderChips {...{ data, ai, change }} value={provider} />
      <div className="accountList" key={provider}>
        {listed.map((a) => (
          <Card
            key={a.id}
            a={a}
            run={run}
            current={a.id === chosen?.current}
            fresh={a.id === added}
            scope={sid ? 'aiThread' : 'aiGlobal'}
            select={() => void choose(sid ? 'thread' : 'global', a.id)}
          />
        ))}
        {api || isolated.includes(provider) ? (
          <AddAccount
            provider={provider}
            url={api ? data.apis[provider] : undefined}
            run={run}
            added={setAdded}
          />
        ) : (
          <p className="footnote">{tr('aiSingle')}</p>
        )}
      </div>
      {removed.length > 0 && (
        <Group title={tr('removedAccounts')}>
          {removed.map((a) => (
            <Row
              key={a.id}
              label={nameOf(a)}
              help={tr(a.kind)}
              icon={<span className="tintAvatar" style={{ '--tint': a.color }} />}
            >
              <button
                onClick={() => run('aiAccount', { change: { action: 'manage', id: a.id, mode: 'restore' } })}
              >
                <Undo2 />
                {tr('restore')}
              </button>
              <button
                className="dangerText"
                onClick={async () => {
                  const text = nameOf(a) + ' · ' + tr('aiWipe')
                  if (await verify(text, true, tr('aiErase'), tr('cancelChoice'), true))
                    await run('aiAccount', { change: { action: 'manage', id: a.id, mode: 'erase' } })
                }}
              >
                {tr('aiErase')}
              </button>
            </Row>
          ))}
        </Group>
      )}
      <Group title={tr('whichAccount')} help={tr('aiNext')}>
        {(Object.keys(scopes) as Scope[]).map((scope) =>
          scope === 'global' || sid ? (
            <Row key={scope} label={tr(scopes[scope])} control>
              <select
                data-scope={scope}
                value={chosen?.[scope] || ''}
                onChange={(e) => choose(scope, e.target.value)}
              >
                {scope !== 'global' && <option value="">{tr('aiInherit')}</option>}
                {chosen?.[scope] && !listed.some((a) => a.id === chosen[scope]) && (
                  <option disabled value={chosen[scope]}>
                    —
                  </option>
                )}
                {listed.map((a) => (
                  <option key={a.id} value={a.id} disabled={!a.allowed}>
                    {nameOf(a)}
                  </option>
                ))}
              </select>
            </Row>
          ) : null
        )}
        {sid !== undefined && (
          <Switch
            label={tr('aiWork')}
            help={tr(ai.inherited ? 'aiWorkInherited' : 'aiWorkHelp')}
            disabled={ai.inherited}
            checked={ai.work || ai.inherited}
            change={(enabled) => run('aiAccount', { change: { action: 'work', sid, enabled } })}
          />
        )}
        <Switch
          label={tr('aiLow')}
          checked={ai.notify}
          change={(enabled) => run('aiAccount', { change: { action: 'notify', enabled } })}
        />
      </Group>
      <p className="footnote">{tr('aiTerms')}</p>
    </div>
  )
}
