import { useEffect, useRef, useState } from 'react'
import {
  Copy,
  Ellipsis,
  Eye,
  EyeOff,
  FileDown,
  FolderInput,
  Import,
  KeyRound,
  Pencil,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
  UserRound,
  X
} from 'lucide-react'
import { siteName } from '../../core/browser/address'
import { plain } from '../../core/browser/suggest'
import type { LoginBook, PageAt, SavedLogin } from '../../shared/browser'
import type { Request } from '../../shared/ipc'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { openBring } from './bring'
import { Lit, SiteIcon } from './kept'

let show: ((open: { words: string } | undefined) => void) | undefined
/** Everything that is kept, beginning with one site when it was asked for there. */
export const openLogins = (words = '') => show?.({ words })
export function LoginsHost() {
  const [open, set] = useState<{ words: string }>()
  useEffect(() => {
    show = set
    const stop = window.shikaki.listen((...[kind, data]) => {
      if (kind !== 'loginsChanged') return
      const { kept, failed } = data
      if (kept)
        toast(
          tr('loginKept').replace('{site}', () => kept),
          { kind: 'done' }
        )
      if (failed) toast(tr(failed === 'Full' ? 'loginsFull' : 'loginNotKept'), { kind: 'error' })
    })
    return () => {
      show = undefined
      stop()
    }
  }, [])
  return open && <Logins words={open.words} close={() => set(undefined)} />
}
const nameOf = (x: SavedLogin) => x.user || tr('loginNoName')
/** The names for this site, right at the address. */
export async function keyMenu(target: Element, at: PageAt, url: string) {
  const { origin } = new URL(url)
  const book = await window.shikaki.call('logins').catch(() => undefined)
  const here = (book?.logins ?? []).filter((x) => x.site === origin)
  const fill = async (id: number) => {
    const done = await window.shikaki.call('fillLogin', { ...at, id }).catch(() => false)
    if (!done) toast(tr('loginNoField'))
  }
  openMenu(target, [
    ...here
      .filter((x) => x.realm === undefined)
      .map((x) => ({
        label: nameOf(x),
        id: 'login-' + x.id,
        icon: <KeyRound />,
        detail: tr('loginFill'),
        run: () => void fill(x.id)
      })),
    '-',
    { label: tr('logins'), id: 'loginsHere', icon: <Search />, run: () => openLogins(siteName(url)) }
  ])
}

