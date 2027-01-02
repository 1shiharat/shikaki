import { useState, type ReactNode } from 'react'
import { Building2, ChevronRight, Cloud, Database, Server } from 'lucide-react'
import type { Request } from '../../shared/ipc'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { Fold, Group, PageHead } from '../settings/parts'
import { acknowledgeForm } from '../shell/controls'
import { toast } from '../shell/toast'
import { useArrived } from './arrived'
import { LinkCard } from './invitation'
import { SignIn } from './login'
import { SupabaseSetup } from './supabase'

type Kind = 'Gateway' | 'PostgreSQL' | 'Supabase'
const icons = { Gateway: Server, PostgreSQL: Database, Supabase: Cloud }
/** What the form sends under each label. */
const field = { serverUrl: 'url', urlDb: 'url', keyPublic: 'key', adminDb: 'admin' } as Record<string, string>

function Input({
  k,
  type = 'text',
  value,
  required = false,
  hint
}: {
  k: string
  type?: string
  value?: string
  required?: boolean
  hint?: string
}) {
  return (
    <label className="field">
      {tr(k)}
      <input
        type={type}
        name={field[k] || k}
        defaultValue={value}
        autoComplete="off"
        spellCheck={false}
        placeholder={hint}
        required={required}
      />
    </label>
  )
}
/** The organizations this computer already knows. */
export function Memberships({ run, memberships }: { run: Run; memberships: Snapshot['memberships'] }) {
  if (!memberships.length) return null
  return (
    <Group title={tr('knownOrgs')}>
      {memberships.map(({ id, name, gateway }) => (
        <div className="setting" key={id}>
          <span className="orgMark">{name.slice(0, 1).toUpperCase()}</span>
          <span className="settingText">
            <b>{name}</b>
          </span>
          <span className="settingControl">
            {gateway !== false && <SignIn target={{ profile: id }} run={run} />}
            <button className="primary" onClick={() => run('membership', { id })}>
              {tr('openIt')}
              <ChevronRight />
            </button>
          </span>
        </div>
      ))}
    </Group>
  )
}
/** Every value by hand, for when there is no link, and for connections that need an account. */
function Manual({
  run,
  kind,
  setup,
  filled,
  done
}: {
  run: Run
  done: () => void
  kind: Kind
  setup: boolean
  filled: { url: string; code: string }
}) {
  const [state, setState] = useState<{ ok: boolean; text: string }>()
  const [busy, wait] = useState('')
  const [revision, setRevision] = useState(0)
  const gateway = kind === 'Gateway'
  return (
    <form
      className="joinCard"
      onChange={() => {
        setState(undefined)
        setRevision((n) => n + 1)
      }}
      onSubmit={async (e) => {
        e.preventDefault()
        const submitter = e.nativeEvent.submitter
        const action = submitter instanceof HTMLButtonElement ? submitter.value : 'register'
        const input = Object.fromEntries(new FormData(e.currentTarget))
        const sent = acknowledgeForm(e.currentTarget)
        wait(action)
        setState(undefined)
        const version = await run('connect', { ...input, kind, action } as Request<'connect'>)
        wait('')
        if (action === 'register') {
          if (!version) return
          sent()
          toast(tr('connected'), { kind: 'done' })
          return done()
        }
        setState({ ok: !!version, text: version ? tr('reachable') + ' v' + version : tr('connectError') })
      }}
    >
      {setup && kind !== 'Supabase' && (
        <header>
          <span className="settingIcon">
            <Building2 />
          </span>
          <div>
            <h2>{tr('createOrg')}</h2>
            <p>{tr('createOrgHelp')}</p>
          </div>
        </header>
      )}
      {!gateway && <p className="footnote">{tr(kind === 'Supabase' ? 'supabaseByHand' : 'direct')}</p>}
      <Input
        k={gateway ? 'serverUrl' : 'urlDb'}
        type={kind === 'PostgreSQL' ? 'password' : 'text'}
        required
        value={gateway ? filled.url : ''}
        hint={gateway ? 'https://example.org' : ''}
      />
      {kind === 'Supabase' && (
        <>
          <Input k="keyPublic" />
          <div className="formPair">
            <Input k="email" />
            <Input k="password" type="password" />
          </div>
          {setup && <Input k="adminDb" type="password" />}
        </>
      )}
      {setup ? (
        <>
          {gateway && <Input k="bootstrap" type="password" />}
          <div className="formPair">
            <Input k="name" hint="Orbit" />
            <Input k="person" />
            {!gateway && <Input k="team" />}
          </div>
        </>
      ) : (
        <Input k="invite" type="password" value={filled.code} />
      )}
      <footer>
        <button value="check" disabled={!!busy}>
          {busy === 'check' && <i className="spinner" />}
          {tr('check')}
        </button>
        {setup && (
          <button value="migrate" disabled={!!busy}>
            {busy === 'migrate' && <i className="spinner" />}
            {tr('migrate')}
          </button>
        )}
        <small className="grow" role="status" data-ok={state?.ok}>
          {state?.text}
        </small>
        {gateway && !setup && <SignIn key={revision} run={run} />}
        <button className={gateway && !setup ? '' : 'primary'} value="register" disabled={!!busy}>
          {busy === 'register' && <i className="spinner" />}
          {tr(setup ? 'createIt' : gateway ? 'joinCode' : 'joinNow')}
        </button>
      </footer>
    </form>
  )
}
function Unfolded({
  label,
  id,
  open,
  toggle,
  children
}: {
  label: string
  id: string
  open: boolean
  toggle: () => void
  children: ReactNode
}) {
  return (
    <section className="otherWays">
      <button className="quietButton" data-id={id} aria-expanded={open} onClick={toggle}>
        <ChevronRight className="chevron" data-open={open} />
        {tr(label)}
      </button>
      <Fold open={open}>{children}</Fold>
    </section>
  )
}
export function Join({
  run,
  memberships,
  guided,
  done
}: {
  run: Run
  /** The organization that was joined or made takes the place of this page. */
  done: () => void
  memberships: Snapshot['memberships']
  guided?: 'join' | 'admin'
}) {
  const [setup, setSetup] = useState(guided === 'admin')
  const [kind, setKind] = useState<Kind>('Gateway')
  const [byHand, showByHand] = useState(false)
  const [filled, fill] = useState({
    url: guided === 'admin' ? 'http://127.0.0.1:8787' : '',
    code: ''
  })
  const [arrived, setArrived] = useState<{ link: string }>()
  const [round, startOver] = useState(0)
  useArrived((link) => {
    setSetup(false)
    // Whoever led here has asked about unsent words, so none of them stay behind the card.
    // The first screen has nowhere to ask, and keeps them.
    if (!guided) {
      showByHand(false)
      fill({ url: '', code: '' })
      startOver((n) => n + 1)
    }
    setArrived({ link })
    void run('openedLink', { taken: link })
  })
  const ways = (
    <div className="chips" role="radiogroup" aria-label={tr('orgPlace')}>
      {(Object.keys(icons) as Kind[]).map((k) => {
        const Icon = icons[k]
        return (
          <button type="button" key={k} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>
            <Icon />
            {k}
          </button>
        )
      })}
    </div>
  )
  const manual = <Manual key={kind + setup + filled.code + round} {...{ run, kind, setup, filled, done }} />
  return (
    <>
      {!guided && (
        <PageHead title={tr('org')} help={tr('orgIntro')}>
          <div className="segments" role="group" aria-label={tr('org')}>
            <button aria-pressed={!setup} onClick={() => setSetup(false)}>
              {tr('joinOrg')}
            </button>
            <button data-id="createOrg" aria-pressed={setup} onClick={() => setSetup(true)}>
              {tr('createOrg')}
            </button>
          </div>
        </PageHead>
      )}
      <Memberships {...{ run, memberships }} />
      {!setup ? (
        <>
          <LinkCard
            run={run}
            done={done}
            arrived={arrived}
            fill={(url, code) => {
              setKind('Gateway')
              fill({ url, code })
              showByHand(true)
            }}
          />
          <Unfolded label="withoutLink" id="withoutLink" open={byHand} toggle={() => showByHand(!byHand)}>
            <div className="byHand">
              {guided !== 'join' && ways}
              {manual}
            </div>
          </Unfolded>
        </>
      ) : (
        <>
          <div className="wayChoice">
            <b>{tr('orgPlace')}</b>
            {ways}
          </div>
          {kind === 'Supabase' ? (
            <>
              <SupabaseSetup run={run} done={done} />
              <Unfolded
                label="detailedSetup"
                id="detailedSetup"
                open={byHand}
                toggle={() => showByHand(!byHand)}
              >
                {manual}
              </Unfolded>
            </>
          ) : (
            manual
          )}
        </>
      )}
    </>
  )
}
