import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Check,
  ChevronDown,
  Copy,
  LogIn,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Undo2,
  UserRound
} from 'lucide-react'
import {
  colors,
  installCommands,
  isolated,
  type AccountView,
  type Availability,
  type Limit
} from '../../shared/aiAccounts'
import type { Run, Snapshot } from '../../shared/model'
import { fmt, locale, providerName, tr } from '../i18n'
import { acknowledgeForm, verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { ProviderMark } from '../shell/providerMark'
import { Fold, Group, PageHead, Row, Switch } from './parts'

type Props = { data: Snapshot; run: Run }
type Accounts = NonNullable<Snapshot['ai']>
type Scope = 'thread' | 'folder' | 'global'
export const kindName = (kind: string) => tr(kind === 'default' ? 'aiDefault' : kind)
const scopes = { global: 'aiGlobal', folder: 'aiFolder', thread: 'aiThread' } as const
const nameOf = (a: AccountView) => a.name || tr('aiDefault')
const short = (n: number) =>
  n.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: n < 1000 ? 0 : 1 })

const units = {
  requests: 'callCount',
  tokens: 'tokens',
  primary: 'limitShort',
  secondary: 'limitLong',
  claude: 'limitPlan'
} as const
type LeftStyle = React.CSSProperties & Record<'--left', string>
function limitText(v: Limit) {
  const percent = v.unit === 'claude' || v.unit === 'primary' || v.unit === 'secondary'
  const rest = v.blocked ? 0 : v.remaining
  return {
    name: v.unit === 'http' ? 'HTTP 429' : tr(units[v.unit]),
    left: v.blocked
      ? tr('aiBlocked')
      : tr('aiLeft') + ' ' + (rest == null ? '—' : percent ? Math.round(rest) + '%' : short(rest)),
    share: percent && rest != null ? Math.min(100, rest) : undefined
  }
}
/** What is left of one allowance. Only plans report a share, API keys report a plain number. */
export function LimitLabel({ value: v }: { value: Limit }) {
  const { name, left, share } = limitText(v)
  return (
    <div className="limit" data-low={v.low || v.blocked}>
      <span>{name}</span>
      <b className="tabular">{left}</b>
      {share !== undefined && (
        <i>
          <i style={{ width: share + '%' }} />
        </i>
      )}
      {!!v.reset && (
        <small>
          {tr('aiReset')} {fmt(v.reset)}
        </small>
      )}
    </div>
  )
}
export function AccountAlerts({ data }: Pick<Props, 'data'>) {
  const t = data.t,
    ai = data.ai
  if (!t || !ai || !ai.scoped[t.provider]) return null
  const id = ai.scoped[t.provider].current
  const choices = ai.list.filter((a) => a.provider === t.provider && !a.removed)
  const current = choices.find((a) => a.id === id)
  const running = choices.find((a) => a.id === ai.running)
  const notices = current?.limits.filter((v) => v.blocked || (ai.notify && v.low)) || []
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
            const { name, left, share } = limitText(v)
            return (
              <span
                key={v.unit}
                data-blocked={v.blocked}
                title={name + (v.reset ? ' · ' + tr('aiReset') + ' ' + fmt(v.reset) : '')}
              >
                {share !== undefined && <i style={{ '--left': share + '%' } as LeftStyle} />}
                {left}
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
  const [pending, wait] = useState(false)
  const [state, setState] = useState<Availability>()
  const card = useRef<HTMLElement>(null)
  const { provider, id } = a
  const cli = provider === 'claude' || provider === 'codex' ? provider : undefined
  const manage = (mode: 'remove' | 'erase' | 'restore') =>
    run('aiAccount', { change: { action: 'manage', id, mode } })
  async function check(signIn = false) {
    if (!cli) return
    wait(true)
    try {
      if (signIn) await run('aiAccount', { change: { action: 'login', provider, id } })
      setState((await run('checkAI', { provider: cli, id })) ?? 'unknownAI')
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    if (fresh) card.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    if (fresh || current) void check()
  }, [])
  const leave = async (mode: 'remove' | 'erase') => {
    const label = tr(mode === 'erase' ? 'aiErase' : 'aiDetach')
    const text = nameOf(a) + ' · ' + tr(mode === 'erase' ? 'aiWipe' : 'aiKeep')
    if (await verify(text, true, label, tr('cancelChoice'), mode === 'erase')) await manage(mode)
  }
  const total = (n: number | null, money = false) =>
    n == null
      ? '—'
      : money
        ? n.toLocaleString(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
        : short(n)
  return (
    <article
      ref={card}
      className="accountCard"
      data-current={current}
      data-fresh={fresh}
      style={{ '--tint': a.color }}
    >
      <header>
        <span className="tintAvatar" aria-hidden="true">
          {id === 'default' ? <UserRound /> : [...nameOf(a)][0].toUpperCase()}
        </span>
        <div>
          <b>{nameOf(a)}</b>
          <small>
            {id !== 'default' && tr(a.kind)}
            {id !== 'default' && (cli || !a.allowed) && ' · '}
            {!a.allowed
              ? tr('policyError')
              : cli && (
                  <span role="status" className="readiness" data-state={pending ? 'busy' : state}>
                    {pending ? tr('loading') : tr(state ?? 'notChecked')}
                  </span>
                )}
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
        <button
          className="iconButton"
          title={tr('more')}
          aria-haspopup="menu"
          onClick={(e) =>
            openMenu(e, [
              cli && { label: tr('check'), icon: <RefreshCw />, disabled: pending, run: () => void check() },
              provider === 'codex' && {
                label: tr('aiLeft') + ' · ' + tr('refresh'),
                icon: <RefreshCw />,
                run: () => void run('aiAccount', { change: { action: 'quota', provider, id } })
              },
              cli && {
                label: tr('aiLogin'),
                icon: <LogIn />,
                disabled: pending,
                run: () => void check(true)
              },
              '-',
              id !== 'default' && { label: tr('aiDetach'), run: () => void leave('remove') },
              id !== 'default' && { label: tr('aiErase'), danger: true, run: () => void leave('erase') }
            ])
          }
        >
          <MoreHorizontal />
        </button>
      </header>
      {cli && !pending && state === 'loginAI' && (
        <p className="nextStep">
          <span>{tr('loginHelp')}</span>
          <button className="primary" data-id="loginAccount" onClick={() => check(true)}>
            <LogIn />
            {tr('aiLogin')}
          </button>
        </p>
      )}
      {cli && !pending && (state === 'missingAI' || state === 'oldAI') && (
        <p className="nextStep">
          <code>{installCommands[cli]}</code>
          <button onClick={() => run('copy', { code: installCommands[cli] })}>
            <Copy />
            {tr('copy')}
          </button>
        </p>
      )}
      <dl className="usage">
        {a.totals.map((v, i) => (
          <div key={i} data-empty={!v.calls}>
            <dt>{tr(['aiToday', 'aiWeek', 'aiMonth'][i])}</dt>
            <dd>
              <b className="tabular">{short(v.calls)}</b> {tr('callCount')}
            </dd>
            <small className="tabular">
              {total(v.tokens)} {tr('tokens')} · {total(v.cost, true)}
            </small>
          </div>
        ))}
      </dl>
      {a.limits.length > 0 && (
        <div className="limits">
          {a.limits.map((v) => (
            <LimitLabel value={v} key={v.unit} />
          ))}
          {!!a.seen && (
            <small>
              {tr('lastChecked')} {fmt(a.seen)}
            </small>
          )}
        </div>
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
    if (!id) return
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
