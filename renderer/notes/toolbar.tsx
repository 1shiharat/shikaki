import { useRef } from 'react'
import {
  Eraser,
  GripVertical,
  List,
  MessageSquareShare,
  MousePointer2,
  MoveUpRight,
  Slash,
  Pencil,
  PencilLine,
  Square,
  SquareDashed,
  Trash2,
  Undo2,
  X
} from 'lucide-react'
import type { Stroke } from '../../core/notes/shape'
import { tr } from '../i18n'
import { keyLabel } from '../shell/tooltip'
import { useMovable } from './movable'
import { filled } from './words'

export type Tool = 'select' | 'part' | 'draw' | 'erase'
export const toolKeys = { v: 'select', r: 'part', d: 'draw', e: 'erase' } as const
export type Pen = Pick<Stroke, 'shape' | 'color'>
export const pens = ['#3478f6', '#ff3b30', '#34c759'] as const
const Squiggle = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
    <path d="M3 15c3-7 6-7 8-3s4 4 5.5 0S19 7 21 7" />
  </svg>
)
const shapes = [
  ['free', 'noteFree', Squiggle],
  ['line', 'noteLine', Slash],
  ['arrow', 'noteArrow', MoveUpRight],
  ['rect', 'noteRect', Square]
] as const
const colorNames = { '#3478f6': 'noteBlue', '#ff3b30': 'noteRed', '#34c759': 'noteGreen' } as const
const tools = [
  ['select', 'noteSelect', 'V', MousePointer2],
  ['part', 'notePartTool', 'R', SquareDashed],
  ['draw', 'noteDraw', 'D', Pencil],
  ['erase', 'noteErase', 'E', Eraser]
] as const

export function Toolbar(props: {
  tool: Tool
  choose: (tool: Tool) => void
  pen: Pen
  setPen: (pen: Pen) => void
  undo?: () => void
  pdf: boolean
  hint: string
  count: number
  here: number
  listed: boolean
  list: () => void
  hand: () => void
  /** What was begun and is not open. */
  waiting: number
  resume: () => void
  clear: () => void
  end: () => void
  top: boolean
  busy: boolean
}) {
  const { tool, choose, pen, setPen, pdf, count, here, listed, top, busy } = props
  const bar = useRef<HTMLDivElement>(null)
  const { spot, put, handle } = useMovable(bar)
  const grip = { ...handle, title: tr('noteMoveBar'), onDoubleClick: () => put() }
  const place = spot && { left: spot.x, top: spot.y, bottom: 'auto', transform: 'none' }
  return (
    <div
      ref={bar}
      className="noteBar"
      role="toolbar"
      aria-label={tr('notePage')}
      data-top={top && !spot}
      data-moved={!!spot}
      style={place}
    >
      <span className="noteGrip" {...grip}>
        <GripVertical />
      </span>
      <span className="noteTools" role="group" aria-label={tr('noteTools')}>
        {tools.map(([id, word, key, Icon]) => (
          <button
            key={id}
            className="noteIcon"
            data-id={'note-' + id}
            aria-pressed={tool === id}
            disabled={pdf && id === 'select'}
            title={`${tr(word)} (${key})`}
            aria-keyshortcuts={key}
            onClick={() => choose(id)}
          >
            <Icon />
          </button>
        ))}
      </span>
      {tool === 'draw' && (
        <div className="notePens" role="group" aria-label={tr('notePens')}>
          {shapes.map(([shape, word, Icon]) => (
            <button
              key={shape}
              className="noteIcon"
              data-id={'pen-' + shape}
              aria-pressed={pen.shape === shape}
              title={tr(word)}
              onClick={() => setPen({ ...pen, shape })}
            >
              <Icon />
            </button>
          ))}
          <i className="noteRule" />
          {pens.map((color) => (
            <button
              key={color}
              className="noteIcon"
              aria-pressed={pen.color === color}
              title={tr(colorNames[color])}
              onClick={() => setPen({ ...pen, color })}
            >
              <i className="noteInk" style={{ background: color }} />
            </button>
          ))}
          <i className="noteRule" />
          <button
            className="noteIcon"
            data-id="pen-undo"
            title={`${tr('noteUndoStroke')} (${keyLabel('z')})`}
            disabled={!props.undo}
            onClick={props.undo}
          >
            <Undo2 />
          </button>
        </div>
      )}
      <i className="noteRule noteWide" />
      <span className="noteHint noteWide" {...grip}>
        {props.hint}
      </span>
      <i className="noteRule" />
      <button
        className="noteText"
        data-id="note-list"
        aria-pressed={listed}
        title={tr('noteList') + ' (L)'}
        aria-keyshortcuts="L"
        onClick={props.list}
      >
        <List />
        <b className="noteCount">{count}</b>
        {here !== count && <span className="noteFaint">{tr('noteOnPage').replace('{n}', String(here))}</span>}
      </button>
      {props.waiting > 0 && (
        <button
          className="noteText"
          data-id="note-waiting"
          title={tr('noteWaitingHelp')}
          onClick={props.resume}
        >
          <PencilLine />
          {filled(tr('noteWaiting'), { n: props.waiting })}
        </button>
      )}
      <button
        className="noteText"
        data-id="note-hand"
        disabled={!count || busy}
        title={`${tr('noteHandHelp')} (${keyLabel('c')})`}
        aria-label={tr('noteHand')}
        onClick={props.hand}
      >
        <MessageSquareShare />
        <span className="noteLabel">{tr('noteHand')}</span>
      </button>
      <button
        className="noteIcon"
        data-id="note-clear"
        disabled={!count || busy}
        title={tr('noteClear')}
        onClick={props.clear}
      >
        <Trash2 />
      </button>
      <i className="noteRule" />
      <button className="noteIcon" data-id="note-end" title={tr('noteEnd') + ' (Esc)'} onClick={props.end}>
        <X />
      </button>
    </div>
  )
}
