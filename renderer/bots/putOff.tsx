import { useState } from 'react'
import { AlarmClock, CalendarClock, Clock } from 'lucide-react'
import { delays, furthest, quarter } from '../../core/bots/item'
import type { BotItem } from '../../shared/bots'
import { tr } from '../i18n'
import { localTime } from '../sessions/chatSchedule'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { soon } from './cause'

const names = { soon: 'offSoon', tomorrow: 'tomorrowMorning', monday: 'offMonday', week: 'offWeek' }
/** Lets the person choose until when something shall leave them alone. */
export function usePutOff(
  item: BotItem,
  { off, someday }: { off: (until: number) => Promise<unknown>; someday?: () => void }
) {
  const [picking, pick] = useState(false)
  return {
    choose: (at: Element) =>
      openMenu(at, [
        ...delays(Date.now()).map((x) => ({
          id: 'off-' + x.key,
          label: tr(names[x.key]),
          hint: soon(x.at),
          icon: <Clock />,
          run: () => void off(x.at)
        })),
        { id: 'off-pick', label: tr('offPick'), icon: <CalendarClock />, run: () => pick(true) },
        ...(someday ? ['-' as const, { id: 'off-someday', label: tr('offSomeday'), run: someday }] : [])
      ]),
    dialog: picking && <PickTime item={item} off={off} close={() => pick(false)} />
  }
}
function PickTime({
  item,
  off,
  close
}: {
  item: BotItem
  off: (until: number) => Promise<unknown>
  close: () => void
}) {
  const [text, setText] = useState(() =>
    localTime(new Date(item.until ?? delays(Date.now()).find((x) => x.key === 'tomorrow')!.at).toISOString())
  )
  const [busy, setBusy] = useState(false)
  const at = new Date(text).getTime()
  const ready = at > Date.now() && at <= Date.now() + furthest
  return (
    <Modal title={tr('offPick')} close={close} busy={busy} id="offPick">
      <form
        className="dialogForm"
        onSubmit={(e) => {
          e.preventDefault()
          if (!ready || busy) return
          setBusy(true)
          void off(at).then((done) => {
            setBusy(false)
            if (done) close()
          })
        }}
      >
        <p className="offWhat clip">{item.title}</p>
        <input
          type="datetime-local"
          data-id="offTime"
          aria-label={tr('offPick')}
          required
          step={quarter / 1000}
          // Steps are counted from here, so it has to be a full quarter as well.
          min={localTime(new Date(Math.ceil(Date.now() / quarter) * quarter).toISOString())}
          max={localTime(new Date(Date.now() + furthest).toISOString())}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <p className="routineTimes" data-bad={!ready} aria-live="polite">
          {ready ? tr('offBack').replace('{time}', soon(at)) : tr('offNever')}
        </p>
        <div className="modalFoot">
          <span className="grow" />
          <button type="button" onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button type="submit" className="primary" data-id="offSave" disabled={!ready || busy}>
            {tr('itemLater')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
/** Beside a question or a suggestion: not now, but do come back. */
export function PutOff({ item, off }: { item: BotItem; off: (until: number) => Promise<unknown> }) {
  const { choose, dialog } = usePutOff(item, { off })
  return (
    <>
      <button
        className="iconButton"
        data-id="itemOff"
        title={tr('itemLater')}
        aria-haspopup="menu"
        onClick={(e) => choose(e.currentTarget)}
      >
        <AlarmClock />
      </button>
      {dialog}
    </>
  )
}
