import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Check, ChevronRight, CircleAlert, Cloud, KeyRound, Minus, X } from 'lucide-react'
import {
  foundingSteps,
  permissions,
  projectKeysPage,
  projectPage,
  dataApiPage,
  supabasePages,
  type FoundingCommand,
  type FoundingProblem,
  type FoundingState,
  type FoundingStep
} from '../../shared/organization/supabase'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { Fold } from '../settings/parts'
import { verify } from '../shell/controls'

const sentences: Record<FoundingProblem, string> = {
  token: 'setupToken',
  permission: 'setupPermission',
  limit: 'setupLimit',
  full: 'setupFull',
  billing: 'setupBilling',
  refused: 'setupRefused',
  slow: 'setupSlow',
  paused: 'setupPaused',
  broken: 'setupBroken',
  network: 'setupNetwork',
  server: 'setupServer',
  sql: 'setupSql',
  foreign: 'setupForeign',
  key: 'setupKey',
  closed: 'setupClosed',
  gone: 'setupGone',
  owner: 'setupOwnerRefused',
  lost: 'setupLost',
  store: 'keysUnavailable'
}
const stepNames: Record<FoundingStep, string> = {
  create: 'setupCreate',
  wait: 'setupWait',
  tables: 'setupTables',
  key: 'setupPublicKey',
  owner: 'setupOwner'
}
/** How far it got when it stopped there. What nobody can know yet is said as such. */
const standing: Record<FoundingStep, string> = {
  create: 'stoppedCreate',
  wait: 'stoppedWait',
  tables: 'stoppedTables',
  key: 'stoppedKey',
  owner: 'stoppedOwner'
}
/** What each way offers, in the order of the table: here, and with the gateway. */
const differences: [string, boolean, boolean][] = [
  ['canCount', true, true],
  ['canRoles', true, true],
  ['canRules', true, true],
  ['canContent', true, false],
  ['canLogin', false, true],
  ['canUnits', false, true],
  ['canHandOver', false, true],
  ['canDistribute', false, true],
  ['canPresets', false, true],
  ['canProve', false, true]
]

function Outside({ url, run, children }: { url: string; run: Run; children: ReactNode }) {
  return (
    <button type="button" data-url={url} onClick={() => void run('link', { url })}>
      {children}
      <ArrowUpRight />
    </button>
  )
}
const Mark = ({ on }: { on: boolean }) => (
  <td data-on={on}>
    {on ? <Check aria-hidden="true" /> : <Minus aria-hidden="true" />}
    <span className="sr">{tr(on ? 'canDo' : 'cannotDo')}</span>
  </td>
)
export function Differences() {
  const [open, show] = useState(false)
  return (
    <div>
      <button
        type="button"
        className="quietButton unfoldLine"
        data-id="differences"
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        <ChevronRight className="chevron" />
        {tr('gatewayDiffers')}
      </button>
      <Fold open={open}>
        <table className="differences">
          <thead>
            <tr>
              <th scope="col">{tr('canWhat')}</th>
              <th scope="col">Supabase</th>
              <th scope="col">Gateway</th>
            </tr>
          </thead>
          <tbody>
            {differences.map(([label, here, there]) => (
              <tr key={label}>
                <th scope="row">{tr(label)}</th>
                <Mark on={here} />
                <Mark on={there} />
              </tr>
            ))}
          </tbody>
        </table>
      </Fold>
    </div>
  )
}

type Act = (command: FoundingCommand) => Promise<FoundingState | undefined>
/** What was typed and chosen. A step that fails leads back here, and nobody types it twice. */
type Draft = Partial<
  Record<'company' | 'person' | 'team' | 'project' | 'region' | 'organization' | 'ref', string>
> & { way?: 'make' | 'use' }
type Part = { state: FoundingState; act: Act; run: Run; busy: boolean; draft: Draft }

