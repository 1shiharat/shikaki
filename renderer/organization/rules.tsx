import { useState } from 'react'
import { Building2, Plus, Scale, Trash2 } from 'lucide-react'
import type { Rules as RuleSet } from '../../core/policy/rules'
import { kinds } from '../../shared/aiAccounts'
import type { Payload } from '../../shared/ipc'
import type { Snapshot } from '../../shared/model'
import { defaults } from '../../shared/modelChoices'
import { tr } from '../i18n'
import { kindName } from '../settings/aiAccounts'
import { Choices } from '../settings/modelChoices'
import { Group, PageHead, Row, Switch } from '../settings/parts'
import { useUnsaved } from '../shell/controls'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { abilities, money, useDirectory, type OrgProps } from './data'
import { Fund, Rules as Summary } from './overview'

type Policy = Payload<'policy'>['policy']
type Price = { name: string; input: string; output: string }
const priceRows = (prices: Policy['prices']): Price[] =>
  Object.entries(prices).map(([name, [input, output]]) => ({
    name,
    input: String(input),
    output: String(output)
  }))
const number = (text: string) => (text.trim() === '' ? NaN : Number(text))
const good = (x: Price) => !!x.name.trim() && number(x.input) >= 0 && number(x.output) >= 0

export function RulesPage(props: OrgProps & { catalog: Snapshot; annotate: (text: string) => void }) {
  const { can } = abilities(props.org)
  return can('govern') ? (
    // A policy changed by somebody else replaces the form, except for edits that are not saved yet.
    <Form key={JSON.stringify(props.org.policy)} {...props} />
  ) : (
    <>
      <PageHead title={tr('policy')} help={tr('policyRead')} />
      <Summary {...props} />
    </>
  )
}
function Form({ org, run, catalog }: OrgProps & { catalog: Snapshot }) {
  const { gateway, can } = abilities(org)
  const [draft, set] = useState<Policy>(org.policy)
  const [prices, setPrices] = useState(() => priceRows(org.policy.prices))
  const [minimum, setMinimum] = useState(org.minimum)
  const [version, reset] = useState(0)
  const [busy, wait] = useState(false)
  const [window, open] = useState<{ kind: 'fund'; unit?: string } | { kind: 'unit' }>()
  const change = (part: Partial<Policy>) => set((old) => ({ ...old, ...part }))
  const value: Policy = {
    ...draft,
    prices: Object.fromEntries(
      prices.filter(good).map((x) => [x.name.trim(), [number(x.input), number(x.output)]])
    )
  }
  const kept = (p: Policy) => JSON.stringify(Object.entries(p).sort(([a], [b]) => a.localeCompare(b)))
  const badPrice = prices.some((x) => !good(x))
  const wrongLimit = value.budget > 0 && value.warning > value.budget
  const changed =
    kept(value) !== kept(org.policy) || badPrice || prices.length !== priceRows(org.policy.prices).length
  const tighter = minimum !== org.minimum
  useUnsaved(changed || tighter)
  const amount = (key: 'budget' | 'warning' | 'days') => (
    <span className="unitField">
      {key !== 'days' && <span>$</span>}
      <input
        type="number"
        name={key}
        data-autosave
        min={key === 'days' ? 1 : 0}
        step={key === 'days' ? 1 : 'any'}
        placeholder={tr('noLimits')}
        value={draft[key] || ''}
        onChange={(e) => change({ [key]: Math.max(0, Number(e.target.value) || 0) })}
      />
      {key === 'days' && <span>{tr('daysUnit')}</span>}
    </span>
  )
  async function save() {
    wait(true)
    if (changed) await run('policy', { policy: { ...value, days: value.days || 90 } })
    if (tighter) await run('privacy', { minimum })
    wait(false)
  }
  return (
    <>
      <PageHead title={tr('policy')} help={tr('policyHelp')} />
      <Group title={tr('allowedAI')} help={tr('allowedAIHelp')} plain>
        <div className="pickPair" key={version}>
          <Choices
            policy
            title={tr('providers')}
            name="providers"
            initial={org.policy.providers}
            candidates={catalog.providers}
            change={(providers) => change({ providers })}
          />
          <Choices
            policy
            title={tr('models')}
            name="models"
            initial={org.policy.models}
            candidates={[
              'default',
              ...Object.values(catalog.models).flat(),
              ...Object.values(defaults).flat(),
              ...Object.values(catalog.recentModels).flat()
            ]}
            change={(models) => change({ models })}
          />
        </div>
      </Group>
      <Group title={tr('whatIsAllowed')}>
        <Row label={tr('aiAllowed')} help={tr('aiAllowedHelp')}>
          <div className="chips" role="group" aria-label={tr('aiAllowed')}>
            {kinds.map((k) => {
              const list = draft.accountKinds ?? []
              return (
                <button
                  key={k}
                  aria-pressed={list.includes(k)}
                  onClick={() =>
                    change({ accountKinds: list.includes(k) ? list.filter((x) => x !== k) : [...list, k] })
                  }
                >
                  {kindName(k)}
                </button>
              )
            })}
          </div>
        </Row>
        {(['schedule', 'plugins', 'content'] as const).map((k) => (
          <Switch
            key={k}
            id={'allow-' + k}
            label={tr({ schedule: 'allowSchedule', plugins: 'allowPlugins', content: 'content' }[k])}
            help={tr(
              { schedule: 'allowScheduleHelp', plugins: 'allowPluginsHelp', content: 'contentPolicyHelp' }[k]
            )}
            checked={draft[k]}
            change={(on) => change({ [k]: on })}
          />
        ))}
      </Group>
      <Group title={tr('spendingLimits')} help={tr('spendingHelp')}>
        <Row label={tr('monthLimit')} help={tr('monthLimitHelp')} control>
          {amount('budget')}
        </Row>
        <Row label={tr('warnAt')} help={wrongLimit ? tr('warnTooHigh') : tr('warnAtHelp')} control>
          {amount('warning')}
        </Row>
      </Group>
      {gateway && (
        <Group
          title={tr('unitLimits')}
          help={tr('unitLimitsHelp')}
          action={
            <button data-id="addLimit" onClick={() => open({ kind: 'fund' })}>
              <Plus />
              {tr('addLimit')}
            </button>
          }
        >
          {org.funds.length ? (
            org.funds.map((x) => (
              <Fund key={x.unit} fund={x}>
                <button className="quietButton" onClick={() => open({ kind: 'fund', unit: x.unit })}>
                  {tr('edit')}
                </button>
              </Fund>
            ))
          ) : (
            <p className="groupEmpty">{tr('noUnitLimits')}</p>
          )}
        </Group>
      )}
      {gateway && (
        <Group title={tr('unitRules')} help={tr('unitRulesHelp')}>
          <Row icon={<Scale />} label={tr('unitRulesSet')} help={tr('unitRulesSetHelp')}>
            <button data-id="unitRules" onClick={() => open({ kind: 'unit' })}>
              {tr('decide')}
            </button>
          </Row>
        </Group>
      )}
      <Group title={tr('sharedTexts')} help={tr('sharedTextsHelp')}>
        {(['instructions', 'skills'] as const).map((k) => (
          <Row key={k} label={tr(k)} stack control>
            <textarea
              name={k}
              data-autosave
              rows={3}
              value={draft[k]}
              onChange={(e) => change({ [k]: e.target.value })}
            />
          </Row>
        ))}
        {(['pluginsUrl', 'themeUrl'] as const).map((k) => (
          <Row key={k} label={tr(k)} control>
            <input
              type="url"
              name={k}
              data-autosave
              placeholder="https://"
              value={draft[k]}
              onChange={(e) => change({ [k]: e.target.value })}
            />
          </Row>
        ))}
      </Group>
      <Group
        title={tr('prices')}
        help={tr('pricesHelp')}
        action={
          <button onClick={() => setPrices([...prices, { name: '', input: '', output: '' }])}>
            <Plus />
            {tr('addPrice')}
          </button>
        }
      >
        {prices.length ? (
          <div className="priceTable" role="table" aria-label={tr('prices')}>
            <div role="row">
              <small role="columnheader">{tr('priceName')}</small>
              <small role="columnheader">{tr('priceIn')}</small>
              <small role="columnheader">{tr('priceOut')}</small>
            </div>
            {prices.map((x, i) => {
              const edit = (part: Partial<Price>) =>
                setPrices(prices.map((old, n) => (n === i ? { ...old, ...part } : old)))
              return (
                <div role="row" key={i} data-bad={!good(x)}>
                  <input
                    className="mono"
                    data-autosave
                    list="priceNames"
                    placeholder="claude/opus"
                    aria-label={tr('priceName')}
                    value={x.name}
                    onChange={(e) => edit({ name: e.target.value })}
                  />
                  {(['input', 'output'] as const).map((key) => (
                    <input
                      key={key}
                      data-autosave
                      type="number"
                      min={0}
                      step="any"
                      aria-label={tr(key === 'input' ? 'priceIn' : 'priceOut')}
                      value={x[key]}
                      onChange={(e) => edit({ [key]: e.target.value })}
                    />
                  ))}
                  <button
                    className="iconButton"
                    title={tr('removeRule')}
                    onClick={() => setPrices(prices.filter((_, n) => n !== i))}
                  >
                    <Trash2 />
                  </button>
                </div>
              )
            })}
            <datalist id="priceNames">
              {Object.entries(catalog.models).flatMap(([p, list]) =>
                list.map((m) => <option key={p + m} value={p + '/' + m} />)
              )}
            </datalist>
          </div>
        ) : (
          <p className="groupEmpty">{tr('noPrices')}</p>
        )}
      </Group>
      <Group title={tr('recordsKept')}>
        <Row label={tr('days')} help={tr('daysHelp')} control>
          {amount('days')}
        </Row>
        {gateway && can('administer') && (
          <Row label={tr('minimum')} help={tr('minimumHelp')} control>
            <span className="unitField">
              <input
                type="number"
                name="minimum"
                data-autosave
                min={1}
                max={100}
                value={minimum}
                onChange={(e) => setMinimum(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
              />
              <span>{tr('peopleUnit')}</span>
            </span>
          </Row>
        )}
      </Group>
      {(changed || tighter) && (
        <div className="saveBar" role="region" aria-label={tr('unsavedRules')}>
          <span className="grow">{tr(badPrice ? 'priceMissing' : 'unsavedRules')}</span>
          <button
            disabled={busy}
            onClick={() => {
              set(org.policy)
              setPrices(priceRows(org.policy.prices))
              setMinimum(org.minimum)
              reset((n) => n + 1)
            }}
          >
            {tr('rewindUndo')}
          </button>
          <button
            className="primary"
            data-id="savePolicy"
            disabled={busy || badPrice || wrongLimit}
            onClick={save}
          >
            {busy && <i className="spinner" />}
            {tr('save')}
          </button>
        </div>
      )}
      {window?.kind === 'fund' && (
        <SetLimit {...{ org, run }} unit={window.unit} close={() => open(undefined)} />
      )}
      {window?.kind === 'unit' && <UnitRules {...{ org, run, catalog }} close={() => open(undefined)} />}
    </>
  )
}
type Short = Omit<OrgProps, 'open'> & { close: () => void }
function useUnits(run: OrgProps['run']) {
  const units = useDirectory(run, true).data?.departments ?? []
  return units.map((x) => ({
    id: x.id,
    name: x.path.map((id) => units.find((u) => u.id === id)?.name ?? '').join(' / ')
  }))
}
function SetLimit({ org, run, unit: fixed, close }: Short & { unit?: string }) {
  const units = useUnits(run)
  const [chosen, choose] = useState(fixed ?? '')
  const unit = chosen || units[0]?.id || ''
  const current = org.funds.find((x) => x.unit === unit)
  const [budget, setBudget] = useState(current?.budget ? String(current.budget) : '')
  const [warning, setWarning] = useState(current?.warning ? String(current.warning) : '')
  const [stop, setStop] = useState(false)
  const [busy, wait] = useState(false)
  const wrong = Number(warning) > Number(budget)
  return (
    <Modal title={tr('unitLimits')} close={close} busy={busy} id="limitDialog">
      <form
        className="dialogForm"
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          await run('allocate', { unit, budget: Number(budget), warning: Number(warning) || 0, stop })
          wait(false)
          close()
        }}
      >
        <label className="field">
          {tr('department')}
          <select value={unit} disabled={!!fixed} onChange={(e) => choose(e.target.value)}>
            {units.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        {current && (
          <p className="footnote">
            {tr('costThisMonth')} {money(current.spent)}
          </p>
        )}
        <div className="formPair">
          <label className="field">
            {tr('monthLimit')}
            <input
              autoFocus
              type="number"
              required
              min={1}
              step="any"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
          </label>
          <label className="field">
            {tr('warnAt')}
            <input
              type="number"
              min={0}
              step="any"
              value={warning}
              onChange={(e) => setWarning(e.target.value)}
            />
          </label>
        </div>
        {wrong && <p className="dangerText">{tr('warnTooHigh')}</p>}
        <label className="miniSwitch">
          <input type="checkbox" role="switch" checked={stop} onChange={(e) => setStop(e.target.checked)} />
          {tr('stopAtLimit')}
        </label>
        <footer className="modalFoot">
          <span className="grow" />
          <button type="button" onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button className="primary" disabled={!unit || !(Number(budget) >= 1) || wrong || busy}>
            {tr('save')}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
/** Rules that only tighten what the whole organization allows, for one department at a time. */
function UnitRules({ org, run, catalog, close }: Short & { catalog: Snapshot }) {
  const units = useUnits(run)
  const [unit, setUnit] = useState('')
  const [write, setWrite] = useState<NonNullable<RuleSet['permissions']>>('write')
  const [network, setNetwork] = useState(true)
  const [personal, setPersonal] = useState(true)
  const [full, setFull] = useState(true)
  const [browser, setBrowser] = useState(true)
  const [providers, setProviders] = useState<string[]>([])
  const [affected, setAffected] = useState<number>()
  const [busy, wait] = useState(false)
  const rules: RuleSet = {
    version: 1,
    ...(write !== 'write' && { permissions: write }),
    ...(!network && { network }),
    ...(!personal && { personal }),
    ...(!full && { full }),
    ...(!browser && { browser }),
    ...(providers.length > 0 && { providers })
  }
  const edited = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      setAffected(undefined)
      set(value)
    }
  }
  async function send(apply: boolean) {
    wait(true)
    const people = await run('scopeRules', { unit, rules, apply })
    wait(false)
    if (people === undefined) return
    if (!apply) return setAffected(people)
    toast(tr('saved'), { kind: 'done' })
    close()
  }
  return (
    <Modal title={tr('unitRulesSet')} close={close} busy={busy} wide id="unitRulesDialog">
      <div className="dialogForm">
        <label className="field">
          {tr('department')}
          <select autoFocus value={unit} onChange={(e) => edited(setUnit)(e.target.value)}>
            <option value="">{org.name}</option>
            {units.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          {tr('fileChanges')}
          <div className="segments" role="group" aria-label={tr('fileChanges')}>
            {(['write', 'review', 'read'] as const).map((key) => (
              <button key={key} aria-pressed={write === key} onClick={() => edited(setWrite)(key)}>
                {tr({ write: 'mayWrite', review: 'askBeforeWrite', read: 'readonly' }[key])}
              </button>
            ))}
          </div>
        </div>
        <label className="miniSwitch">
          <input
            type="checkbox"
            role="switch"
            checked={network}
            onChange={(e) => edited(setNetwork)(e.target.checked)}
          />
          {tr('allowNetwork')}
        </label>
        <label className="miniSwitch">
          <input
            type="checkbox"
            role="switch"
            checked={personal}
            onChange={(e) => edited(setPersonal)(e.target.checked)}
          />
          {tr('allowPersonal')}
        </label>
        <label className="miniSwitch" data-disabled={write !== 'write'}>
          <input
            type="checkbox"
            role="switch"
            disabled={write !== 'write'}
            checked={full && write === 'write'}
            onChange={(e) => edited(setFull)(e.target.checked)}
          />
          {tr('allowFull')}
        </label>
        <label className="miniSwitch">
          <input
            type="checkbox"
            role="switch"
            data-id="allowBrowser"
            checked={browser}
            onChange={(e) => edited(setBrowser)(e.target.checked)}
          />
          {tr('allowBrowser')}
        </label>
        <Choices
          policy
          title={tr('allowedAI')}
          name="providers"
          initial={providers}
          candidates={catalog.providers}
          change={edited(setProviders)}
        />
        <footer className="modalFoot">
          <small className="grow" role="status">
            {affected === undefined ? (
              tr('replacesRules')
            ) : (
              <>
                <Building2 />
                {tr('affectsPeople').replace('{n}', String(affected))}
              </>
            )}
          </small>
          <button onClick={close}>{tr('cancelChoice')}</button>
          <button
            className="primary"
            data-id="applyRules"
            disabled={busy}
            onClick={() => send(affected !== undefined)}
          >
            {tr(affected === undefined ? 'seeWho' : 'applyRules')}
          </button>
        </footer>
      </div>
    </Modal>
  )
}
