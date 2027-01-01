import './bridge'
import './quick.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowUp, FolderLock, Folder, PanelTopOpen, Scan, SquarePen, X } from 'lucide-react'
import { mostPictures } from '../shared/presence'
import type { PhoneList } from '../shared/phone'
import { language, tr } from '../renderer/i18n'
import { init, useTheme } from '../renderer/settings/preferences'
import { preferencesStore as storage } from '../renderer/shell/preferences'
import { toast, ToastHost } from '../renderer/shell/toast'
import { TooltipHost } from '../renderer/shell/tooltip'
import { ask, near } from './bridge'
import { useFolders } from './folders'
import { sayWhy } from './say'
import { Body } from './talk'
import { useDesk } from './useDesk'

const quick = near!
const canGrab = /^(?:Mac|Win)/.test(navigator.platform)
/** The look and the language of the window, also when they change while this one is open. */
function useLook() {
  const [preferences, setPreferences] = useState(init)
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === 'lang') language(storage.getItem('lang') || 'ja')
      if (e.key === 'lang' || e.key === 'options') setPreferences(init())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const theme = useTheme(preferences)
  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.fontSize = (theme.size || 14) + 'px'
    for (const [key, value] of Object.entries(theme))
      if (key !== 'terminal') root.style.setProperty('--' + key, value + (key === 'space' ? 'px' : ''))
    root.dataset.scheme = parseInt(String(theme.bg).slice(1, 3), 16) < 128 ? 'dark' : 'light'
    document.body.classList.toggle('reduce', !!preferences.reduce)
  }, [theme, preferences.reduce])
}
function App() {
  useLook()
  const [sid, setSid] = useState<number>()
  const { list, talks, line } = useDesk(sid)
  // What was written stays when the window is put away, and empty it leaves by itself.
  const empty = useRef(true)
  useEffect(() => {
    quick.listen((kind) => {
      if (kind === 'left' && empty.current) void quick.act('hide', {})
      if (kind === 'shown') document.querySelector<HTMLTextAreaElement>('textarea')?.focus()
    })
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      void quick.act('hide', {})
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  function go(next?: number) {
    setSid(next)
    empty.current = next === undefined
    void quick.act('grow', { on: next !== undefined })
  }
  const held = sid === undefined ? undefined : talks.get(sid)
  return (
    <div className="quick" data-open={sid !== undefined}>
      {sid === undefined ? (
        <Ask
          list={list}
          begun={go}
          wrote={(some) => {
            empty.current = !some
          }}
        />
      ) : (
        <>
          <header className="quickTop">
            <b className="clip">{held?.chat?.title || tr('new')}</b>
            <button data-id="goOn" onClick={() => void quick.act('open', { sid }).then(() => go())}>
              <PanelTopOpen />
              {tr('quickGoOn').replace('{name}', 'Shikaki')}
            </button>
            <button className="iconButton" data-id="another" title={tr('new')} onClick={() => go()}>
              <SquarePen />
            </button>
            <Close />
          </header>
          <main className="phoneTalk">
            {held?.chat && list ? (
              <Body
                key={sid}
                {...{ sid, list, held }}
                chat={held.chat}
                bot={undefined}
                since={list.talks.find((t) => t.id === sid)?.since}
                on={line === 'on'}
                wide
                open={(id) => void quick.act('open', { sid: id })}
                back={() => go()}
              />
            ) : (
              <div className="phoneWait">
                <i className="spinner" />
              </div>
            )}
          </main>
        </>
      )}
      <TooltipHost />
      <ToastHost />
    </div>
  )
}
const Close = () => (
  <button
    className="iconButton"
    data-id="hide"
    title={tr('close')}
    data-keys="esc"
    onClick={() => void quick.act('hide', {})}
  >
    <X />
  </button>
)
/** One field, the folder it is for, and what goes with it. */
function Ask({
  list,
  begun,
  wrote
}: {
  list?: PhoneList
  begun: (sid: number) => void
  wrote: (some: boolean) => void
}) {
  const folders = useFolders(list ?? { talks: [], projects: [] })
  const [chosen, choose] = useState(() => Number(storage.getItem('quickFolder')) || 0)
  const folder = folders.some((x) => x.id === chosen) ? chosen : folders[0]?.id
  const [text, setText] = useState(() => sessionStorage.getItem('draft:new') ?? '')
  const [shots, setShots] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const key = useRef('')
  useEffect(() => {
    box.current?.focus()
  }, [])
  useEffect(() => {
    wrote(!!text.trim() || shots.length > 0 || sending)
  }, [text, shots, sending])
  function write(value: string) {
    key.current = ''
    setText(value)
    sessionStorage.setItem('draft:new', value)
  }
  const attach = (picture: string) => {
    key.current = ''
    setShots((old) => [...old, picture].slice(0, mostPictures))
  }
  async function grab() {
    wrote(true)
    const { picture, trouble } = await quick.act('grab', {})
    if (picture) attach(picture)
    else wrote(!!text.trim() || shots.length > 0)
    if (trouble)
      toast(tr(trouble === 'denied' ? 'grabDenied' : 'grabMissing'), {
        kind: 'error',
        ...(trouble === 'denied' && {
          action: { label: tr('grabAllow'), run: () => void quick.act('allowGrab', {}) }
        })
      })
    box.current?.focus()
  }
  async function send() {
    if (sending || !folder || !text.trim()) return
    setSending(true)
    try {
      const sid = await ask(
        'create',
        { project: folder, body: text, key: (key.current ||= crypto.randomUUID()) },
        undefined,
        shots
      )
      sessionStorage.removeItem('draft:new')
      begun(sid)
    } catch (e) {
      sayWhy(e, true)
      setSending(false)
    }
  }
  if (list && !folders.length)
    return (
      <div className="quickNone">
        <FolderLock />
        <p>{tr('phoneNoFolder')}</p>
        <button className="primary" onClick={() => void quick.act('open', {})}>
          {tr('openApp').replace('{name}', 'Shikaki')}
        </button>
        <Close />
      </div>
    )
  return (
    <form
      className="quickAsk"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
      onPaste={(e) => {
        const image = [...e.clipboardData.files].find((x) => /^image\/(?:png|jpeg|webp)$/.test(x.type))
        if (!image) return
        e.preventDefault()
        const reader = new FileReader()
        reader.onload = () => attach(String(reader.result))
        reader.readAsDataURL(image)
      }}
    >
      <textarea
        ref={box}
        rows={2}
        maxLength={20000}
        aria-label={tr('quickHint')}
        placeholder={tr('quickHint')}
        value={text}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          void send()
        }}
      />
      <Close />
      <div className="quickBar">
        <label className="quickFolder" title={tr('phoneFolder')}>
          <Folder />
          <select
            data-id="folder"
            aria-label={tr('phoneFolder')}
            value={folder ?? ''}
            onChange={(e) => {
              choose(Number(e.target.value))
              storage.setItem('quickFolder', e.target.value)
              box.current?.focus()
            }}
          >
            {folders.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        {canGrab && (
          <button
            type="button"
            className="iconButton"
            data-id="grab"
            title={tr('grabPart')}
            disabled={shots.length >= mostPictures}
            onClick={() => void grab()}
          >
            <Scan />
          </button>
        )}
        <span className="quickShots">
          {shots.map((src, i) => (
            <button
              type="button"
              key={i}
              title={tr('detach')}
              onClick={() => {
                key.current = ''
                setShots((old) => old.filter((_, at) => at !== i))
              }}
            >
              <img alt="" src={src} />
              <X />
            </button>
          ))}
        </span>
        <button
          className="primary sendButton"
          data-id="send"
          title={tr('send')}
          data-keys="⏎"
          disabled={!text.trim() || !folder || sending}
        >
          {sending ? <i className="spinner" /> : <ArrowUp />}
        </button>
      </div>
    </form>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
