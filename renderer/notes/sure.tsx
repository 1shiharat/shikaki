import { useEffect, useRef } from 'react'
import { tr } from '../i18n'

/** Asks before something goes that cannot be brought back. */
export function Sure(props: { text: string; yes: string; go: () => void; leave: () => void }) {
  const no = useRef<HTMLButtonElement>(null)
  useEffect(() => no.current?.focus(), [])
  return (
    <div className="noteSure" role="alertdialog" aria-label={props.text}>
      <div>
        <p>{props.text}</p>
        <button ref={no} className="noteText" onClick={props.leave}>
          {tr('cancelChoice')}
        </button>
        <button className="noteText noteMain noteBad" data-id="note-sure" onClick={props.go}>
          {props.yes}
        </button>
      </div>
    </div>
  )
}
