import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { plainLine } from '../../core/text/markdown'
import type { ThreadSummary } from '../../shared/model'
import { locale, providerName, tr } from '../i18n'
import { ProviderMark } from '../shell/providerMark'
import type { State } from './rows'
import { StateMark } from './state'

export type Peeked = { thread: ThreadSummary; state: State; folder?: string; top: number }
/** Waits a moment before it shows a conversation, and follows at once from row to row. */
export function usePeek() {
  const [shown, show] = useState<Peeked>()
  const timer = useRef(0)
  const hide = () => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => show(undefined), 80)
  }
  useEffect(() => {
    const away = () => {
      clearTimeout(timer.current)
      show(undefined)
    }
    const all = ['pointerdown', 'keydown', 'scroll', 'dragstart'] as const
    for (const name of all) document.addEventListener(name, away, true)
    window.addEventListener('blur', away)
    return () => {
      clearTimeout(timer.current)
      for (const name of all) document.removeEventListener(name, away, true)
      window.removeEventListener('blur', away)
    }
  }, [])
  const peek = (next: Peeked) => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => show(next), shown ? 40 : 450)
  }
  return { shown, peek, hide }
}
/** What a one line row leaves out: the last words, the folder, the AI and the time. */
export function TalkCard({ thread: t, state, folder, top }: Peeked) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const card = box.current!
    if (!card.matches(':popover-open')) card.showPopover()
    const side = document.querySelector('.sidebar')!.getBoundingClientRect()
    const { height } = card.getBoundingClientRect()
    card.style.left = side.right + 6 + 'px'
    card.style.top = Math.max(8, Math.min(innerHeight - height - 8, top - 4)) + 'px'
  })
  return (
    <div className="talkCard" popover="manual" ref={box} aria-hidden="true">
      <b>{t.title || tr('new')}</b>
      <p>{plainLine(t.line || '') || tr('startHere')}</p>
      <small>
        <StateMark state={state} />
        {tr(state)}
        <span className="grow" />
        <ProviderMark name={t.provider} />
        <span className="clip">{[providerName(t.provider), folder].filter(Boolean).join(' · ')}</span>
      </small>
      <small>
        {new Date(t.updated).toLocaleString(locale, {
          month: 'short',
          day: 'numeric',
          weekday: 'short',
          hour: 'numeric',
          minute: '2-digit'
        })}
      </small>
    </div>
  )
}
