import { useState } from 'react'
import {
  AppWindow,
  Bell,
  Camera,
  ClipboardList,
  KeyRound,
  LogOut,
  MapPin,
  Mic,
  ScreenShare,
  X
} from 'lucide-react'
import type { PageAnswer, PageAsk, Power } from '../../shared/browser'
import { siteName } from '../../core/browser/address'
import { tr } from '../i18n'
import { takesWords } from '../writing/focus'

export const powerIcons = {
  camera: Camera,
  microphone: Mic,
  location: MapPin,
  notifications: Bell,
  clipboard: ClipboardList,
  screen: ScreenShare
} satisfies Record<Power, unknown>
export const powerNames = {
  camera: 'powerCamera',
  microphone: 'powerMicrophone',
  location: 'powerLocation',
  notifications: 'powerNotifications',
  clipboard: 'powerClipboard',
  screen: 'powerScreen'
} as const satisfies Record<Power, string>

/**
 * A page waits for the person. It stands above the page, and the page moves down instead of being covered.
 * It never takes the focus, or a key meant for something else would allow it.
 */
export function PageAskCard({ ask }: { ask: PageAsk }) {
  const answer = (value: PageAnswer) =>
    void window.shikaki.call('answerPage', { id: ask.id, answer: value }).catch(() => undefined)
  if (ask.kind === 'keep') return <Keep key={ask.id} {...{ ask, answer }} />
  if (ask.kind === 'login') return <Login key={ask.id} {...{ ask, answer }} />
  const Icon = ask.kind === 'power' ? powerIcons[ask.powers[0]] : ask.kind === 'app' ? AppWindow : LogOut
  return (
    <div className="pageAsk" role="alertdialog" aria-labelledby={'ask' + ask.id} data-kind={ask.kind}>
      <Icon />
      <p id={'ask' + ask.id}>
        {ask.kind === 'power' ? (
          <>
            <b>{siteName(ask.origin)}</b>
            <span>
              {tr('pageWants').replace('{what}', () => ask.powers.map((x) => tr(powerNames[x])).join(' · '))}
            </span>
          </>
        ) : ask.kind === 'app' ? (
          <>
            <b>{tr('pageOutside')}</b>
            <code className="clip">{ask.url}</code>
          </>
        ) : (
          <>
            <b>{tr('pageLeave')}</b>
            <span>{tr('pageLeaveHelp')}</span>
          </>
        )}
      </p>
      <div>
        {ask.kind === 'power' && !ask.brief && (
          <button className="quietButton" data-id="askNever" onClick={() => answer({ choice: 'never' })}>
            {tr('powerNever')}
          </button>
        )}
        {ask.kind !== 'power' && (
          <button data-id="askDismiss" onClick={() => answer({ choice: 'dismiss' })}>
            {tr(ask.kind === 'leave' ? 'pageStay' : 'cancelChoice')}
          </button>
        )}
        {ask.kind === 'power' && !ask.brief && (
          <button data-id="askAlways" onClick={() => answer({ choice: 'always' })}>
            {tr('powerAlways')}
          </button>
        )}
        <button className="primary" data-id="askOnce" onClick={() => answer({ choice: 'once' })}>
          {tr(ask.kind === 'power' ? 'powerOnce' : ask.kind === 'app' ? 'pageOpenApp' : 'pageLeaveNow')}
        </button>
        {ask.kind === 'power' && (
          <button
            className="iconButton"
            data-id="askDismiss"
            title={tr('powerNotNow')}
            onClick={() => answer({ choice: 'dismiss' })}
          >
            <X />
          </button>
        )}
      </div>
    </div>
  )
}
/** Comes after the site has let the person in, so that what is kept is known to work. */
function Keep({
  ask,
  answer
}: {
  ask: Extract<PageAsk, { kind: 'keep' }>
  answer: (value: PageAnswer) => void
}) {
  const [user, setUser] = useState(ask.user)
  return (
    <form
      className="pageAsk"
      data-kind="keep"
      onSubmit={(e) => {
        e.preventDefault()
        answer({ choice: 'keep', user: user.trim() })
      }}
    >
      <KeyRound />
      <p>
        <b>{tr(ask.changed ? 'loginRenew' : 'loginKeep')}</b>
        <span className="clip">{siteName(ask.site)}</span>
      </p>
      {ask.changed ? (
        <code className="clip">{ask.user || tr('loginNoName')}</code>
      ) : (
        <input
          aria-label={tr('userName')}
          placeholder={tr('userName')}
          autoComplete="off"
          spellCheck={false}
          maxLength={500}
          value={user}
          onChange={(e) => setUser(e.target.value)}
        />
      )}
      <div>
        <button
          type="button"
          className="quietButton"
          data-id="askNever"
          onClick={() => answer({ choice: 'never' })}
        >
          {tr('loginNever')}
        </button>
        <button type="button" data-id="askDismiss" onClick={() => answer({ choice: 'dismiss' })}>
          {tr('loginLater')}
        </button>
        <button className="primary" data-id="askKeep">
          {tr(ask.changed ? 'loginRenewNow' : 'save')}
        </button>
      </div>
    </form>
  )
}
function Login({
  ask,
  answer
}: {
  ask: Extract<PageAsk, { kind: 'login' }>
  answer: (value: PageAnswer) => void
}) {
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [keep, setKeep] = useState(false)
  return (
    <form
      className="pageAsk"
      data-kind="login"
      onSubmit={(e) => {
        e.preventDefault()
        answer({ choice: 'login', user, password, ...(keep && { keep }) })
      }}
    >
      <KeyRound />
      <p>
        <b>{tr('pageLogin').replace('{host}', () => ask.host)}</b>
        <span data-again={ask.again}>
          {ask.again ? tr('pageLoginAgain') : ask.realm || tr('pageLoginHelp')}
        </span>
      </p>
      <input
        // Whoever is writing somewhere else goes on writing there.
        autoFocus={!takesWords(document.activeElement)}
        aria-label={tr('userName')}
        placeholder={tr('userName')}
        autoComplete="off"
        value={user}
        onChange={(e) => setUser(e.target.value)}
      />
      <input
        type="password"
        aria-label={tr('password')}
        placeholder={tr('password')}
        autoComplete="off"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {(!!ask.known.length || ask.keep) && (
        <div className="askKnown">
          {ask.known.map((x) => (
            <button
              key={x.id}
              type="button"
              data-id="askKnown"
              title={tr('loginFill')}
              onClick={() => answer({ choice: 'known', login: x.id })}
            >
              <KeyRound />
              <span className="clip">{x.user || tr('loginNoName')}</span>
            </button>
          ))}
          {ask.keep && (
            <label>
              <input
                type="checkbox"
                data-id="keepDoor"
                checked={keep}
                onChange={(e) => setKeep(e.target.checked)}
              />
              {tr('loginRemember')}
            </label>
          )}
        </div>
      )}
      <div>
        <button type="button" data-id="askDismiss" onClick={() => answer({ choice: 'dismiss' })}>
          {tr('cancelChoice')}
        </button>
        <button className="primary" data-id="askLogin" disabled={!user && !password}>
          {tr('pageLoginNow')}
        </button>
      </div>
    </form>
  )
}
