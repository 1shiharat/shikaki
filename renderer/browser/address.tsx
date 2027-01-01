import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowRight,
  Eraser,
  Globe,
  KeyRound,
  Laptop,
  Lock,
  Search,
  Server,
  SquareArrowOutUpRight,
  Star,
  TriangleAlert,
  X
} from 'lucide-react'
import { destination, isSearch, local, siteName } from '../../core/browser/address'
import { askable, bare, suggest, type Hit, type Suggestions } from '../../core/browser/suggest'
import type { SitePowers } from '../../shared/browser'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { toast } from '../shell/toast'
import { powerIcons, powerNames } from './asks'
import { engineNames, useEngine } from './engine'
import { decode, Lit, SiteIcon, useIdeas } from './kept'
import { keyMenu } from './logins'
import { MarkStar } from './star'

export type OpenTab = { url: string; title: string; page: number }
/** The address as people read it: the site first, the rest behind it. */
function Shown({ url }: { url: string }) {
  if (!siteName(url)) return <span className="clip">{url}</span>
  const { pathname, search, hash } = new URL(url)
  const rest = pathname + search + hash
  return (
    <>
      <b>{siteName(url)}</b>
      {rest !== '/' && <span className="clip">{decode(rest)}</span>}
    </>
  )
}
type Typed = {
  /** What the person wrote, and what the field shows, which can be more. */
  text: string
  shown: string
  complete?: Suggestions['complete']
  hits: Hit[]
  /** The line chosen with the arrow keys. */
  at: number
  open: boolean
}
export function Address({
  sid,
  url,
  title,
  loading,
  field,
  tabs,
  open,
  openBeside,
  goTo,
  keys,
  page,
  quiet
}: {
  sid: number
  page: number
  /** What is typed here is not sent to anybody before it is finished. */
  quiet: boolean
  /** How many names are kept for this site. */
  keys: number
  url: string
  title: string
  loading: boolean
  field: React.RefObject<HTMLInputElement | null>
  /** The other pages of this conversation. */
  tabs: OpenTab[]
  open: (url: string, typed: boolean) => void
  openBeside: (url: string) => void
  goTo: (page: number) => void
}) {
  const { call } = window.shikaki
  const [typed, type] = useState<Typed>()
  const engine = useEngine()
  const ideas = useIdeas() && !quiet
  const form = useRef<HTMLFormElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  /** Servers of the terminals of this conversation, asked for once for each visit to the field. */
  const servers = useRef<number[]>([])
  const asked = useRef(0)
  const Icon = !url ? Search : local(url) ? Laptop : url.startsWith('https:') ? Lock : TriangleAlert
  const kind = !url
    ? 'searchOrUrl'
    : local(url)
      ? 'siteLocal'
      : url.startsWith('https:')
        ? 'siteSecure'
        : 'siteOpen'

  /** Finds what fits. An answer that comes late never moves a list the person is already using. */
  async function look(text: string, finish: boolean) {
    const mine = ++asked.current
    const places = await call('places', { typed: text.slice(0, 300) }).catch(() => [])
    const show = (words?: string[]) => {
      if (asked.current !== mine) return
      const from = { places, open: tabs, servers: servers.current, words }
      const { hits, complete } = suggest(text, from, { now: Date.now(), complete: finish })
      type((old) =>
        !old || old.text !== text || old.at >= 0
          ? old
          : { ...old, hits, complete, shown: complete?.text ?? text, open: true }
      )
    }
    show()
    if (!ideas || !askable(text)) return
    await new Promise((ok) => setTimeout(ok, 120))
    if (asked.current !== mine) return
    const words = await call('ideas', { typed: text, engine }).catch(() => [])
    if (words.length) show(words)
  }
  function write(e: React.ChangeEvent<HTMLInputElement>) {
    const text = e.target.value
    const native = e.nativeEvent as InputEvent
    const added = !/^(?:delete|insertFromPaste|insertFromDrop)/.test(native.inputType ?? '')
    const finish = added && !native.isComposing && e.target.selectionStart === text.length
    // The end that was proposed for the letters before stays while the person types along with it.
    const old = finish ? typed?.complete : undefined
    const along =
      !!old && old.text.length > text.length && old.text.toLowerCase().startsWith(text.toLowerCase())
    const complete = along ? { ...old, text: text + old.text.slice(text.length) } : undefined
    type({
      text,
      shown: complete?.text ?? text,
      complete,
      hits: typed?.hits ?? [],
      at: -1,
      open: !!text.trim() && !!typed?.open
    })
    if (text.trim()) void look(text, finish)
    else asked.current++
  }
  // The proposed end is selected, so that the next letter replaces it.
  useLayoutEffect(() => {
    const input = field.current
    if (!typed || !input || typed.at >= 0 || typed.shown.length <= typed.text.length) return
    if (document.activeElement === input) input.setSelectionRange(typed.text.length, typed.shown.length)
  }, [typed?.shown, typed?.text])

  const text = typed?.text.trim() ?? ''
  // Unless the address is finished for the person, the first line says what Enter does with their words.
  const plainly: Hit = isSearch(text)
    ? { kind: 'words', url: '', title: text }
    : { kind: 'been', url: destination(text, engine), title: '' }
  const same = (hit: Hit) => !!hit.url && hit.page === undefined && bare(hit.url) === bare(plainly.url)
  const lines = !typed
    ? []
    : typed.complete
      ? typed.hits
      : [typed.hits.find(same) ?? plainly, ...typed.hits.filter((x) => !same(x))].slice(0, 9)
  const showing = !!typed?.open && !!text
  useLayoutEffect(() => {
    const box = list.current
    if (!box) return
    if (!showing) return void (box.matches(':popover-open') && box.hidePopover())
    if (!box.matches(':popover-open')) box.showPopover()
    const at = form.current!.getBoundingClientRect()
    const width = Math.max(at.width, Math.min(420, innerWidth - 16))
    box.style.width = width + 'px'
    box.style.top = at.bottom + 5 + 'px'
    box.style.left = Math.max(8, Math.min(at.left, innerWidth - width - 8)) + 'px'
  }, [showing, lines.length])
  useEffect(() => {
    const away = () => field.current?.blur()
    window.addEventListener('resize', away)
    return () => window.removeEventListener('resize', away)
  }, [])

  function take(hit: Hit, beside = false) {
    asked.current++
    type(undefined)
    field.current?.blur()
    if (hit.page !== undefined && !beside) return goTo(hit.page)
    const next = hit.kind === 'words' ? destination(hit.title, engine) : hit.url
    if (!next) return
    if (beside) openBeside(next)
    else open(next, hit.kind !== 'words')
  }
  function enter(beside: boolean) {
    if (!typed) return
    if (typed.at >= 0) return take(lines[typed.at], beside)
    if (typed.complete) return take({ kind: 'been', title: '', url: typed.complete.url }, beside)
    if (text) return take(plainly, beside)
  }
  async function forget(hit: Hit) {
    await call('forgetHistory', { url: hit.url }).catch(() => undefined)
    if (!typed) return
    type({ ...typed, at: -1, complete: undefined, shown: typed.text })
    void look(typed.text, false)
  }
  function pressed(e: React.KeyboardEvent<HTMLInputElement>) {
    // While a word is being composed, these keys belong to the composing.
    if (e.nativeEvent.isComposing || !typed) return
    const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (move) {
      e.preventDefault()
      if (!typed.open) return void (text && look(typed.text, false))
      // Above the first line stands what was typed.
      const at = ((typed.at + 1 + move + lines.length + 1) % (lines.length + 1)) - 1
      const shown = at < 0 ? typed.text : lines[at].kind === 'words' ? lines[at].title : decode(lines[at].url)
      return type({ ...typed, at, shown, complete: undefined })
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      return enter(e.altKey || e.metaKey || e.ctrlKey)
    }
    if (e.key === 'Delete' && e.shiftKey && typed.at >= 0 && lines[typed.at].kind === 'been') {
      e.preventDefault()
      return void forget(lines[typed.at])
    }
    // What was proposed is accepted, and can be written on.
    if ((e.key === 'ArrowRight' || e.key === 'End') && typed.complete && typed.at < 0)
      return type({ ...typed, text: typed.shown, complete: undefined })
    if (e.key !== 'Escape') return
    e.stopPropagation()
    if (showing) {
      asked.current++
      return type({ ...typed, shown: typed.text, complete: undefined, at: -1, open: false })
    }
    type(undefined)
    e.currentTarget.blur()
  }

  async function clear(origin: string) {
    const question = tr('clearSiteAsk').replace('{host}', () => siteName(url))
    if (!(await verify(question, true, tr('clearNow'), tr('cancelChoice'), true))) return
    await call('clearBrowser', { what: ['signIns', 'sites'], origin })
      .then(() => toast(tr('cleared'), { kind: 'done' }))
      .catch(() => toast(tr('failed'), { kind: 'error' }))
  }
  async function site(e: React.MouseEvent) {
    const target = e.currentTarget
    const { origin } = new URL(url)
    const known = await call('sites').catch((): SitePowers[] => [])
    const powers = Object.entries(known.find((x) => x.origin === origin)?.powers ?? {}) as [
      keyof typeof powerNames,
      'allow' | 'block'
    ][]
    openMenu(target, [
      {
        label: tr(kind),
        id: 'siteNow',
        icon: <Icon />,
        detail: tr(
          kind === 'siteOpen' ? 'siteOpenHelp' : kind === 'siteSecure' ? 'siteSecureHelp' : 'siteLocalHelp'
        ),
        disabled: true,
        run: () => undefined
      },
      ...(powers.length ? (['-'] as const) : []),
      ...powers.map(([power, verdict]) => {
        const Power = powerIcons[power]
        return {
          label: tr(powerNames[power]),
          id: 'power-' + power,
          icon: <Power />,
          detail: tr(verdict === 'allow' ? 'powerAllowed' : 'powerBlocked'),
          run: () => void call('site', { origin, power }).catch(() => undefined)
        }
      }),
      '-',
      {
        label: tr('clearSite'),
        id: 'clearSite',
        icon: <Eraser />,
        detail: tr('clearSiteHelp'),
        run: () => void clear(origin)
      }
    ])
  }
  return (
    <form
      ref={form}
      className="addressBar"
      data-loading={loading}
      data-typing={!!typed}
      onSubmit={(e) => {
        e.preventDefault()
        enter(false)
      }}
    >
      <button
        type="button"
        className="siteMark"
        data-kind={kind}
        data-id="siteInfo"
        title={tr(kind)}
        disabled={!siteName(url)}
        onClick={(e) => void site(e)}
      >
        <Icon />
      </button>
      <input
        ref={field}
        className="browser-url"
        role="combobox"
        aria-label={tr('url')}
        aria-expanded={showing}
        aria-controls={id}
        aria-autocomplete="both"
        aria-activedescendant={typed && showing && typed.at >= 0 ? id + typed.at : undefined}
        placeholder={tr('searchOrUrl')}
        spellCheck={false}
        autoComplete="off"
        value={typed?.shown ?? url}
        onFocus={(e) => {
          type({ text: url, shown: url, hits: [], at: -1, open: false })
          e.target.select()
          void call('ports', { sid })
            .then((found) => {
              servers.current = found
            })
            .catch(() => undefined)
        }}
        onBlur={() => {
          asked.current++
          type(undefined)
        }}
        onChange={write}
        onKeyDown={pressed}
      />
      {!typed && url && (
        <span className="shownUrl" aria-hidden="true">
          <Shown url={url} />
        </span>
      )}
      {!typed && !!keys && (
        <button
          type="button"
          className="starButton"
          data-id="siteKeys"
          title={tr('loginsHere')}
          onClick={(e) => void keyMenu(e.currentTarget, { sid, page }, url)}
        >
          <KeyRound />
        </button>
      )}
      {!typed && siteName(url) && <MarkStar {...{ url, title }} />}
      {createPortal(
        <div
          popover="manual"
          ref={list}
          id={id}
          className="addressList"
          role="listbox"
          aria-label={tr('suggestions')}
          // The field keeps the focus while something here is pressed.
          onMouseDown={(e) => e.preventDefault()}
        >
          {typed &&
            showing &&
            lines.map((hit, i) => {
              const own = hit === plainly
              const Mark = hit.kind === 'server' ? Server : hit.kind === 'words' ? Search : Globe
              const address = hit.url && decode(bare(hit.url)).replace(/\/$/, '')
              return (
                <div
                  key={hit.kind + hit.url + hit.title}
                  id={id + i}
                  role="option"
                  className="suggestion"
                  data-kind={hit.kind}
                  aria-selected={typed.at === i || (typed.at < 0 && !i)}
                  onClick={(e) => take(hit, e.metaKey || e.ctrlKey)}
                  onAuxClick={(e) => e.button === 1 && take(hit, true)}
                >
                  {hit.url && hit.kind !== 'server' && !own ? <SiteIcon url={hit.url} /> : <Mark />}
                  <span className="clip">
                    {hit.title && (
                      <b>
                        <Lit text={hit.title} words={own ? '' : text} />
                      </b>
                    )}
                    {address && (
                      <span>
                        <Lit text={address} words={bare(text)} />
                      </span>
                    )}
                  </span>
                  {hit.kind === 'open' ? (
                    <small>
                      <SquareArrowOutUpRight />
                      {tr('goToTab')}
                    </small>
                  ) : hit.kind === 'server' ? (
                    <small>{tr('siteLocal')}</small>
                  ) : own && hit.kind === 'words' ? (
                    <small>{tr('searchIn').replace('{engine}', () => engineNames[engine])}</small>
                  ) : hit.kind === 'kept' ? (
                    <Star className="keptMark" aria-label={tr('bookmark')} />
                  ) : hit.kind === 'been' && !own ? (
                    <button
                      type="button"
                      className="iconButton"
                      tabIndex={-1}
                      title={tr('forgetPlace')}
                      onClick={(e) => {
                        e.stopPropagation()
                        void forget(hit)
                      }}
                    >
                      <X />
                    </button>
                  ) : (
                    own && <ArrowRight />
                  )}
                </div>
              )
            })}
        </div>,
        document.body
      )}
    </form>
  )
}
