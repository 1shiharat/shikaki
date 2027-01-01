import './bridge'
import './style.css'
import { useEffect, useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QrCode, Unplug } from 'lucide-react'
import { dark, light } from '../shared/theme'
import { tr } from '../renderer/i18n'
import { ToastHost } from '../renderer/shell/toast'
import { Home } from './home'
import { Start } from './start'
import { Talk } from './talk'
import { useDesk } from './useDesk'

function useMedia(query: string) {
  const [on, set] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const list = matchMedia(query)
    const change = () => set(list.matches)
    list.addEventListener('change', change)
    return () => list.removeEventListener('change', change)
  }, [query])
  return on
}
/** The look follows the phone. */
function useLook() {
  const night = useMedia('(prefers-color-scheme: dark)')
  const still = useMedia('(prefers-reduced-motion: reduce)')
  useLayoutEffect(() => {
    const root = document.documentElement
    for (const [key, value] of Object.entries(night ? dark : light))
      if (typeof value === 'string') root.style.setProperty('--' + key, value)
    root.dataset.scheme = night ? 'dark' : 'light'
    document.body.classList.toggle('reduce', still)
  }, [night, still])
}
/** The keyboard takes a part of the screen, and not every browser tells the page. */
function useHeight() {
  useLayoutEffect(() => {
    const view = window.visualViewport
    if (!view) return
    const fit = () => {
      // While one zooms in, the page keeps its size.
      if (view.scale > 1.01) return
      document.documentElement.style.setProperty('--tall', Math.round(view.height) + 'px')
      if (view.offsetTop) window.scrollTo(0, 0)
    }
    fit()
    view.addEventListener('resize', fit)
    return () => view.removeEventListener('resize', fit)
  }, [])
}
type Place = { sid?: number; deep?: boolean }
const placeOf = (state: unknown): Place => (state && typeof state === 'object' ? state : {})
function App() {
  useLook()
  useHeight()
  const wide = useMedia('(min-width: 820px)')
  const [place, setPlace] = useState(() => placeOf(history.state))
  const [starting, start] = useState(false)
  const desk = useDesk(place.sid)
  useEffect(() => {
    const move = (e: PopStateEvent) => setPlace(placeOf(e.state))
    window.addEventListener('popstate', move)
    return () => window.removeEventListener('popstate', move)
  }, [])
  function open(sid: number) {
    if (sid === place.sid) return
    // The gesture of the phone for going back leads to the list, however many were opened.
    const next = { sid, deep: true }
    if (place.sid === undefined) history.pushState(next, '')
    else history.replaceState({ ...next, deep: place.deep }, '')
    setPlace(placeOf(history.state))
  }
  function back() {
    if (place.deep) return history.back()
    history.replaceState(null, '')
    setPlace({})
  }
  const { list, line } = desk
  const waiting = list?.waiting.length ?? 0
  useEffect(() => {
    document.title = (waiting ? `(${waiting}) ` : '') + 'Shikaki'
  }, [waiting])
  if (line === 'over')
    return (
      <main className="phoneOver">
        {list ? <Unplug /> : <QrCode />}
        <h1>{tr(list ? 'phoneOver' : 'phonePair')}</h1>
        <p>{tr('phoneOverHelp')}</p>
      </main>
    )
  if (!list)
    return (
      <main className="phoneOver" role="status">
        <i className="spinner" />
        <p>{tr(line === 'lost' ? 'phoneLost' : 'phoneBegin')}</p>
        {line === 'lost' && <small>{tr('phoneLostHelp')}</small>}
      </main>
    )
  const held = place.sid === undefined ? undefined : desk.talks.get(place.sid)
  return (
    <div className="phone" data-wide={wide} data-open={place.sid !== undefined}>
      {line === 'lost' && (
        <p className="phoneLine" role="status">
          <i className="spinner" />
          {tr('phoneLost')}
        </p>
      )}
      <div className="phoneSides">
        {(wide || place.sid === undefined) && (
          <Home list={list} chosen={place.sid} open={open} start={() => start(true)} />
        )}
        {place.sid !== undefined && (
          <Talk
            key={place.sid + ':' + !!held}
            {...{ list, held, open, back, wide }}
            sid={place.sid}
            on={line === 'on'}
          />
        )}
        {wide && place.sid === undefined && <div className="phoneNone">{tr('phonePick')}</div>}
      </div>
      {starting && (
        <Start
          list={list}
          near={list.talks.find((t) => t.id === place.sid)?.project}
          close={() => start(false)}
          begun={(sid) => {
            start(false)
            open(sid)
          }}
        />
      )}
      <ToastHost />
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
