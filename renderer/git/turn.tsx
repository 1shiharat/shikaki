import { useEffect, useRef, useState } from 'react'
import { ChevronDown, FileDiff, History } from 'lucide-react'
import type { Run, Turn } from '../../shared/model'
import { tr } from '../i18n'
import { dragOut } from '../shell/dragOut'
import { openMenu } from '../shell/menu'
import { ChangedFile, Counts } from './changedFile'
import { Patch } from './patch'
import { Rewind } from './rewind'

const few = 5
/** What one request did to the folder, right where the answer ends. */
export function TurnCard({
  sid,
  turn,
  run,
  show,
  openFile
}: {
  sid: number
  turn: Turn
  run: Run
  show?: (message: number, file?: string) => void
  openFile?: (file: string) => void
}) {
  const [all, expand] = useState(false)
  const [rewinding, rewind] = useState(false)
  const count = turn.files.length + turn.more
  const here = turn.files.flatMap((x) => (x.code === 'D' ? [] : x.file))
  const files = all ? turn.files : turn.files.slice(0, few)
  return (
    <section className="turnCard" data-turn={turn.message} aria-label={tr('turnChanges')}>
      <header draggable={here.length > 0} onDragStart={(e) => dragOut(e, { sid, files: here })}>
        <FileDiff />
        <b>
          {tr('turnChanges')} <span className="tabular">{count}</span>
        </b>
        <Counts added={turn.added} removed={turn.removed} />
        <span className="grow" />
        {show && <button onClick={() => show(turn.message)}>{tr('showDiff')}</button>}
        <button className="iconButton" data-id="rewind" title={tr('rewind')} onClick={() => rewind(true)}>
          <History />
        </button>
      </header>
      <ul>
        {files.map((x) => (
          <li key={x.file}>
            <button
              title={x.file}
              disabled={!show}
              draggable={x.code !== 'D'}
              onDragStart={(e) => dragOut(e, { sid, files: [x.file] })}
              onClick={() => show?.(turn.message, x.file)}
              onContextMenu={(e) =>
                openMenu(e, [
                  !!show && { label: tr('showDiff'), run: () => show(turn.message, x.file) },
                  !!openFile && x.code !== 'D' && { label: tr('openFile'), run: () => openFile(x.file) },
                  { label: tr('copyPath'), run: () => void run('copy', { code: x.file }) }
                ])
              }
            >
              <ChangedFile {...x} />
              <Counts {...x} />
            </button>
          </li>
        ))}
      </ul>
      {turn.files.length > few && (
        <button className="moreFiles" aria-expanded={all} onClick={() => expand(!all)}>
          <ChevronDown />
          {all ? tr('showLess') : tr('moreFiles') + ' ' + (count - few)}
        </button>
      )}
      {rewinding && <Rewind {...{ sid, turn, run }} close={() => rewind(false)} />}
    </section>
  )
}
/** The same changes at full size, next to the conversation. */
export function TurnPane({
  sid,
  turn,
  file,
  run,
  annotate,
  openFile,
  select
}: {
  sid: number
  turn?: Turn
  file?: string
  run: Run
  annotate: (text: string) => void
  openFile: (file: string) => void
  select: (file?: string) => void
}) {
  const [text, setText] = useState<string>()
  const [rewinding, rewind] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const message = turn?.message
  useEffect(() => {
    if (message === undefined) return
    let gone = false
    void run('turnPatch', { sid, message, ...(file ? { file } : {}) }).then((value) => {
      if (!gone) setText(value ?? '')
    })
    return () => {
      gone = true
    }
  }, [sid, message, file])
  useEffect(() => {
    list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
  }, [file])
  if (!turn)
    return (
      <div className="blankPane">
        <History />
        <p>{tr('turnGone')}</p>
      </div>
    )
  const at = turn.files.findIndex((x) => x.file === file)
  return (
    <section className="turnPane">
      <div className="paneBar">
        <button className={file ? '' : 'on'} aria-pressed={!file} onClick={() => select()}>
          {tr('turnChanges')} <span className="tabular">{turn.files.length + turn.more}</span>
        </button>
        <Counts added={turn.added} removed={turn.removed} />
        <span className="grow" />
        <button data-id="rewind" onClick={() => rewind(true)}>
          <History />
          {tr('rewind')}
        </button>
      </div>
      <div
        ref={list}
        className="turnFiles"
        role="listbox"
        aria-label={tr('files')}
        onKeyDown={(e) => {
          const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
          if (!by) return
          e.preventDefault()
          const next = turn.files[Math.max(0, Math.min(turn.files.length - 1, at + by))]
          select(next.file)
          requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('.on')?.focus())
        }}
      >
        {turn.files.map((x, i) => (
          <button
            key={x.file}
            role="option"
            aria-selected={x.file === file}
            tabIndex={i === Math.max(0, at) ? 0 : -1}
            className={x.file === file ? 'on' : ''}
            title={x.file}
            onClick={() => select(x.file)}
            onDoubleClick={() => x.code !== 'D' && openFile(x.file)}
          >
            <ChangedFile {...x} />
            <Counts {...x} />
          </button>
        ))}
      </div>
      {text ? (
        <Patch {...{ annotate, text }} name={file || ''} reverse={false} />
      ) : (
        <div className="blankPane">
          {text === undefined ? <i className="spinner" /> : <p>{tr('empty')}</p>}
        </div>
      )}
      {rewinding && <Rewind {...{ sid, turn, run }} close={() => rewind(false)} />}
    </section>
  )
}
