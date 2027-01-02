import { useEffect, useState, type ReactNode } from 'react'
import {
  ArrowUpToLine,
  Check,
  ChevronDown,
  ChevronUp,
  CirclePause,
  Clock,
  GripVertical,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Sparkles,
  Trash2,
  X,
  Zap
} from 'lucide-react'
import { mostFiles } from '../../shared/attachments'
import { holdBeside } from '../conversation/waiting'
import type { Payload } from '../../shared/ipc'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { openMenu } from '../shell/menu'
import { focusWriting } from '../writing/focus'

type Turn = Snapshot['queue'][number]
type Mark = { id: number; after: boolean }
/** Requests that wait for the running one. They can be reordered, edited or sent ahead. */
export function PendingTurns({
  queue,
  run,
  steers,
  ready
}: {
  queue: Turn[]
  run: Run
  steers: boolean
  /** The command that gets a new worktree ready. What waits is sent after it. */
  ready?: ReactNode
}) {
  const [drag, setDrag] = useState<number>()
  const [mark, setMark] = useState<Mark>()
  const turns = queue.filter((q) => !q.scheduled)
  const end = () => {
    setDrag(undefined)
    setMark(undefined)
  }
  const held = queue.find((q) => q.held)
  return (
    <>
      {ready}
      {held && !ready && (
        <div className="heldBar" role="status">
          <CirclePause />
          <span className="grow">{tr('heldBack')}</span>
          <button
            data-id="release"
            onClick={() => void run('revise', { sid: held.sid, id: held.id, action: { kind: 'release' } })}
          >
            {tr('letGo')}
          </button>
        </div>
      )}
      {queue.map((q) => (
        <Queued
          key={q.id + ':' + q.editing}
          {...{ q, run, turns, drag, setDrag, setMark, end }}
          ahead={ready ? undefined : tr(q.held ? 'send' : steers ? 'steer' : 'interrupt')}
          index={turns.indexOf(q)}
          mark={mark?.id === q.id && drag !== q.id ? (mark.after ? 'after' : 'before') : undefined}
        />
      ))}
    </>
  )
}
function Queued({
  q,
  run,
  ahead,
  index,
  turns,
  drag,
  setDrag,
  mark,
  setMark,
  end
}: {
  q: Turn
  run: Run
  /** What sending it now means, unless something else has to happen first. */
  ahead?: string
  index: number
  turns: Turn[]
  drag?: number
  setDrag: (id: number) => void
  mark?: 'before' | 'after'
  setMark: (mark?: Mark) => void
  end: () => void
}) {
  const [text, setText] = useState(q.body)
  const [files, setFiles] = useState<{ id: number | string; name: string; skill?: boolean }[]>(() =>
    q.files.map((name, id) => ({ name, id, skill: q.skills.includes(id) }))
  )
  const held = 'queue:' + q.id
  useEffect(
    () =>
      holdBeside(
        held,
        files.flatMap((f) => (typeof f.id === 'string' ? f.id : []))
      ),
    [held, files]
  )
  useEffect(() => () => holdBeside(held), [held])
  const attached = files.filter((x) => !x.skill).length
  const args = { sid: q.sid, id: q.id }
  const revise = (action: Payload<'revise'>['action']) => run('revise', { ...args, action })
  const move = (target: Turn) => revise({ kind: 'move', target: target.id })
  const cancel = () => run('cancel', args)
  const save = async (discard = false) => {
    if (
      await revise(
        discard ? { kind: 'discard' } : { kind: 'save', body: text, files: files.map((f) => f.id) }
      )
    )
      focusWriting()
  }
  const movable = !q.scheduled && !q.editing && !q.told
  const actions = (e: React.MouseEvent) =>
    openMenu(e, [
      !!ahead && { label: ahead, icon: <Zap />, run: () => void revise({ kind: 'now' }) },
      { label: tr('edit'), icon: <Pencil />, run: () => void revise({ kind: 'edit' }) },
      '-',
      { label: tr('first'), icon: <ArrowUpToLine />, disabled: !index, run: () => void move(turns[0]) },
      {
        label: tr('moveEarlier'),
        icon: <ChevronUp />,
        hint: '⌥↑',
        disabled: !index,
        run: () => void move(turns[index - 1])
      },
      {
        label: tr('moveLater'),
        icon: <ChevronDown />,
        hint: '⌥↓',
        disabled: index === turns.length - 1,
        run: () => void move(turns[index + 1])
      },
      '-',
      { label: tr('cancelTurn'), icon: <Trash2 />, danger: true, run: () => void cancel() }
    ])
  return (
    <div
      className="queued"
      data-editing={q.editing}
      data-told={q.told}
      data-dragged={drag === q.id}
      data-mark={mark}
      draggable={movable}
      onContextMenu={movable ? actions : undefined}
      onDragStart={(e) => {
        setDrag(q.id)
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', q.body)
      }}
      onDragEnd={end}
      onDragOver={(e) => {
        if (drag === undefined || q.scheduled) return
        e.preventDefault()
        // Dropping takes the place of the row, so the line shows on the side the request comes from.
        setMark({ id: q.id, after: turns.findIndex((x) => x.id === drag) < index })
      }}
      onDrop={(e) => {
        if (drag === undefined) return
        e.preventDefault()
        if (drag !== q.id && !q.scheduled)
          void run('revise', { id: drag, sid: q.sid, action: { kind: 'move', target: q.id } })
        end()
      }}
      onKeyDown={(e) => {
        const by = e.altKey && { ArrowUp: -1, ArrowDown: 1 }[e.key]
        if (!by || !movable) return
        e.preventDefault()
        const target = turns[index + by]
        if (target) void move(target)
      }}
    >
      <div className="row">
        {q.scheduled ? (
          <span className="grip">
            <Clock />
          </span>
        ) : (
          movable && (
            <span className="grip">
              <GripVertical />
            </span>
          )
        )}
        {q.editing ? (
          <textarea
            rows={2}
            autoFocus
            aria-label={tr('edit')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape') {
                e.preventDefault()
                void save(true)
              }
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim()) {
                e.preventDefault()
                void save()
              }
            }}
          />
        ) : (
          <>
            {q.told && <i className="spinner" />}
            <small>{tr(q.told ? 'told' : q.scheduled ? 'schedule' : q.held ? 'held' : 'queue')}</small>
            <span
              className="clip grow"
              title={q.body}
              onDoubleClick={() => movable && void revise({ kind: 'edit' })}
            >
              {q.body}
            </span>
            {files.length > 0 && (
              <small className="queueFiles" title={files.map((f) => f.name).join('\n')}>
                {attached > 0 ? <Paperclip /> : <Sparkles />}
                {files.length}
              </small>
            )}
          </>
        )}
        <span className="queueTools">
          {q.editing ? (
            <>
              <button className="iconButton" title={tr('cancelTurn')} onClick={cancel}>
                <Trash2 />
              </button>
              <button
                className="iconButton"
                title={tr('attach')}
                disabled={attached >= mostFiles}
                onClick={async () => {
                  const add = await run('attach', { sid: q.sid })
                  if (add) setFiles((old) => [...old, ...add.slice(0, mostFiles - attached)])
                }}
              >
                <Paperclip />
              </button>
              <button className="iconButton" title={tr('close')} onClick={() => save(true)}>
                <X />
              </button>
              <button
                className="iconButton"
                title={tr('save') + ' ⌘⏎'}
                disabled={!text.trim()}
                onClick={() => save()}
              >
                <Check />
              </button>
            </>
          ) : (
            <>
              {movable && (
                <>
                  {ahead && (
                    <button className="iconButton" title={ahead} onClick={() => revise({ kind: 'now' })}>
                      <Zap />
                    </button>
                  )}
                  <button className="iconButton" title={tr('edit')} onClick={() => revise({ kind: 'edit' })}>
                    <Pencil />
                  </button>
                  <button className="iconButton" title={tr('more')} aria-haspopup="menu" onClick={actions}>
                    <MoreHorizontal />
                  </button>
                </>
              )}
              <button className="iconButton" title={tr('cancelTurn')} onClick={cancel}>
                <X />
              </button>
            </>
          )}
        </span>
      </div>
      {q.editing && files.length > 0 && (
        <div className="fileChips">
          {files.map((f) => (
            <button key={f.id} onClick={() => setFiles(files.filter((x) => x !== f))}>
              {f.skill && <Sparkles />}
              {f.name}
              <X />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
