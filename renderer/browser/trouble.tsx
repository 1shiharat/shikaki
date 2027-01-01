import { useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MessageSquarePlus, TriangleAlert } from 'lucide-react'
import type { PageAt, PageTrouble } from '../../shared/browser'
import { tr } from '../i18n'
import { toast } from '../shell/toast'

/** In words an agent can use. What the page wrote stays fenced off from what the person says. */
export function toldOf(url: string, list: PageTrouble[]) {
  const lines = list.map(
    (x) =>
      x.text.replace(/`{3,}/g, '``') + (x.at && `\n    ${x.at}`) + (x.times > 1 ? `\n    ×${x.times}` : '')
  )
  return tr('errorsFrom').replace('{url}', () => url) + '\n```\n' + lines.join('\n') + '\n```'
}
/** Errors of a page under development, one step away from the agent that can mend them. */
export function Troubles({
  at,
  url,
  count,
  annotate
}: {
  at: PageAt
  url: string
  count: number
  annotate: (text: string) => void
}) {
  const [list, setList] = useState<PageTrouble[]>([])
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  function tell(some: PageTrouble[]) {
    annotate(toldOf(url, some))
    toast(tr('draftAdded'), { kind: 'done' })
    box.current?.hidePopover()
  }
  return (
    <>
      <button
        ref={button}
        className="troubleMark tabular"
        data-id="pageErrors"
        title={tr('pageErrors')}
        aria-label={tr('pageErrors') + ' ' + count}
        popoverTarget={id}
      >
        <TriangleAlert />
        <span key={count}>{count}</span>
      </button>
      {createPortal(
        <div
          popover="auto"
          id={id}
          ref={box}
          className="downloadPanel troublePanel"
          aria-label={tr('pageErrors')}
          onToggle={(e) => {
            if (e.newState !== 'open') return
            const spot = button.current!.getBoundingClientRect()
            const panel = e.currentTarget
            panel.style.top = spot.bottom + 6 + 'px'
            panel.style.left =
              Math.max(8, Math.min(spot.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 8)) + 'px'
            void window.shikaki
              .call('pageErrors', at)
              .then(setList)
              .catch(() => setList([]))
          }}
        >
          <header>
            <b>{tr('pageErrors')}</b>
            <button data-id="tellErrors" disabled={!list.length} onClick={() => tell(list)}>
              <MessageSquarePlus />
              {tr('errorsToTalk')}
            </button>
          </header>
          <ul>
            {list.map((x) => (
              <li key={x.text + x.at}>
                <div>
                  <code>{x.text}</code>
                  <small title={x.at}>
                    {x.at.replace(/^https?:\/\/[^/]+/, '')}
                    {x.times > 1 && <span className="tabular"> ×{x.times}</span>}
                  </small>
                </div>
                <button className="iconButton" title={tr('errorToTalk')} onClick={() => tell([x])}>
                  <MessageSquarePlus />
                </button>
              </li>
            ))}
          </ul>
        </div>,
        document.body
      )}
    </>
  )
}
