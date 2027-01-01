import { useRef, useState } from 'react'
import { Lightbulb } from 'lucide-react'
import type { MemoryKind, OwnKind } from '../../core/knowledge/model'
import type { Kept } from '../../shared/knowledge'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { useDismiss } from '../shell/dismiss'
import { OfferRow } from './memories'
import { useOwn, usePlace } from './usePlace'

type Props = { run: Run; kept: Kept; project: number; showPlace: () => void; showOwn: () => void }
/** What the AI noticed in the conversation, to keep or to turn down without leaving it. */
export function Offers(props: Props) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const count = props.kept.offered + props.kept.offeredOwn
  useDismiss(open, box, () => setOpen(false))
  // The last answer closes the card by leaving nothing to ask.
  if (!count) return null
  return (
    <div className="offerBox" ref={box}>
      <button
        className="offerChip"
        data-id="offers"
        aria-expanded={open}
        title={tr('offersHelp')}
        onClick={() => setOpen(!open)}
      >
        <Lightbulb />
        <span className="clip">{tr('offers')}</span>
        <b key={count} className="tabular">
          {count}
        </b>
      </button>
      {open && <OfferCard {...props} />}
    </div>
  )
}
function OfferCard({ run, kept, project, showPlace, showOwn }: Props) {
  const place = usePlace(run, project, kept)
  const own = useOwn(run, kept)
  const ready = place.view && own.view
  return (
    <div className="offerCard" role="dialog" aria-label={tr('offers')}>
      <p>{tr('offersHelp')}</p>
      {!ready ? (
        <div className="keptWait" role="status" aria-label={tr('loading')} />
      ) : (
        <ul>
          {place.view!.proposed.map((x) => (
            <OfferRow
              key={x.id}
              item={x}
              about={tr('offerFolder')}
              keep={(value) =>
                place.act({
                  do: 'keep',
                  id: x.id,
                  ...(value && { kind: value.kind as MemoryKind, body: value.body })
                })
              }
              dismiss={() => place.act({ do: 'dismiss', id: x.id })}
            />
          ))}
          {own.view!.proposed.map((x) => (
            <OfferRow
              key={x.id}
              item={x}
              about={tr('offerOwn')}
              keep={(value) =>
                own.act({
                  do: 'keep',
                  id: x.id,
                  ...(value && { kind: value.kind as OwnKind, body: value.body })
                })
              }
              dismiss={() => own.act({ do: 'dismiss', id: x.id })}
            />
          ))}
        </ul>
      )}
      <footer>
        <button className="quietButton" onClick={showPlace}>
          {tr('offerFolder')}
        </button>
        <button className="quietButton" onClick={showOwn}>
          {tr('offerOwn')}
        </button>
      </footer>
    </div>
  )
}
