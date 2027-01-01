import { useRef, useState } from 'react'
import { FoldVertical } from 'lucide-react'
import type { Room, Run, Snapshot } from '../../shared/model'
import { locale, tr } from '../i18n'
import { useDismiss } from '../shell/dismiss'

/**
 * How full the memory of the conversation is: a ring beside the model, with the details behind it.
 * Agents that do not tell leave the ring empty, and the card says what the conversation has used.
 */
export function RoomRing({
  room,
  totals,
  sid,
  run,
  busy,
  canShorten
}: {
  room?: Room
  totals: Snapshot['totals']
  sid: number
  run: Run
  busy: boolean
  canShorten: boolean
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useDismiss(open, box, () => setOpen(false))
  const part = (value: number) => (room ? Math.min(100, Math.max(0, (value / room.max) * 100)) : 0)
  const used = part(room?.used ?? 0)
  // Not every agent tells what the conversation itself takes.
  const talk = room?.talk ?? room?.used ?? 0
  const level = used >= 90 ? 'full' : used >= 70 ? 'low' : 'fine'
  const percent = Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(used / 100)
  const count = (value: number) => Intl.NumberFormat(locale, { notation: 'compact' }).format(value)
  return (
    <div className="room" ref={box} data-level={level}>
      <button
        className="roomRing"
        data-id="room"
        aria-expanded={open}
        title={room ? tr('room') + ' · ' + percent : tr('totalUse')}
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6" />
          {room && (
            <circle cx="8" cy="8" r="6" pathLength="100" strokeDasharray={Math.max(used, 1.5) + ' 100'} />
          )}
        </svg>
        {level !== 'fine' && <span className="tabular">{percent}</span>}
      </button>
      {open && (
        <div className="roomCard" role="dialog" aria-label={tr(room ? 'room' : 'totalUse')}>
          {room && (
            <>
              <header>
                <b>{tr('room')}</b>
                <span className="tabular">{percent}</span>
              </header>
              <div className="roomBar" aria-hidden="true">
                <i style={{ width: part(talk) + '%' }} />
                <i style={{ width: part(room.used - talk) + '%' }} />
              </div>
              <dl>
                <div>
                  <dt>{tr(room.talk === undefined ? 'roomUsed' : 'roomTalk')}</dt>
                  <dd>{count(talk)}</dd>
                </div>
                {room.talk !== undefined && (
                  <div>
                    <dt>{tr('roomRest')}</dt>
                    <dd>{count(room.used - talk)}</dd>
                  </div>
                )}
                <div>
                  <dt>{tr('roomFree')}</dt>
                  <dd>{count(room.max - room.used)}</dd>
                </div>
              </dl>
            </>
          )}
          {totals.i != null && (
            <dl className="roomTotal" data-id="totalUse">
              <dt>{tr('totalUse')}</dt>
              <div>
                <dt>{tr('totalIn')}</dt>
                <dd>{count(totals.i)}</dd>
              </div>
              <div>
                <dt>{tr('totalOut')}</dt>
                <dd>{totals.o == null ? tr('unknown') : count(totals.o)}</dd>
              </div>
            </dl>
          )}
          {level !== 'fine' && <p>{tr(level === 'full' ? 'roomFull' : 'roomLow')}</p>}
          {canShorten && (
            <button
              data-id="shorten"
              disabled={busy}
              onClick={() => {
                setOpen(false)
                void run('send', { sid, body: '/compact' })
              }}
            >
              <FoldVertical />
              {tr('shorten')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
