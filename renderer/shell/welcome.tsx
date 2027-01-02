import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  Copy,
  EyeOff,
  Folder,
  FolderOpen,
  HardDrive,
  History,
  Link2,
  LogIn,
  NotebookPen,
  PencilLine,
  RotateCw,
  Search,
  Send,
  UserRound,
  X
} from 'lucide-react'
import type { Run, Snapshot } from '../../shared/model'
import { installCommands } from '../../shared/aiAccounts'
import type { Guide } from '../../shared/guide'
import { providerName, tr } from '../i18n'
import { Organization } from '../organization/org'
import { Gather } from '../sidebar/gather'
import { OptionalModel } from '../settings/optionalModel'
import { Group } from '../settings/parts'
import { SignInSteps, useSignIn } from '../settings/signIn'
import { openMenu } from './menu'
import { ProviderMark } from './providerMark'
import { toast } from './toast'

type Props = { snapshot: Snapshot; run: Run }
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M25 5H12L5 12l22 8-7 7H7" />
      <path d="m22 12 5-5M5 25l5-5" />
    </svg>
  )
}
/** One of the two AIs that answer here, with the button for what it still needs. */
function Detected({ provider, snapshot, run }: Props & { provider: 'claude' | 'codex' }) {
  const a = snapshot.ai?.list.find((x) => x.provider === provider && x.id === 'default')
  const entry = useSignIn(a, provider, run)
  const { login, state, pending, permitted, check } = entry
  const name = providerName(provider)
  const busy = pending || !!login || !state
  useEffect(() => {
    if (!login) void check()
  }, [])
  return (
    <div data-ai={provider} ref={entry.home} tabIndex={-1} onKeyDown={entry.onKeyDown}>
      <div className="setting">
        <span className="settingIcon">
          <ProviderMark name={provider} />
        </span>
        <span className="settingText">
          <b>{name}</b>
          <small
            role="status"
            className="readiness"
            data-state={busy ? 'busy' : permitted ? state : undefined}
          >
            {tr(
              login?.step === 'open' ? 'loginWaiting' : busy ? 'trying' : permitted ? state : 'policyError'
            )}
          </small>
        </span>
        <span className="settingControl">
          {!busy && permitted && state === 'loginAI' && (
            <button className="primary" onClick={entry.signIn}>
              <LogIn />
              {tr('aiLogin')}
            </button>
          )}
          {!busy && permitted && (state === 'missingAI' || state === 'oldAI') && (
            <button
              title={installCommands[provider]}
              onClick={async () => {
                await run('copy', { code: installCommands[provider] })
                toast(tr('installCopied').replace('{name}', name), { kind: 'done' })
              }}
            >
              <Copy />
              {tr('guideInstall')}
            </button>
          )}
          <button
            ref={entry.back}
            className="iconButton"
            title={tr('check') + ' · ' + name}
            aria-disabled={busy}
            data-busy={pending}
            onClick={() => !busy && check()}
          >
            <RotateCw />
          </button>
        </span>
      </div>
      <SignInSteps {...{ entry, run }} />
    </div>
  )
}
/** The AIs on this computer and what each of them still needs. */
function Detection({ snapshot, run }: Props) {
  const others = snapshot.detected.filter((x) => x !== 'claude' && x !== 'codex')
  return (
    <>
      <Group title={tr('yourAIs')} help={tr('yourAIsHelp')}>
        <Detected provider="claude" {...{ snapshot, run }} />
        <Detected provider="codex" {...{ snapshot, run }} />
        {others.length > 0 && (
          <div className="setting">
            <span className="markRow">
              {others.map((x) => (
                <ProviderMark key={x} name={x} />
              ))}
            </span>
            <span className="settingText">
              <small>{tr('alsoFound').replace('{names}', others.map(providerName).join(', '))}</small>
            </span>
          </div>
        )}
        {snapshot.offlineModel && (
          <div className="setting">
            <span className="settingIcon">
              <HardDrive />
            </span>
            <span className="settingText">
              <b>{tr('offlineModel')}</b>
              <small className="readiness" data-state="readyAI">
                {tr('worksOffline')}
              </small>
            </span>
          </div>
        )}
      </Group>
      {!snapshot.offlineModel && <OptionalModel data={snapshot} run={run} />}
    </>
  )
}
/** The first screen: who uses it, which AI is ready, and the folder to begin with. */
export function Welcome({ snapshot, run, bring }: Props & { bring: () => void }) {
  const [way, setWay] = useState<'clone' | 'make'>()
  const mode = snapshot.guide?.mode || 'choose'
  const choose = (next: Guide['mode']) => void run('guide', { mode: next })
  const org = (mode === 'join' || mode === 'admin') && !snapshot.org
  const hidden = mode === 'hidden' || mode === 'done'
  const [title, help] =
    mode === 'choose'
      ? ['guideWho', 'guideWhoHelp']
      : org
        ? ['guideTeam', 'guideTeamHelp']
        : ['start', 'startHelp']
  return (
    <div className="welcome" aria-labelledby="guide-title">
      <div className="welcomeBody" key={mode} data-wide={mode === 'choose'}>
        <header>
          <span className="introMark">
            <Mark size={28} />
          </span>
          <h2 id="guide-title">{tr(title)}</h2>
          <p>{tr(help)}</p>
        </header>
        {mode === 'choose' ? (
          <div className="welcomeChoices">
            <button data-id="solo" onClick={() => choose('solo')}>
              <span className="settingIcon">
                <UserRound />
              </span>
              <b>{tr('guideSolo')}</b>
              <small>{tr('guideSoloHelp')}</small>
              <ArrowRight />
            </button>
            <button data-id="join" onClick={() => choose('join')}>
              <span className="settingIcon">
                <Building2 />
              </span>
              <b>{tr('guideJoin')}</b>
              <small>{tr('guideJoinHelp')}</small>
              <ArrowRight />
            </button>
          </div>
        ) : org ? (
          <>
            <div className="segments" role="group" aria-label={tr('org')}>
              <button aria-pressed={mode === 'join'} onClick={() => choose('join')}>
                {tr('joinOrg')}
              </button>
              <button data-id="adminGuide" aria-pressed={mode === 'admin'} onClick={() => choose('admin')}>
                {tr('createOrg')}
              </button>
            </div>
            <Organization
              catalog={snapshot}
              guided={mode === 'admin' ? 'admin' : 'join'}
              open={() => undefined}
              show={() => choose('choose')}
              run={run}
              annotate={() => choose('choose')}
            />
            {mode === 'admin' && <p className="footnote">{tr('guideHost')}</p>}
            <dl className="welcomeShares">
              <dt>
                <Send />
                {tr('isShared')}
              </dt>
              <dd>{tr('isSharedList')}</dd>
              <dt>
                <EyeOff />
                {tr('notShared')}
              </dt>
              <dd>{tr('notSharedList')}</dd>
            </dl>
          </>
        ) : (
          <>
            <button className="folderCard" data-id="guideOpen" onClick={() => run('folder')}>
              <FolderOpen />
              <b>{tr('open')}</b>
              <small>{tr('openFolderHelp')}</small>
            </button>
            <div className="sampleLine">
              <button className="quietButton" data-id="past" onClick={bring}>
                <History />
                {tr('past')}
              </button>
              <button className="quietButton" data-id="cloneRepo" onClick={() => setWay('clone')}>
                <Link2 />
                {tr('cloneRepo')}
              </button>
              <button className="quietButton" data-id="newProject" onClick={() => setWay('make')}>
                <Folder />
                {tr('newProject')}
              </button>
              <button className="quietButton" data-id="sample" onClick={() => run('sample')}>
                {tr('guideSample')}
              </button>
            </div>
            {!hidden && <Detection {...{ snapshot, run }} />}
            {way && (
              <Gather {...{ way, run }} close={() => setWay(undefined)} opened={() => setWay(undefined)} />
            )}
          </>
        )}
        <footer>
          {mode !== 'choose' && (
            <button className="quietButton" data-id="guideBack" onClick={() => choose('choose')}>
              <ArrowLeft />
              {tr(hidden ? 'guideAgain' : 'back')}
            </button>
          )}
          {!hidden && (
            <button className="quietButton" data-id="hideGuide" onClick={() => choose('hidden')}>
              {tr('guideSkip')}
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}
const paths = {
  join: ['library', 'guideReceive'],
  admin: ['companyLogin', 'team', 'policy']
} as const
const places = {
  library: ['library'],
  guideReceive: ['org', 'shared'],
  companyLogin: ['org', 'login'],
  team: ['org', 'team'],
  policy: ['org', 'policy']
} as const
/** What somebody new to an organization does next. Finished steps stay visible. */
function TeamSteps({
  mode,
  owner,
  run,
  show
}: {
  mode: Guide['mode']
  owner: boolean
  run: Run
  show: (panel: string, section?: string) => void
}) {
  const admin = owner || ['admin', 'team', 'policy'].includes(mode)
  const path: readonly (keyof typeof places)[] = paths[admin ? 'admin' : 'join']
  const at = admin ? ['team', 'policy'].indexOf(mode) + 1 : Number(mode === 'receive')
  const after: Guide['mode'][] = admin ? ['team', 'policy', 'done'] : ['receive', 'done']
  return (
    <ol className="guideSteps">
      {path.map((step, i) => (
        <li key={step} data-state={i < at ? 'done' : i === at ? 'now' : undefined}>
          <button
            data-id={i === at ? 'teamStep' : undefined}
            className={i === at ? 'primary' : ''}
            onClick={async () => {
              if (i === at) await run('guide', { mode: after[i] })
              show(places[step][0], places[step][1])
            }}
          >
            {i < at ? <Check /> : <i>{i + 1}</i>}
            {tr(step)}
          </button>
        </li>
      ))}
    </ol>
  )
}
const trials = {
  read: { icon: Search, label: 'readLater', request: 'guideReadPrompt' },
  change: { icon: PencilLine, label: 'guideChange', request: 'guideChangePrompt' },
  research: { icon: NotebookPen, label: 'guideResearch', request: 'guideResearchPrompt' }
} as const
/** A first small task above an empty conversation, until it is done or closed. */
export function Checklist({
  snapshot,
  run,
  show
}: { show: (panel: string, section?: string) => void } & Props) {
  const { t, guide } = snapshot
  const usable = (['claude', 'codex', 'offline', 'local'] as const).filter((x) =>
    snapshot.providers.includes(x)
  )
  const [chosen, select] = useState<(typeof usable)[number]>()
  const provider = chosen ?? usable[0]
  if (!t || !guide || ['hidden', 'done', 'choose'].includes(guide.mode)) return null
  const { trial } = guide
  const busy = snapshot.running.includes(t.id)
  const solo = guide.mode === 'solo'
  return (
    <section className="guideCard" aria-label={tr('guideFirst')}>
      <header>
        <b className="grow">{tr(trial ? 'guideReview' : solo ? 'guideFirst' : 'guideNext')}</b>
        {solo && !trial && provider && (
          <button
            className="pickButton"
            data-id="guideProvider"
            title={tr('providers')}
            aria-haspopup="menu"
            onClick={(e) =>
              openMenu(
                e,
                usable.map((x) => ({
                  label: providerName(x),
                  id: 'guide-' + x,
                  icon: <ProviderMark name={x} />,
                  checked: x === provider || undefined,
                  run: () => select(x)
                }))
              )
            }
          >
            <ProviderMark name={provider} />
            {providerName(provider)}
            <ChevronDown />
          </button>
        )}
        <button
          className="iconButton"
          data-id="hideGuide"
          title={tr('guideHide')}
          onClick={() => run('guide', { mode: 'hidden' })}
        >
          <X />
        </button>
      </header>
      {!solo ? (
        <TeamSteps
          mode={guide.mode}
          owner={guide.mode === 'join' && snapshot.org?.access === 'owner' && !!snapshot.org.schema}
          {...{ run, show }}
        />
      ) : trial ? (
        <>
          <pre className="shelfText">{trial.answer}</pre>
          <footer>
            <small className="grow clip" title={trial.evidence}>
              {trial.file ? tr('guideWrite') + ' ' + trial.file : tr('evidence') + ' · ' + trial.evidence}
            </small>
            <button
              data-id="acceptGuide"
              className="primary"
              disabled={busy}
              onClick={() => run('acceptGuide', { sid: t.id, revision: trial.revision! })}
            >
              <Check />
              {tr('guideAccept')}
            </button>
          </footer>
        </>
      ) : !provider ? (
        <footer>
          <small className="grow">{tr('guideLocal')}</small>
          <button className="primary" data-id="guideConnect" onClick={() => show('aiAccounts')}>
            {tr('connectAI')}
          </button>
        </footer>
      ) : (
        <>
          <div className="guideTrials">
            {(Object.keys(trials) as (keyof typeof trials)[]).map((kind) => {
              const { icon: Icon, label, request } = trials[kind]
              return (
                <button
                  key={kind}
                  data-trial={kind}
                  disabled={busy}
                  onClick={() => run('tutorial', { sid: t.id, provider, kind, request: tr(request) })}
                >
                  <Icon />
                  {tr(label)}
                </button>
              )
            })}
          </div>
          <small>{tr(provider === 'offline' ? 'guideOffline' : 'guideCLI')}</small>
        </>
      )}
    </section>
  )
}
