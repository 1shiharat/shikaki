import { providers as botProviders } from '../../core/bots/bot'
import { displayModel, pickerModels } from '../../shared/modelChoices'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Lock, Search, X } from 'lucide-react'
import { ProviderMark } from '../shell/providerMark'
import { AccountAlerts, LimitLabel } from '../settings/aiAccounts'
import { ModeChip, TraitRows } from './traits'
import type { Thread, Snapshot, Run } from '../../shared/model'
import { tr, providerName } from '../i18n'

type Selection = Pick<Thread, 'provider' | 'model' | 'effort'>
function label({ provider, model }: Pick<Selection, 'provider' | 'model'>) {
  if (provider === 'offline') return 'Qwen2.5 Coder'
  return model ? displayModel(provider, model) : providerName(provider)
}
/** The efforts a model knows. What the agent told about this one counts more than what is usual. */
function levels(s: Snapshot, p: string, model: string) {
  const values = (s.efforts[model ? p + ':' + model : p] ?? s.efforts[p])?.filter((x) => /^[a-z]+$/.test(x))
  return values
    ? values.length
      ? ['', ...new Set(values)]
      : []
    : ['codex', 'claude', 'OpenAI', 'OpenRouter', 'Azure OpenAI', 'xAI', 'OpenAI compatible', 'ACP'].includes(
          p
        )
      ? ['', 'low', 'medium', 'high', 'xhigh']
      : []
}
type Props = {
  manageAccounts: (provider: string) => void
  snapshot: Snapshot
  thread: Thread
  busy: boolean
  run: Run
}
/** These cost a lot more than the others, so they say why. */
const costly: Record<string, string> = {
  max: 'effortMax',
  ultra: 'effortUltra',
  ultracode: 'effortUltracode',
  persistent: 'effortPersistent'
}
function Picker({
  manageAccounts,
  snapshot: s,
  thread,
  run,
  anchor,
  close
}: Props & { anchor: HTMLButtonElement; close: () => void }) {
  const current = s.pendingModel ?? thread
  const [tab, setTab] = useState(current.provider)
  const [query, search] = useState('')
  const [custom, write] = useState('')
  const [overview, show] = useState(false)
  const [previous, remember] = useState<Selection>()
  const menu = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLInputElement>(null)
  const q = query.trim().toLowerCase()
  // A bot needs the tools of Shikaki, and only some agents can use them.
  const providers = thread.bot ? s.providers.filter((x) => botProviders.some((y) => x === y)) : s.providers
  const api = (p: string) => Object.hasOwn(s.apis, p)
  const fixed = (p: string) => p.startsWith('@') || ['local', 'offline'].includes(p)
  const account = (p: string) => s.ai?.list.find((a) => a.provider === p && a.id === s.ai?.scoped[p]?.current)
  const policy = s.org?.policy
  const rows = providers.flatMap((provider) => {
    if (!q && provider !== tab) return []
    const models = fixed(provider)
      ? ['']
      : [
          ...(api(provider) ? [] : ['']),
          ...(current.provider === provider && current.model ? [current.model] : []),
          ...pickerModels(s, provider)
        ]
    return [...new Set(models)]
      .filter((m) => m.length <= 200)
      .map((model) => {
        const title = model || fixed(provider) ? label({ provider, model }) : tr('auto')
        const key = [provider, providerName(provider), title, model].join(' ').toLowerCase()
        const id = provider === 'offline' ? s.offlineModel : model || 'default'
        const blocked = !!(
          (policy?.providers?.length && !policy.providers.includes(provider)) ||
          (policy?.models?.length && !policy.models.includes(id || ''))
        )
        return { provider, model, title, key, blocked }
      })
      .filter((x) => !q || q.split(/\s+/).every((part) => x.key.includes(part)))
  })
  const steps = levels(s, current.provider, current.model)
  function select(
    provider: string,
    model: string,
    effort = provider === current.provider && levels(s, provider, model).includes(current.effort)
      ? current.effort
      : ''
  ) {
    if (provider !== current.provider)
      remember((old) => old ?? { provider: thread.provider, model: thread.model, effort: thread.effort })
    setTab(provider)
    search('')
    write('')
    void run('provider', { sid: thread.id, provider, model, effort })
  }
  useLayoutEffect(() => {
    const el = menu.current!
    const position = () => {
      const r = anchor.getBoundingClientRect()
      el.style.right = Math.max(8, Math.min(innerWidth - r.right, innerWidth - el.offsetWidth - 8)) + 'px'
      el.style.bottom = innerHeight - r.top + 8 + 'px'
      el.style.maxHeight = Math.min(560, r.top - 16) + 'px'
    }
    position()
    const resize = new ResizeObserver(position)
    resize.observe(anchor)
    window.addEventListener('resize', position)
    function outside(e: Event) {
      if (!el.contains(e.target as Node) && !anchor.contains(e.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', position)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [anchor])
  useEffect(() => {
    if (!overview) box.current?.focus()
    else menu.current?.querySelector('button')?.focus()
  }, [overview])
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [tab, q])
  const active = rows.some((c) => c.provider === current.provider && c.model === current.model)
  const choices = s.ai?.list.filter((a) => a.provider === tab && !a.removed) || []
  return createPortal(
    <div
      className="modelPicker"
      role="dialog"
      aria-label={tr('pickModel')}
      ref={menu}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          if (overview) show(false)
          else if (query) search('')
          else {
            close()
            anchor.focus()
          }
        }
      }}
    >
      {overview ? (
        <div className="pickAccounts">
          <button onClick={() => show(false)}>← {tr('back')}</button>
          <strong>
            {tr('aiAccounts')} · {providerName(tab)}
          </strong>
          <button
            onClick={() => {
              close()
              manageAccounts(tab)
            }}
          >
            {tr('settings')} · {tr('aiAccounts')}
          </button>
          <select
            data-id="currentAccount"
            aria-label={tr('aiAccounts')}
            value={s.ai?.scoped[tab]?.current || ''}
            onChange={(e) =>
              run('aiAccount', {
                change: {
                  action: 'select',
                  provider: tab,
                  sid: thread.id,
                  scope: 'thread',
                  id: e.target.value || null
                }
              })
            }
          >
            {choices.map((a) => (
              <option key={a.id} value={a.id} disabled={!a.allowed}>
                {a.name || tr('aiDefault')}
              </option>
            ))}
            <option value="">{tr('aiInherit')}</option>
          </select>
          {choices.map((a) => (
            <section key={a.id} style={{ borderLeft: '3px solid ' + a.color }}>
              <b>{a.name || tr('aiDefault')}</b> · {tr('aiToday')} {a.totals[0]?.calls ?? 0} {tr('callCount')}
              {a.limits.map((v, i) => (
                <LimitLabel value={v} key={i} />
              ))}
              {!a.allowed && <p>{tr('policyError')}</p>}
            </section>
          ))}
        </div>
      ) : (
        <>
          <div className="row pickHead">
            <Search />
            <input
              ref={box}
              className="grow"
              aria-label={tr('pickModel')}
              placeholder={tr('pickModel') + '…'}
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'ArrowDown')
                  list.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus()
                if (e.key === 'Enter')
                  list.current?.querySelector<HTMLButtonElement>('button:enabled')?.click()
              }}
            />
            {query && (
              <button
                title={tr('reset')}
                onClick={() => {
                  search('')
                  box.current?.focus()
                }}
              >
                <X />
              </button>
            )}
            {!!choices.length && (
              <button data-id="pickAccounts" onClick={() => show(true)}>
                {tr('accountLimits')}
              </button>
            )}
          </div>
          <div className="pickGrid">
            <div className="pickRail" role="group" aria-label={tr('provider')}>
              {providers.map((p) => (
                <button
                  key={p}
                  title={providerName(p)}
                  aria-label={providerName(p)}
                  aria-pressed={!q && tab === p}
                  data-route={p}
                  ref={(el) => {
                    if (el && tab === p && !q) el.scrollIntoView({ block: 'nearest' })
                  }}
                  onClick={() => {
                    setTab(p)
                    search('')
                    write('')
                  }}
                >
                  <ProviderMark name={p} />
                </button>
              ))}
            </div>
            <div className="pickBody">
              <div
                className="pickList"
                ref={list}
                onKeyDown={(e) => {
                  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
                  e.preventDefault()
                  const items = Array.from(
                    e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')
                  )
                  const i = items.indexOf(document.activeElement as HTMLButtonElement)
                  items[
                    e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? items.length - 1
                        : (i + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
                  ]?.focus()
                }}
              >
                <div className="row">
                  <b className="grow">{q ? tr('all') : providerName(tab)}</b>
                  <small>
                    {q
                      ? rows.length
                      : api(tab)
                        ? 'API'
                        : tab.startsWith('@')
                          ? tr('plugins')
                          : tr('deviceHere')}
                  </small>
                </div>
                {!rows.length && <p>{tr('empty')}</p>}
                {rows.map((c) => {
                  const chosen = c.provider === current.provider && c.model === current.model
                  return (
                    <button
                      key={JSON.stringify([c.provider, c.model])}
                      data-model={c.model}
                      data-owner={c.provider}
                      title={c.blocked ? tr('policyError') : c.model || c.title}
                      aria-pressed={chosen}
                      disabled={c.blocked}
                      onClick={() => select(c.provider, c.model)}
                    >
                      <span className="grow clip">{c.title}</span>
                      {q && <small>{providerName(c.provider)}</small>}
                      {account(c.provider)?.kind === 'personal' && (
                        <small className="pickBadge">{tr('personal')}</small>
                      )}
                      {c.blocked ? <Lock /> : chosen && <Check />}
                    </button>
                  )
                })}
              </div>
              {!q && !fixed(tab) && (
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (custom.trim()) select(tab, custom.trim())
                  }}
                >
                  <input
                    className="grow"
                    aria-label={tr('customModel')}
                    placeholder={tr('customModel')}
                    maxLength={200}
                    value={custom}
                    onChange={(e) => write(e.target.value)}
                  />
                  <button disabled={!custom.trim()}>{tr('save')}</button>
                </form>
              )}
            </div>
          </div>
          {active && steps.length > 1 && (
            <label className="row pickLevel">
              {tr('effort')} · {tr(current.effort || 'auto')}
              <input
                type="range"
                min="0"
                max={steps.length - 1}
                aria-label={tr('effort')}
                aria-valuetext={tr(current.effort || 'auto')}
                value={Math.max(0, steps.indexOf(current.effort))}
                style={{
                  '--at': (Math.max(0, steps.indexOf(current.effort)) / (steps.length - 1)) * 100 + '%'
                }}
                onChange={(e) => select(current.provider, current.model, steps[Number(e.target.value)])}
              />
            </label>
          )}
          {active && costly[current.effort] && <p className="pickNote">{tr(costly[current.effort])}</p>}
          {!s.pendingModel && <TraitRows {...{ snapshot: s, thread, run }} />}
          <div className="row pickFoot" role="status">
            <span className="grow clip">
              {s.pendingModel && tr('pendingChoice') + ' · '}
              {[...new Set([providerName(current.provider), label(current)])].join(' · ')}
            </span>
            {(previous || s.pendingModel) && (
              <button
                data-id="undoModel"
                onClick={() => {
                  const p = s.pendingModel ? thread : previous!
                  select(p.provider, p.model, p.effort)
                  remember(undefined)
                }}
              >
                {tr('cancelChoice')}
              </button>
            )}
          </div>
        </>
      )}
    </div>,
    document.body
  )
}

