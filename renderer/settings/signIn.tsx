import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Copy, ExternalLink, RotateCw, X } from 'lucide-react'
import { isolated, type AccountView, type Availability } from '../../shared/aiAccounts'
import type { Run } from '../../shared/model'
import { providerName, tr } from '../i18n'
import { verify } from '../shell/controls'
import { toast } from '../shell/toast'

export type SignIn = ReturnType<typeof useSignIn>
/** The state of an official program and signing in to it. Any screen may show a login another one began. */
export function useSignIn(a: AccountView | undefined, cli: string | undefined, run: Run) {
  const [state, setState] = useState<Availability>()
  const [pending, wait] = useState(false)
  /** The others are signed in to by hand. */
  const byHand = !!cli && !isolated.includes(cli)
  const [guide, setGuide] = useState(false)
  /** The whole entry, and the button in it that is always there. */
  const home = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const acted = useRef(false)
  const login = a?.login
  const id = a?.id ?? 'default'
  const beside = useRef(0)
  beside.current = a?.beside ?? 0
  async function check() {
    if (!cli) return
    wait(true)
    const found = (await run('checkAI', { provider: cli, id })) ?? 'unknownAI'
    setState(found)
    if (found === 'readyAI') setGuide(false)
    wait(false)
    return found
  }
  const act = (action: 'stopLogin' | 'loginLink') =>
    run('aiAccount', { change: { action, provider: cli!, id } })
  async function enter() {
    const found = await check()
    const again = found === 'readyAI'
    // Ready in the meantime, or something is missing, which is shown together with what to do about it.
    if (again ? state === 'loginAI' : found !== 'loginAI') return
    const name = id === 'default' ? providerName(cli!) : a!.name
    // More of it may begin while the question stands there.
    const ends = beside.current
    if (again || ends) {
      const text = tr(!again ? 'loginAsk' : id === 'default' ? 'reloginDefault' : 'reloginOwn')
      const more = ends ? '\n' + tr('loginEnds').replace('{n}', String(ends)) : ''
      const label = tr(again ? 'aiRelogin' : 'aiLogin')
      if (!(await verify(text.replaceAll('{name}', () => name) + more, true, label, tr('cancelChoice'))))
        return
    }
    wait(true)
    const done = await run('aiAccount', {
      change: { action: 'login', provider: cli!, id, again, beside: ends }
    })
    await check()
    if (done === true) toast(tr('loginDone') + ' · ' + name, { kind: 'done' })
  }
  async function signIn() {
    acted.current = true
    if (byHand) return setGuide(true)
    // The pressed button goes away. Nothing may take its place under a second press.
    home.current?.focus({ preventScroll: true })
    await enter()
    if (document.activeElement === home.current) back.current?.focus()
  }
  // Asking what is left finds out as well.
  useEffect(() => {
    if (a?.state) setState(a.state)
  }, [a?.state])
  const before = useRef(!!login)
  useEffect(() => {
    if (before.current && !login && !pending) void check()
    before.current = !!login
  }, [!!login])
  return {
    ...{ state, pending, login, home, back, acted, check, signIn },
    permitted: !!a?.permitted,
    command: a?.command,
    guide: byHand && (guide || state === 'loginAI'),
    link: async () => {
      const url = await act('loginLink')
      return typeof url === 'string' ? url : undefined
    },
    send: (code: string) => run('aiAccount', { change: { action: 'loginCode', provider: cli!, id, code } }),
    stop() {
      acted.current = true
      void act('stopLogin')
    },
    /** A held key must not press what appears after the first press. */
    onKeyDown(e: React.KeyboardEvent) {
      if (e.repeat && e.key === 'Enter') e.preventDefault()
    }
  }
}
/** What to do next. Its first button takes the focus from somebody who just acted here, and gives it back. */
export function Step({ entry, tall, children }: { entry: SignIn; tall?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current!
    const { home, back, acted } = entry
    const from = [home.current, back.current, document.body]
    if (acted.current && from.some((x) => x === document.activeElement))
      el.querySelector<HTMLElement>('[data-next]')?.focus()
    return () => {
      if (el.contains(document.activeElement)) back.current?.focus()
    }
  }, [])
  return (
    <div ref={box} className="nextStep" data-tall={tall}>
      {children}
    </div>
  )
}
/** A login that waits, or a program that does not tell how things are. */
export function SignInSteps({ entry, run }: { entry: SignIn; run: Run }) {
  const { login, state, pending, permitted, command, guide } = entry
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const code = String(new FormData(form).get('code')).replace(/\s/g, '')
    if (!code) return
    await entry.send(code)
    form.reset()
  }
  if (login)
    return (
      <Step key="login" entry={entry} tall>
        <span>
          {tr(login.step === 'open' ? 'loginBrowser' : login.step === 'check' ? 'trying' : 'loginStarting')}
        </span>
        <button data-id="stopLogin" data-next onClick={entry.stop}>
          <X />
          {tr('cancelChoice')}
        </button>
        {(login.link || login.code) && (
          <div className="loginWays">
            {login.link && (
              <div role="group" aria-label={tr('loginNoBrowser')}>
                <small>{tr('loginNoBrowser')}</small>
                <button
                  data-id="openLogin"
                  onClick={async () => {
                    const url = await entry.link()
                    if (url) await run('link', { url })
                  }}
                >
                  <ExternalLink />
                  {tr('openBrowser')}
                </button>
                <button
                  data-id="copyLogin"
                  onClick={async () => {
                    const url = await entry.link()
                    if (!url) return
                    await run('copy', { code: url })
                    toast(tr('copied'), { kind: 'done' })
                  }}
                >
                  <Copy />
                  {tr('copyLink')}
                </button>
              </div>
            )}
            {login.code && (
              <form data-id="loginCode" onSubmit={submit}>
                <small>{tr('loginCode')}</small>
                <input
                  name="code"
                  data-autosave
                  aria-label={tr('loginCode')}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={4000}
                  required
                />
                <button>{tr('send')}</button>
              </form>
            )}
          </div>
        )}
      </Step>
    )
  if (pending || !permitted || !command || (!guide && state !== 'unknownAI')) return null
  return (
    <Step key="unknown" entry={entry} tall>
      <span>{tr(guide ? 'loginByHand' : 'unknownHelp')}</span>
      <code>{command}</code>
      <div>
        <button
          data-id="checkAgain"
          data-next
          className="primary"
          onClick={() => {
            entry.acted.current = true
            void entry.check()
          }}
        >
          <RotateCw />
          {tr('checkAgain')}
        </button>
        <button
          data-id="copyCommand"
          onClick={async () => {
            await run('copy', { code: command })
            toast(tr('copied'), { kind: 'done' })
          }}
        >
          <Copy />
          {tr('copy')}
        </button>
      </div>
    </Step>
  )
}