/** Says what went wrong, next to what can be done about it. */
function Trouble({
  state,
  run,
  act,
  project,
  again
}: Omit<Part, 'busy' | 'draft'> & { project?: string; again?: () => void }) {
  const { trouble, begun, step } = state
  if (!trouble) return null
  const { problem, permission } = trouble
  const ref = begun?.ref ?? project
  const [name, level] = permission ? permissions[permission] : ['', 'read']
  const text = tr(sentences[problem])
    .replace('{name}', name)
    .replace('{level}', tr(level === 'write' ? 'levelWrite' : 'levelRead'))
    .replace('{n}', String(trouble.seconds ?? 60))
  return (
    <div className="nextStep trouble" role="alert" data-problem={problem} data-step={step}>
      <CircleAlert />
      <span>
        {text}
        {state.phase === 'running' && step && <small data-id="standing">{tr(standing[step])}</small>}
      </span>
      <div>
        {(problem === 'token' || problem === 'permission') && (
          <Outside url={supabasePages.tokens} run={run}>
            {tr('openTokens')}
          </Outside>
        )}
        {(problem === 'full' || problem === 'billing' || problem === 'refused') && (
          <Outside url={supabasePages.organizations} run={run}>
            {tr('openSupabase')}
          </Outside>
        )}
        {ref && ['paused', 'broken', 'slow', 'sql'].includes(problem) && (
          <Outside url={projectPage(ref)} run={run}>
            {tr('openProject')}
          </Outside>
        )}
        {ref && problem === 'key' && (
          <Outside url={projectKeysPage(ref)} run={run}>
            {tr('openProject')}
          </Outside>
        )}
        {ref && problem === 'closed' && (
          <Outside url={dataApiPage(ref)} run={run}>
            {tr('openProject')}
          </Outside>
        )}
        {state.phase === 'running' && (
          <button type="button" data-id="setupAgain" onClick={() => void act({ do: 'resume' })}>
            {tr('tryAgain')}
          </button>
        )}
        {again && ['network', 'server', 'limit'].includes(problem) && (
          <button type="button" data-id="readAgain" onClick={again}>
            {tr('tryAgain')}
          </button>
        )}
      </div>
    </div>
  )
}
/** Something is half done. It can go on, or be let go without touching what exists. */
function Begun({ state, act, children }: Omit<Part, 'run' | 'busy' | 'draft'> & { children?: ReactNode }) {
  const { begun } = state
  if (!begun) return null
  return (
    <div className="nextStep" data-id="setupBegun">
      <span>{tr(children ? 'setupBegun' : 'setupBegunToken').replace('{name}', () => begun.project)}</span>
      <button
        type="button"
        data-id="setupDrop"
        onClick={async () => {
          if (await verify(tr('setupDropAsk'), true, tr('setupDrop'), tr('cancelChoice'), true))
            await act({ do: 'drop' })
        }}
      >
        {tr('setupDrop')}
      </button>
      {children}
    </div>
  )
}
function Token({ state, act, run, busy }: Part) {
  const [token, setToken] = useState('')
  return (
    <form
      className="dialogForm"
      data-id="setupToken"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy || !token.trim()) return
        // Only needed for this one request. From here on it is out of the window.
        setToken('')
        const next = await act({ do: 'token', token })
        // Nothing was wrong with it, so it need not be found and pasted again.
        if (next?.trouble && !['token', 'permission'].includes(next.trouble.problem)) setToken(token)
      }}
    >
      <Begun {...{ state, act }} />
      <div className="signSteps">
        <ol>
          <li>
            <span>
              {tr('tokenStepOpen')}
              <small>{tr('tokenStepOpenHelp')}</small>
            </span>
            <Outside url={supabasePages.tokens} run={run}>
              {tr('openIt')}
            </Outside>
          </li>
          <li>
            <span>
              {tr('tokenStepReach')}
              <small>{tr('tokenStepReachHelp')}</small>
            </span>
          </li>
          <li data-stack>
            <span>{tr('tokenStepRights')}</span>
            <dl className="rightList">
              {Object.values(permissions).map(([name, level]) => (
                <Fragment key={name}>
                  <dt>{name}</dt>
                  <dd data-level={level}>{tr(level === 'write' ? 'levelWrite' : 'levelRead')}</dd>
                </Fragment>
              ))}
            </dl>
          </li>
        </ol>
      </div>
      <label className="field">
        {tr('tokenPaste')}
        <input
          name="token"
          data-autosave
          type="password"
          className="mono"
          autoComplete="off"
          spellCheck={false}
          placeholder="sbp_…"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        <small>{tr('tokenNotKept')}</small>
      </label>
      <Trouble {...{ state, act, run }} />
      <footer className="setupFoot">
        <span className="grow" />
        <button className="primary" data-id="sendToken" disabled={busy || !token.trim()}>
          {busy ? <i className="spinner" /> : <KeyRound />}
          {tr('tokenUse')}
        </button>
      </footer>
    </form>
  )
}
/** Who the organization and its first owner are. */
function People({ company, draft }: { company: boolean; draft: Draft }) {
  return (
    <div className="formPair">
      {company && (
        <label className="field">
          {tr('name')}
          <input
            name="company"
            defaultValue={draft.company}
            data-autosave
            required
            maxLength={100}
            autoComplete="off"
            placeholder="Orbit"
          />
        </label>
      )}
      <label className="field">
        {tr('person')}
        <input
          name="person"
          defaultValue={draft.person}
          data-autosave
          required
          maxLength={100}
          autoComplete="off"
        />
      </label>
      <label className="field">
        {tr('team')}
        <input name="team" defaultValue={draft.team} data-autosave maxLength={100} autoComplete="off" />
      </label>
    </div>
  )
}
function Choose({ state, act, run, busy, draft }: Part) {
  const { organizations = [], projects = [], plan } = state
  const [way, setWay] = useState(draft.way ?? 'make')
  const [organization, setOrganization] = useState(draft.organization ?? organizations[0]?.slug ?? '')
  const [ref, setRef] = useState(draft.ref ?? '')
  const [into, setInto] = useState('')
  const found = state.found?.ref === ref ? state.found : undefined
  const known = found?.organizations.find((x) => x.id === into)
  useEffect(() => {
    if (way === 'make' && organization && plan?.organization !== organization && !state.begun)
      void act({ do: 'plan', organization })
  }, [way, organization, state.begun])
  Object.assign(draft, { way, organization, ref })
  // What went wrong one way says nothing about the other.
  const [past, leave] = useState<FoundingState['trouble']>()
  const turn = (next: typeof way) => {
    leave(state.trouble)
    setWay(next)
  }
  useEffect(() => {
    if (way === 'use' && ref && state.found?.ref !== ref && !state.begun) void act({ do: 'inspect', ref })
  }, [way])
  useEffect(() => setInto(found?.organizations[0]?.id ?? ''), [found?.ref, found?.organizations.length])
  if (state.begun)
    return (
      <Begun {...{ state, act }}>
        <button
          type="button"
          className="primary"
          data-id="setupResume"
          onClick={() => void act({ do: 'resume' })}
        >
          {tr('setupResume')}
        </button>
      </Begun>
    )
  const read = (form: HTMLFormElement) => {
    const values = new FormData(form)
    const text = (key: string) => String(values.get(key) ?? '').trim()
    return {
      company: text('company') || known?.name || 'Shikaki',
      person: text('person') || '-',
      team: text('team'),
      project: text('project'),
      region: text('region')
    }
  }
  const fitting = plan?.organization === organization ? plan : undefined
  const cost = fitting
    ? tr(fitting.free === undefined ? 'costUnknown' : fitting.free ? 'costFree' : 'costPaid').replace(
        '{n}',
        String(fitting.active)
      )
    : ''
  return (
    <form
      className="dialogForm"
      data-id="setupChoose"
      onChange={(e) => {
        const { name, value } = e.target as EventTarget & { name?: string; value?: string }
        if (name && !['organization', 'ref'].includes(name)) Object.assign(draft, { [name]: value })
      }}
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        const { project, region, ...people } = read(e.currentTarget)
        if (way === 'make') {
          const ask = tr('createAsk').replace('{name}', () => project) + '\n' + cost
          if (await verify(ask, true, tr('createProject'), tr('cancelChoice')))
            await act({ do: 'create', organization, project, region, ...people })
          return
        }
        if (known?.mine) return void act({ do: 'renew', ref })
        const name = projects.find((x) => x.ref === ref)?.name ?? ref
        const ask = tr('useAsk').replace('{name}', () => name) + '\n' + tr('useAdds')
        if (await verify(ask, true, tr('useProject'), tr('cancelChoice')))
          await act({ do: 'use', ref, into, ...people })
      }}
    >
      <div className="segments" role="group" aria-label={tr('whichProject')}>
        <button
          type="button"
          data-id="makeProject"
          aria-pressed={way === 'make'}
          onClick={() => turn('make')}
        >
          {tr('makeNew')}
        </button>
        <button type="button" data-id="takeProject" aria-pressed={way === 'use'} onClick={() => turn('use')}>
          {tr('takeExisting')}
        </button>
      </div>
      {way === 'make' ? (
        <>
          <div className="formPair">
            {organizations.length > 1 && (
              <label className="field">
                {tr('supabaseOrg')}
                <select
                  name="organization"
                  data-autosave
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                >
                  {organizations.map((x) => (
                    <option key={x.slug} value={x.slug}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              {tr('projectName')}
              <input
                name="project"
                data-autosave
                required
                maxLength={100}
                defaultValue={draft.project ?? 'shikaki'}
              />
            </label>
            <label className="field">
              {tr('projectRegion')}
              <select
                name="region"
                data-autosave
                key={fitting?.near}
                defaultValue={draft.region ?? fitting?.near}
                disabled={!fitting}
              >
                {fitting?.regions.map((x) => (
                  <option key={x.code} value={x.code}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <People company draft={draft} />
          {cost && (
            <div className="notice" data-id="cost" role="status">
              <CircleAlert />
              <span>{cost}</span>
            </div>
          )}
        </>
      ) : (
        <>
          <label className="field">
            {tr('whichProject')}
            <select
              name="ref"
              data-autosave
              value={ref}
              onChange={(e) => {
                setRef(e.target.value)
                if (e.target.value) void act({ do: 'inspect', ref: e.target.value })
              }}
            >
              <option value="">{tr(projects.length ? 'chooseProject' : 'noProjects')}</option>
              {projects.map((x) => (
                <option key={x.ref} value={x.ref}>
                  {x.name + (x.paused ? ' · ' + tr('projectPaused') : '')}
                </option>
              ))}
            </select>
          </label>
          {!!found?.organizations.length && (
            <div className="field">
              {tr('orgsThere')}
              <div className="chips" role="radiogroup" aria-label={tr('orgsThere')}>
                {[...found.organizations, { id: '', name: tr('anotherNew'), mine: false }].map((x) => (
                  <button
                    type="button"
                    role="radio"
                    key={x.id}
                    aria-checked={into === x.id}
                    onClick={() => setInto(x.id)}
                  >
                    {x.name}
                  </button>
                ))}
              </div>
              <small>{tr(known ? (known.mine ? 'renewHelp' : 'rejoinHelp') : 'anotherHelp')}</small>
            </div>
          )}
          {found && !known?.mine && <People company={!known} draft={draft} />}
          {found && (
            <div className="notice" data-kind="info" data-id="adds">
              <Cloud />
              <span>{tr('useAdds')}</span>
            </div>
          )}
        </>
      )}
      {state.trouble !== past && (
        <Trouble
          {...{ state, act, run }}
          project={ref}
          again={() => void act(way === 'make' ? { do: 'plan', organization } : { do: 'inspect', ref })}
        />
      )}
      <footer className="setupFoot">
        <button
          type="button"
          className="quietButton"
          data-id="leaveSetup"
          onClick={() => void act({ do: 'stop' })}
        >
          {tr('tokenForget')}
        </button>
        <span className="grow" />
        <button
          className="primary"
          data-id="startSetup"
          disabled={busy || (way === 'make' ? !fitting : !found)}
        >
          {busy && <i className="spinner" />}
          {tr(way === 'make' ? 'createProject' : known?.mine ? 'renewTables' : 'useProject')}
        </button>
      </footer>
    </form>
  )
}
function Running({ state, act, run }: Part) {
  const at = foundingSteps.indexOf(state.step ?? 'create')
  const shown = state.begun?.renew ? foundingSteps.slice(1, 3) : foundingSteps
  return (
    <div className="dialogForm" data-id="setupRunning">
      <ol className="setupSteps" aria-label={tr('setupProgress')}>
        {shown.map((x) => {
          const n = foundingSteps.indexOf(x)
          const mark = n < at ? 'done' : n > at ? 'later' : state.trouble ? 'failed' : 'now'
          return (
            <li key={x} data-state={mark} aria-current={n === at ? 'step' : undefined}>
              <span aria-hidden="true">
                {mark === 'done' ? (
                  <Check />
                ) : mark === 'failed' ? (
                  <X />
                ) : (
                  mark === 'now' && <i className="spinner" />
                )}
              </span>
              <b>{tr(stepNames[x])}</b>
            </li>
          )
        })}
      </ol>
      <p className="sr" role="status">
        {!state.trouble && state.step && tr(stepNames[state.step])}
      </p>
      {state.trouble ? <Trouble {...{ state, act, run }} /> : <small>{tr('setupTakes')}</small>}
      <footer className="setupFoot">
        <small className="grow">{tr('setupStays')}</small>
        <button type="button" data-id="stopSetup" onClick={() => void act({ do: 'stop' })}>
          <X />
          {tr('setupStop')}
        </button>
      </footer>
    </div>
  )
}
function Done({ state, act, run, busy }: Part) {
  const main = useRef<HTMLButtonElement>(null)
  useEffect(() => main.current?.focus(), [])
  return (
    <div className="dialogForm" data-id="setupDone">
      <div className="linkedLine">
        <span aria-hidden="true">
          <Check />
        </span>
        <div role="status">
          <b>{tr(state.renewed ? 'setupRenewed' : 'setupDone')}</b>
          <small>{tr('tokenRevoke')}</small>
        </div>
      </div>
      <Trouble {...{ state, act, run }} />
      <footer className="setupFoot">
        <Outside url={supabasePages.tokens} run={run}>
          {tr('tokenRevokePage')}
        </Outside>
        <span className="grow" />
        {state.trouble && (
          <button
            type="button"
            className="quietButton dangerText"
            data-id="setupForget"
            onClick={async () => {
              if (await verify(tr('setupForgetAsk'), true, tr('setupForget'), tr('keep'), true))
                await act({ do: 'forget' })
            }}
          >
            {tr('setupForget')}
          </button>
        )}
        <button
          type="button"
          className="primary"
          data-id="openOrganization"
          ref={main}
          disabled={busy}
          onClick={() => void act({ do: state.renewed ? 'drop' : 'open' })}
        >
          {busy && <i className="spinner" />}
          {tr(state.renewed ? 'close' : state.trouble ? 'setupOpenAgain' : 'setupOpen')}
        </button>
      </footer>
    </div>
  )
}
const pages = { token: Token, choose: Choose, running: Running, done: Done }

/** Making the database of an organization at Supabase with nothing but a token. */
export function SupabaseSetup({ run, done }: { run: Run; done: () => void }) {
  const [state, setState] = useState<FoundingState>({ phase: 'token' })
  const [busy, wait] = useState(false)
  const draft = useRef<Draft>({}).current
  /** An answer to an earlier step must not take the place of what was chosen after it. */
  const turn = useRef(0)
  const act: Act = async (command) => {
    const mine = ++turn.current
    wait(true)
    const next = await run('founding', { command })
    if (mine !== turn.current) return
    wait(false)
    if (next) setState(next)
    if (command.do === 'open' && next && !next.trouble) done()
    return next
  }
  useEffect(() => {
    void act({ do: 'look' })
    return window.shikaki.listen((...[kind, data]) => {
      if (kind === 'founding') setState(data)
    })
  }, [])
  const Page = pages[state.phase]
  return (
    <section className="joinCard" data-id="supabaseSetup" data-phase={state.phase}>
      <header>
        <span className="settingIcon">
          <Cloud />
        </span>
        <div>
          <h2>{tr('supabaseTitle')}</h2>
          <p>{tr('supabaseHelp')}</p>
        </div>
      </header>
      <Page key={state.phase} {...{ state, act, run, busy, draft }} />
      <Differences />
    </section>
  )
}
