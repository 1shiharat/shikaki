import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Copy, Locate, MessageSquareShare, Pencil, Trash2, X } from 'lucide-react'
import { noteText } from '../../core/notes/text'
import { byPage, kindOf, numbersOf, pageOf, type NoteRow } from '../../core/notes/shape'
import type { NoteState } from '../../shared/notes'
import { tr } from '../i18n'
import { filled, noteWords } from './words'

const n = Math.round
function aboutOf(note: NoteRow) {
  const { targets, strokes, screen } = note
  const kind = kindOf(note)
  const [first] = targets
  const what =
    kind === 'several'
      ? filled(tr('noteMany'), { n: targets.length })
      : kind === 'drawn'
        ? filled(tr('noteStrokeCount'), { n: strokes.length })
        : first.kind === 'element'
          ? first.selector
          : `${tr('notePart')} ${n(first.at.width)}×${n(first.at.height)}` +
            (first.near ? ` · ${first.near.tag}` : '')
  return what + (screen ? ` · ${screen.width}×${screen.height}` : '')
}
const textOf = (notes: NoteRow[], host: string, all = notes) =>
  noteText(notes, noteWords(), {
    host,
    when: new Date(),
    pictures: new Map(),
    numbers: numbersOf(all)
  })

/** Every note of the site, page by page. */
export function NoteList({
  state,
  reading,
  setReading,
  ...act
}: {
  state: NoteState
  reading: boolean
  setReading: (on: boolean) => void
  close: () => void
  show: (note: NoteRow) => void
  edit: (note: NoteRow) => void
  remove: (note: NoteRow) => void
  copy: (text: string) => void
  open: (url: string) => void
  enlarge: (note: NoteRow) => void
  hand: () => void
  clear: () => void
  busy: boolean
}) {
  const { notes, host, url } = state
  const panel = useRef<HTMLElement>(null)
  const pages = [...byPage(notes)]
  const numbers = numbersOf(notes)
  useEffect(() => panel.current?.focus(), [])
  return (
    <section className="noteList" ref={panel} tabIndex={-1} role="dialog" aria-label={tr('noteList')}>
      <header>
        {reading && (
          <button className="noteIcon" title={tr('back')} onClick={() => setReading(false)}>
            <ArrowLeft />
          </button>
        )}
        <div>
          <strong>
            {tr('noteTitle')} <b className="noteCount">{notes.length}</b>
          </strong>
          <span>{filled(tr('noteAllPages'), { host })}</span>
        </div>
        <button className="noteIcon" data-id="note-list-close" title={tr('close')} onClick={act.close}>
          <X />
        </button>
      </header>
      {reading ? (
        <>
          <p className="noteWith">
            {filled(tr('noteWithPictures'), { n: notes.reduce((sum, x) => sum + x.pictures, 0) })}
          </p>
          <pre tabIndex={0}>{textOf(notes, host)}</pre>
        </>
      ) : (
        <div className="noteRows">
          {!notes.length && (
            <div className="noteNone">
              <strong>{tr('noteNone')}</strong>
              {tr('noteNoneHelp')}
            </div>
          )}
          {pages.map(([address, own]) => (
            <div key={address} role="group" aria-label={own[0].facts.title || address}>
              <div className="notePageHead">
                <div>
                  <strong>{own[0].facts.title || address}</strong>
                  <span>{(URL.parse(address)?.pathname ?? '') + (URL.parse(address)?.search ?? '')}</span>
                </div>
                {address === pageOf(url) ? (
                  <small>{tr('noteThisPage')}</small>
                ) : (
                  <button className="noteText" data-id="note-open" onClick={() => act.open(own[0].url)}>
                    <ArrowUpRight />
                    {tr('openIt')}
                  </button>
                )}
              </div>
              {own.map((note) => (
                <Row
                  key={note.id}
                  {...{ note }}
                  number={numbers.get(note.id)!}
                  here={address === pageOf(url)}
                  show={() => act.show(note)}
                  edit={() => act.edit(note)}
                  remove={() => act.remove(note)}
                  copy={() => act.copy(textOf([note], host, notes))}
                  enlarge={() => act.enlarge(note)}
                />
              ))}
            </div>
          ))}
        </div>
      )}
      <footer>
        <button
          className="noteText"
          data-id="note-read"
          aria-pressed={reading}
          disabled={!notes.length}
          onClick={() => setReading(!reading)}
        >
          {tr('noteRead')}
        </button>
        <button
          className="noteText noteMain"
          data-id="note-list-hand"
          disabled={!notes.length || act.busy}
          onClick={act.hand}
        >
          <MessageSquareShare />
          {tr('noteHand')}
        </button>
        <button
          className="noteIcon noteDanger"
          title={tr('noteClear')}
          disabled={!notes.length || act.busy}
          onClick={act.clear}
        >
          <Trash2 />
        </button>
      </footer>
    </section>
  )
}
function Row(props: {
  note: NoteRow
  number: number
  here: boolean
  show: () => void
  edit: () => void
  remove: () => void
  copy: () => void
  enlarge: () => void
}) {
  const { note, number, here } = props
  const [all, setAll] = useState(false)
  return (
    <div className="noteRow" data-note={number}>
      <b className="noteNumber">{number}</b>
      <div className="noteSays">
        <p data-all={all} onClick={() => setAll(!all)}>
          {note.comment}
        </p>
        <span>{aboutOf(note)}</span>
        {note.thumb && (
          <button className="noteThumb" title={tr('noteEnlarge')} onClick={props.enlarge}>
            <img src={note.thumb} alt={filled(tr('notePictureOf'), { n: number })} />
          </button>
        )}
      </div>
      <div className="noteDoes">
        {here && (
          <button className="noteIcon" data-id="note-show" title={tr('noteShow')} onClick={props.show}>
            <Locate />
          </button>
        )}
        <button className="noteIcon" title={tr('noteCopyOne')} onClick={props.copy}>
          <Copy />
        </button>
        <button className="noteIcon" data-id="note-edit" title={tr('edit')} onClick={props.edit}>
          <Pencil />
        </button>
        <button
          className="noteIcon noteDanger"
          data-id="note-drop"
          title={tr('noteRemove')}
          onClick={props.remove}
        >
          <Trash2 />
        </button>
      </div>
    </div>
  )
}
export function Lightbox({ sources, close }: { sources: string[]; close: () => void }) {
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => first.current?.focus(), [])
  return (
    <div className="noteLarge" role="dialog" aria-label={tr('noteEnlarge')} onClick={close}>
      {sources.map((src, i) => (
        <img key={i} src={src} alt={tr('noteAdded')} />
      ))}
      <button ref={first} className="noteIcon" title={tr('close')} onClick={close}>
        <X />
      </button>
    </div>
  )
}