export function ModelBar(props: Props) {
  const { thread, snapshot, run } = props
  const [open, toggle] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const account = snapshot.ai?.list.find(
    (a) => a.provider === thread.provider && a.id === snapshot.ai?.scoped[thread.provider]?.current
  )
  const profile = snapshot.plugins.find((p) => '@' + p.name === thread.provider)?.provider
  return (
    <div className="identity">
      <button
        ref={anchor}
        className="modelChip"
        data-id="modelPicker"
        data-model-provider={thread.provider}
        title={[providerName(thread.provider), thread.model, account?.name, tr(thread.effort || 'auto')]
          .filter(Boolean)
          .join(' · ')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <ProviderMark name={thread.provider} />
        <span className="clip">
          {typeof profile === 'object' && profile
            ? profile.model
            : label(thread).replace(/^Claude (?!Code)/, '')}
        </span>
        {account?.name && <small className="pickBadge clip">{account.name}</small>}
        {thread.effort && <small>{tr(thread.effort)}</small>}
        {snapshot.pendingModel && <span className="clip">→ {label(snapshot.pendingModel)}</span>}
        <ChevronDown />
      </button>
      {open && anchor.current && <Picker {...props} anchor={anchor.current} close={() => toggle(false)} />}
      <AccountAlerts data={snapshot} />
      <ModeChip {...{ snapshot, thread, run }} />
    </div>
  )
}
