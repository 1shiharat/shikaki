import { useState } from 'react'
import { CalendarClock, Download, Pin, PinOff, X } from 'lucide-react'
import { learning, limits, ownKinds, type Memory, type OwnKind } from '../../core/knowledge/model'
import type { Kept } from '../../shared/knowledge'
import type { Run } from '../../shared/model'
import { locale, tr } from '../i18n'
import { Group, Row, Switch } from '../settings/parts'
import { openMenu } from '../shell/menu'
import { Bring } from './bring'
import { AddMemory, kindLabels, MemoryRow, OfferRow } from './memories'
import { learnLabels } from './place'
import { forget, useOwn } from './usePlace'

const day = 86400000
/** What every conversation knows about the person, whatever folder and AI it uses. */
export function OwnMemory({ run, kept }: { run: Run; kept?: Kept }) {
  const { view, act } = useOwn(run, kept)
  const [bringing, bring] = useState(false)
  if (!view) return <div className="keptWait" role="status" aria-label={tr('loading')} />
  const { habits, memories, proposed, used } = view
  const keep = (id: number) => (value?: { kind: Memory['kind']; body: string }) =>
    act({ do: 'keep', id, ...(value && { kind: value.kind as OwnKind, body: value.body }) })
  const learn = (change: Partial<typeof habits>) => act({ do: 'learn', ...habits, ...change })
  const until = (e: React.MouseEvent, x: Memory) =>
    openMenu(
      e,
      [null, 1, 7, 30, 90].map((n) => ({
        label: n === null ? tr('untilNever') : tr('untilDays').replace('{n}', String(n)),
        checked: n === null ? !x.until : false,
        run: () => void act({ do: 'until', id: x.id, time: n === null ? null : Date.now() + n * day })
      }))
    )
  return (
    <>
      {proposed.length > 0 && (
        <Group title={tr('offers')} help={tr('offersHelp')} id="ownOffers">
          <ul className="offerList">
            {proposed.map((x) => (
              <OfferRow
                key={x.id}
                item={x}
                keep={keep(x.id)}
                dismiss={() => act({ do: 'dismiss', id: x.id })}
              />
            ))}
          </ul>
        </Group>
      )}
      <Group
        title={tr('ownMemories')}
        help={tr('ownMemoriesHelp')}
        id="ownMemories"
        action={
          <span className="keptRoom" title={tr('ownRoom')}>
            <i aria-hidden="true">
              <b style={{ width: Math.min(100, (used / limits.ownTotal) * 100) + '%' }} />
            </i>
            <small className="tabular">
              {used.toLocaleString(locale)} / {limits.ownTotal.toLocaleString(locale)}
            </small>
          </span>
        }
      >
        {memories.length > 0 && (
          <ul className="memoryList">
            {memories.map((x) => (
              <MemoryRow
                key={x.id}
                item={x}
                change={keep(x.id)}
                mark={x.pinned && <Pin aria-label={tr('pinned')} />}
              >
                <button
                  className="iconButton"
                  title={tr(x.pinned ? 'unpin' : 'memoryPin')}
                  aria-pressed={x.pinned}
                  onClick={() => void act({ do: 'pin', id: x.id, on: !x.pinned })}
                >
                  {x.pinned ? <PinOff /> : <Pin />}
                </button>
                <button className="iconButton" title={tr('memoryUntil')} onClick={(e) => until(e, x)}>
                  <CalendarClock />
                </button>
                <button
                  className="iconButton"
                  data-id="forgetMemory"
                  title={tr('forget')}
                  onClick={() => void forget(act, x.id)}
                >
                  <X />
                </button>
              </MemoryRow>
            ))}
          </ul>
        )}
        <AddMemory own add={({ kind, body }) => act({ do: 'add', kind: kind as OwnKind, body })} />
      </Group>
      <Group title={tr('learnOwn')} help={tr('learnOwnHelp')}>
        <Row label={tr('learnHow')} help={tr('learnHowHelp')} control>
          <select
            data-id="ownLearning"
            value={habits.mode}
            onChange={(e) => void learn({ mode: learning.find((x) => x === e.target.value) ?? 'suggest' })}
          >
            {learning.map((x) => (
              <option key={x} value={x}>
                {tr(learnLabels[x])}
              </option>
            ))}
          </select>
        </Row>
        {ownKinds.map((x) => (
          <Switch
            key={x}
            label={tr(kindLabels[x])}
            help={tr(kindLabels[x] + 'Help')}
            disabled={habits.mode === 'off'}
            checked={habits.kinds.includes(x)}
            change={(on) =>
              void learn({ kinds: ownKinds.filter((y) => (y === x ? on : habits.kinds.includes(y))) })
            }
          />
        ))}
      </Group>
      <Group>
        <Row label={tr('bringMemory')} help={tr('bringMemoryHelp')} icon={<Download />}>
          <button data-id="bringMemory" onClick={() => bring(true)}>
            {tr('bringStart')}
          </button>
        </Row>
      </Group>
      {bringing && (
        <Bring run={run} take={(items) => act({ do: 'take', items })} close={() => bring(false)} />
      )}
    </>
  )
}