function Logins({ words: first, close }: { words: string; close: () => void }) {
  const { call } = window.shikaki
  const [book, setBook] = useState<LoginBook>()
  const [words, setWords] = useState(first)
  const [edited, edit] = useState<number | 'new'>()
  const [seen, setSeen] = useState<{ id: number; password: string }>()
  const hide = useRef(0)
  useEffect(() => {
    call('logins')
      .then(setBook)
      .catch(() => toast(tr('failed'), { kind: 'error' }))
    return () => clearTimeout(hide.current)
  }, [])
  async function change(request: Request<'login'>) {
    try {
      setBook(await call('login', request))
      return true
    } catch (e) {
      const twice = e instanceof Error && /Twice/.test(e.message)
      toast(tr(twice ? 'loginTwice' : 'failed'), { kind: 'error' })
      return false
    }
  }
  async function reveal(x: SavedLogin, how: 'show' | 'copy') {
    try {
      const why = tr('loginWhy').replace('{site}', () => siteName(x.site))
      const password = await call('openLogin', { id: x.id, how, why })
      if (how === 'copy') return toast(tr('loginCopied'), { kind: 'done' })
      setSeen({ id: x.id, password })
      clearTimeout(hide.current)
      hide.current = window.setTimeout(() => setSeen(undefined), 30000)
    } catch {
      toast(tr('loginNotShown'), { kind: 'error' })
    }
  }
  async function save() {
    if (!(await verify(tr('loginsSaveAsk'), true, tr('loginsSaveNow'), tr('cancelChoice'), true))) return
    try {
      if (await call('saveLogins', { why: tr('loginsSave') })) toast(tr('saved'), { kind: 'done' })
    } catch {
      toast(tr('loginNotShown'), { kind: 'error' })
    }
  }
  async function begin() {
    if (!(await verify(tr('loginsLostAsk'), true, tr('clearNow'), tr('cancelChoice'), true))) return
    await call('clearBrowser', { what: ['logins'] }).catch(() => undefined)
    setBook(await call('logins').catch(() => undefined))
  }
  const wanted = plain(words).split(/\s+/).filter(Boolean)
  const list = (book?.logins ?? [])
    .filter((x) => wanted.every((w) => plain(x.site + '\n' + x.user).includes(w)))
    .sort((a, b) => siteName(a.site).localeCompare(siteName(b.site)) || a.user.localeCompare(b.user))
  const menu = (x: SavedLogin) => [
    !!x.user && {
      label: tr('loginCopyName'),
      id: 'copyLoginName',
      icon: <UserRound />,
      run: () =>
        void call('copy', { code: x.user })
          .then(() => toast(tr('copied'), { kind: 'done' }))
          .catch(() => toast(tr('failed'), { kind: 'error' }))
    },
    { label: tr('edit'), id: 'editLogin', icon: <Pencil />, run: () => edit(x.id) },
    '-' as const,
    {
      label: tr('dropMark'),
      id: 'removeLogin',
      icon: <Trash2 />,
      danger: true,
      run: () =>
        void change({ do: 'remove', id: x.id }).then(
          (done) =>
            done &&
            toast(tr('removed'), {
              action: { label: tr('undoRemove'), run: () => void change({ do: 'back' }) }
            })
        )
    }
  ]
  return (
    <Modal title={tr('logins')} close={close} wide id="logins">
      {!book ? (
        <div className="loginsWait" />
      ) : book.trouble ? (
        <div className="paneEmpty">
          <TriangleAlert />
          <b>{tr(book.trouble === 'NoKey' ? 'loginsNoKey' : 'loginsLocked')}</b>
          <p>{tr(book.trouble === 'NoKey' ? 'loginsNoKeyHelp' : 'loginsLockedHelp')}</p>
          {book.trouble === 'Locked' && (
            <button className="danger" onClick={() => void begin()}>
              {tr('loginsLost')}
            </button>
          )}
        </div>
      ) : (
        <div className="loginsBox">
          <header>
            <label className="shelfSearch">
              <Search />
              <input
                type="search"
                aria-label={tr('loginsSearch')}
                placeholder={tr('loginsSearch')}
                value={words}
                onChange={(e) => setWords(e.target.value)}
              />
            </label>
            <button data-id="addLogin" onClick={() => edit('new')}>
              <Plus />
              {tr('add')}
            </button>
            <button
              className="iconButton"
              data-id="loginsMore"
              title={tr('bringOrSave')}
              onClick={(e) =>
                openMenu(e, [
                  {
                    label: tr('bringIn'),
                    id: 'bringLogins',
                    icon: <Import />,
                    run: () => {
                      close()
                      openBring()
                    }
                  },
                  book.proof && {
                    label: tr('loginsSave'),
                    id: 'saveLogins',
                    icon: <FileDown />,
                    disabled: !book.logins.length,
                    run: () => void save()
                  }
                ])
              }
            >
              <FolderInput />
            </button>
          </header>
          {edited === 'new' && <LoginForm change={change} close={() => edit(undefined)} />}
          {list.length ? (
            <ul className="loginsList">
              {list.map((x) =>
                edited === x.id ? (
                  <li key={x.id}>
                    <LoginForm login={x} change={change} close={() => edit(undefined)} />
                  </li>
                ) : (
                  <li key={x.id}>
                    <SiteIcon url={x.site} />
                    <span className="grow">
                      <b className="clip">
                        <Lit text={x.site.replace(/^https:\/\/(?:www\.)?/, '')} words={words} />
                        {x.realm !== undefined && <small title={x.realm}>{tr('loginDoor')}</small>}
                      </b>
                      <span>
                        <span className="clip">
                          {x.user ? <Lit text={x.user} words={words} /> : tr('loginNoName')}
                        </span>
                        {seen?.id === x.id && <code>{seen.password}</code>}
                      </span>
                    </span>
                    {book.proof && (
                      <>
                        <button
                          className="iconButton"
                          data-id="showLogin"
                          aria-pressed={seen?.id === x.id}
                          title={tr(seen?.id === x.id ? 'loginHide' : 'loginShow')}
                          onClick={() => (seen?.id === x.id ? setSeen(undefined) : void reveal(x, 'show'))}
                        >
                          {seen?.id === x.id ? <EyeOff /> : <Eye />}
                        </button>
                        <button
                          className="iconButton"
                          data-id="copyLogin"
                          title={tr('loginCopy')}
                          onClick={() => void reveal(x, 'copy')}
                        >
                          <Copy />
                        </button>
                      </>
                    )}
                    <button
                      className="iconButton"
                      data-id="loginMore"
                      title={tr('more')}
                      onClick={(e) => openMenu(e, menu(x))}
                    >
                      <Ellipsis />
                    </button>
                  </li>
                )
              )}
            </ul>
          ) : (
            edited !== 'new' && (
              <div className="paneEmpty">
                <KeyRound />
                <b>{tr(book.logins.length ? 'loginsNone' : 'loginsEmpty')}</b>
                {!book.logins.length && <p>{tr('loginsEmptyHelp')}</p>}
              </div>
            )
          )}
          <footer>
            <label>
              <input
                type="checkbox"
                role="switch"
                data-id="askLogins"
                checked={!book.off}
                onChange={(e) => void change({ do: 'turn', off: !e.target.checked })}
              />
              {tr('loginsAsk')}
            </label>
            {!!book.never.length && (
              <details>
                <summary>{tr('loginsNever').replace('{n}', () => String(book.never.length))}</summary>
                <ul>
                  {book.never.map((site) => (
                    <li key={site}>
                      <span className="clip">{site.replace(/^https:\/\//, '')}</span>
                      <button
                        className="iconButton"
                        title={tr('loginsAskAgain')}
                        onClick={() => void change({ do: 'ask', site, never: false })}
                      >
                        <X />
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {!book.proof && <p>{tr('loginsNoProof')}</p>}
          </footer>
        </div>
      )}
    </Modal>
  )
}
function LoginForm({
  login,
  change,
  close
}: {
  login?: SavedLogin
  change: (request: Request<'login'>) => Promise<boolean>
  close: () => void
}) {
  const [site, setSite] = useState('')
  const [user, setUser] = useState(login?.user ?? '')
  const [password, setPassword] = useState('')
  const [open, setOpen] = useState(false)
  const address = /^[a-z]+:\/\//i.test(site.trim()) ? site.trim() : 'https://' + site.trim()
  const safe = login || /^https:\/\/[^\s/.]+\.[^\s]+$|^https?:\/\/(?:localhost|127\.0\.0\.1)\b/i.test(address)
  return (
    <form
      className="loginForm"
      onSubmit={(e) => {
        e.preventDefault()
        void change(
          login
            ? { do: 'edit', id: login.id, user: user.trim(), ...(password && { password }) }
            : { do: 'add', site: address, user: user.trim(), password }
        ).then((done) => done && close())
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
    >
      {login ? (
        <b className="clip">{login.site.replace(/^https:\/\//, '')}</b>
      ) : (
        <label>
          {tr('loginSite')}
          <input
            autoFocus
            data-id="loginSite"
            placeholder={'example.com'}
            spellCheck={false}
            value={site}
            onChange={(e) => setSite(e.target.value)}
          />
        </label>
      )}
      <label>
        {tr('userName')}
        <input
          autoFocus={!!login}
          data-id="loginUser"
          autoComplete="off"
          spellCheck={false}
          maxLength={500}
          value={user}
          onChange={(e) => setUser(e.target.value)}
        />
      </label>
      <label>
        {tr('password')}
        <span>
          <input
            type={open ? 'text' : 'password'}
            data-id="loginPassword"
            autoComplete="new-password"
            maxLength={1000}
            placeholder={login ? tr('loginSame') : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            className="iconButton"
            title={tr(open ? 'loginHide' : 'loginShow')}
            onClick={() => setOpen(!open)}
          >
            {open ? <EyeOff /> : <Eye />}
          </button>
        </span>
      </label>
      <footer>
        <button type="button" onClick={close}>
          {tr('cancelChoice')}
        </button>
        <button className="primary" data-id="keepLogin" disabled={!safe || (!login && !password)}>
          {tr('save')}
        </button>
      </footer>
    </form>
  )
}
