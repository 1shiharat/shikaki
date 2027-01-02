import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Image, Trash2, X } from 'lucide-react'
import { beside } from '../../core/notes/place'
import { overlap } from '../../core/notes/draw'
import { kindOf, most, type Box, type Size, type Styles, type StyleName } from '../../core/notes/shape'
import { tr } from '../i18n'
import { keyLabel } from '../shell/tooltip'
import type { DraftNow } from './draft'
import { picturesFrom } from './images'
import { useMovable } from './movable'
import { StylePanel } from './stylePanel'
import { toast } from './toast'
import { filled } from './words'

const kinds = {
  element: 'noteElement',
  part: 'notePart',
  drawn: 'noteDrawn',
  several: 'noteMany'
} as const
const n = Math.round
const spotOf = ({ x, y }: { x: number; y: number }) => `x ${n(x)}, y ${n(y)}`

/** Written right at the spot it is about. */
export function Composer(props: {
  draft: DraftNow
  area?: Box | null
  /** How large the page is for itself, whatever it is shown in. */
  size: Size
  field: React.RefObject<HTMLTextAreaElement | null>
  card: React.RefObject<HTMLFormElement | null>
  styling: boolean
  setStyling: (on: boolean) => void
  looks: { values: Styles; colors: string[] }
  refused: StyleName[]
  asking: boolean
  saving: boolean
  keep: () => void
  discard: () => void
  close: () => void
  save: () => void
  remove: () => void
  step: (by: 'up' | 'down') => void
  compare: (on: boolean) => void
  /** Where it stands and how tall it is, unless a hand put it there. */
  stood: (at: string) => void
}) {
  const { draft, area, field, card, styling, looks, asking, saving } = props
  const { open, write, setPictures, dropOld } = draft
  const { spot, moved, put, handle } = useMovable(card)
  const [over, setOver] = useState(false)
  const chooser = useRef<HTMLInputElement>(null)
  const targets = open?.targets ?? []
  const room = () => ({ width: innerWidth, height: innerHeight })
  const about = area && [area.x, area.y, area.width, area.height].map(n).join()
  // It finds its place when it opens, and only moves out of the way of what is added later.
  useLayoutEffect(() => {
    const el = card.current
    if (!el || moved || area === undefined) return
    const size = { width: el.offsetWidth, height: el.offsetHeight }
    if (!spot || (area && overlap({ ...spot, ...size }, area))) put(beside(size, area ?? undefined, room()))
  }, [about, area === undefined])
  const placed = !!spot
  useLayoutEffect(() => {
    if (placed) field.current?.focus()
  }, [placed])
  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(220, Math.max(72, el.scrollHeight + 2)) + 'px'
  }, [open?.comment])
  // After every change, as words make it taller too. The same answer changes nothing.
  useLayoutEffect(() => {
    if (spot && !moved) props.stood([spot.x, spot.y, card.current?.offsetHeight].join())
  })
  if (!open) return null
  const { note, comment, pictures, old } = open
  const [first] = targets
  const kind = kindOf({ targets, drawn: !targets.length || !!note?.drawn })
  const aboutElements = targets.some((x) => x.kind === 'element')
  const add = async (files: Iterable<File>) => {
    const found = await picturesFrom(files)
    if (old.length + pictures.length + found.length > most.pictures)
      toast(tr('noteMostPictures').replace('{n}', String(most.pictures)))
    setPictures((before) => [...before, ...found])
  }
  const title =
    !targets.length && !open.strokes.length
      ? tr('noteAimless')
      : kind === 'drawn'
        ? filled(tr('noteStrokeCount'), { n: open.strokes.length })
        : kind === 'several'
          ? ''
          : first?.kind === 'element'
            ? first.selector
            : first && `${n(first.at.width)}×${n(first.at.height)}`
  return (
    <form
      ref={card}
      className="noteCard"
      role="dialog"
      aria-label={tr(note ? 'noteChange' : 'noteWrite')}
      data-over={over}
      style={{ left: spot?.x ?? 0, top: spot?.y ?? 0, visibility: spot ? undefined : 'hidden' }}
      onSubmit={(e) => {
        e.preventDefault()
        props.save()
      }}
      onPaste={(e) => {
        const files = [...e.clipboardData.files]
        if (!files.some((x) => x.type.startsWith('image/'))) return
        e.preventDefault()
        void add(files)
      }}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        void add(e.dataTransfer.files)
      }}
    >
      <div className="noteHead" title={tr('noteMoveCard')} {...handle}>
        <span className="noteKind">{filled(tr(kinds[kind]), { n: targets.length })}</span>
        <span className="noteAim">{title}</span>
        {aboutElements && !note && (
          <span className="noteSteps">
            <button
              type="button"
              data-id="note-up"
              title={tr('noteOuter') + ' (↑)'}
              onClick={() => props.step('up')}
            >
              <ChevronUp />
            </button>
            <button
              type="button"
              data-id="note-down"
              title={tr('noteInner') + ' (↓)'}
              onClick={() => props.step('down')}
            >
              <ChevronDown />
            </button>
          </span>
        )}
      </div>
      {kind === 'part' && first?.kind === 'part' && (
        <dl className="noteFacts">
          <dt>{tr('noteInWindow')}</dt>
          <dd>{`${spotOf(first.seen)} / ${n(first.seen.width)}×${n(first.seen.height)}`}</dd>
          <dt>{tr('noteInPage')}</dt>
          <dd>{spotOf(first.at)}</dd>
          {first.near && (
            <>
              <dt>{tr('noteNear')}</dt>
              <dd title={first.near.selector}>{first.near.selector}</dd>
              <dt>{tr('noteFromNear')}</dt>
              <dd>{spotOf(first.near)}</dd>
            </>
          )}
          <dt>{tr('noteWindow')}</dt>
          <dd>{`${n(props.size.width)}×${n(props.size.height)}`}</dd>
        </dl>
      )}
      <textarea
        ref={field}
        rows={3}
        maxLength={most.comment}
        aria-label={tr('noteComment')}
        placeholder={tr('noteHint')}
        value={comment}
        readOnly={saving}
        onChange={(e) => write(e.target.value)}
      />
      {old.length + pictures.length > 0 && (
        <div className="noteShots">
          {old.map(({ src, at }) => (
            <Shot key={'old' + at} src={src} drop={() => dropOld(at)} />
          ))}
          {pictures.map((src, i) => (
            <Shot key={i} src={src} drop={() => setPictures((all) => all.filter((_, at) => at !== i))} />
          ))}
        </div>
      )}
      {styling && <StylePanel {...{ draft, looks }} refused={props.refused} compare={props.compare} />}
      {asking && (
        <div className="noteAsk" role="alert">
          <span>{tr('noteDiscard')}</span>
          <button type="button" data-id="note-keep" onClick={props.keep}>
            {tr('noteKeepOn')}
          </button>
          <button type="button" data-id="note-discard" onClick={props.discard}>
            {tr('noteThrow') + ' (Esc)'}
          </button>
        </div>
      )}
      <div className="noteFoot">
        <input
          ref={chooser}
          type="file"
          hidden
          multiple
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          onChange={(e) => {
            void add([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <button
          type="button"
          className="noteIcon"
          data-id="note-picture"
          title={`${tr('noteAddPicture')} (${keyLabel('v')})`}
          onClick={() => chooser.current?.click()}
        >
          <Image />
        </button>
        {!note && (
          <button
            type="button"
            className="noteText"
            data-id="note-style"
            aria-expanded={styling}
            disabled={!aboutElements}
            title={aboutElements ? undefined : tr('noteStyleHelp')}
            onClick={() => props.setStyling(!styling)}
          >
            {tr('noteStyle')}
          </button>
        )}
        {note && (
          <button
            type="button"
            className="noteIcon noteDanger"
            data-id="note-remove"
            title={tr('noteRemove')}
            onClick={props.remove}
          >
            <Trash2 />
          </button>
        )}
        <span className="noteSpace" />
        <button type="button" className="noteText" data-id="note-cancel" onClick={props.close}>
          {tr('cancelChoice')}
        </button>
        <button className="noteText noteMain" data-id="note-save" disabled={saving}>
          {tr(note ? 'save' : 'noteAdd')}
        </button>
      </div>
      <div className="noteKeys">
        <span>{tr(note ? 'noteKeysChange' : aboutElements ? 'noteKeysElement' : 'noteKeysPart')}</span>
        <span>{tr('noteKeySave').replace('{key}', keyLabel('↵'))}</span>
      </div>
    </form>
  )
}
const Shot = ({ src, drop }: { src: string; drop: () => void }) => (
  <span className="noteShot">
    <img src={src} alt={tr('noteAdded')} />
    <button type="button" title={tr('detach')} onClick={drop}>
      <X />
    </button>
  </span>
)
