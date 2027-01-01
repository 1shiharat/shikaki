import { useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  Ban,
  Check,
  Download as DownloadIcon,
  FileDown,
  FolderSearch,
  Pause,
  Play,
  RotateCw,
  TriangleAlert,
  X
} from 'lucide-react'
import type { Download } from '../../shared/browser'
import { siteName } from '../../core/browser/address'
import type { Run } from '../../shared/model'
import { bytes, tr } from '../i18n'
import { verify } from '../shell/controls'
import { dragOut } from '../shell/dragOut'
import { useDownloads } from './news'

const marks = {
  held: FileDown,
  running: DownloadIcon,
  paused: Pause,
  done: Check,
  failed: TriangleAlert,
  cancelled: Ban
}
/** How far everything that runs has come, or nothing when a server does not tell. */
export const progress = (list: Download[]) => {
  const active = list.filter((x) => x.state === 'running' || x.state === 'paused')
  const size = active.reduce((n, x) => n + x.size, 0)
  return size && active.every((x) => x.size) ? active.reduce((n, x) => n + x.got, 0) / size : undefined
}
export function Downloads({ run }: { run: Run }) {
  const list = useDownloads()
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  if (!list.length) return null
  const active = list.filter((x) => ['running', 'paused', 'held'].includes(x.state))
  const part = progress(list)
  async function act(x: Download | undefined, action: import('../../shared/browser').DownloadAction) {
    const id = x?.id ?? 0
    if ((await run('download', { id, action })) !== 'program') return
    if (await verify(tr('startsProgram') + '\n' + x?.name, true, tr('openAnyway'), tr('cancelChoice'), true))
      await run('download', { id, action, sure: true })
  }
  return (
    <>
      <button
        ref={button}
        className="iconButton downloadButton"
        data-id="downloadList"
        data-active={!!active.length}
        title={tr('downloads') + (active.length ? ` (${active.length})` : '')}
        popoverTarget={id}
        style={{ '--part': part === undefined ? 0.25 : part } as React.CSSProperties}
        data-unknown={!!active.length && part === undefined}
      >
        <DownloadIcon />
      </button>
      {createPortal(
        <div
          popover="auto"
          id={id}
          ref={box}
          className="downloadPanel"
          aria-label={tr('downloads')}
          onToggle={(e) => {
            if (e.newState !== 'open') return
            const at = button.current!.getBoundingClientRect()
            const panel = e.currentTarget
            panel.style.top = at.bottom + 6 + 'px'
            panel.style.left =
              Math.max(8, Math.min(at.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 8)) + 'px'
          }}
        >
          <header>
            <b>{tr('downloads')}</b>
            <button
              className="quietButton"
              data-id="clearDownloads"
              disabled={active.length === list.length}
              onClick={() => act(undefined, 'clear')}
            >
              {tr('clearList')}
            </button>
          </header>
          <ul>
            {list.slice(0, 50).map((x) => {
              const Mark = marks[x.state]
              const going = x.state === 'running' || x.state === 'paused'
              return (
                <li key={x.id} data-state={x.state}>
                  <Mark />
                  <div>
                    {x.state === 'done' ? (
                      <button
                        className="fileName clip"
                        title={x.file}
                        draggable
                        onDragStart={(e) => dragOut(e, { download: x.id })}
                        onClick={() => act(x, 'open')}
                      >
                        {x.name}
                      </button>
                    ) : (
                      <span className="fileName clip" title={x.name}>
                        {x.name}
                      </span>
                    )}
                    <small>
                      {going || x.state === 'held'
                        ? (x.got ? bytes(x.got) + (x.size ? ' / ' : '') : '') + (x.size ? bytes(x.size) : '')
                        : tr(
                            x.state === 'done' ? 'saved' : x.state === 'failed' ? 'failed' : 'downloadStopped'
                          )}
                      {siteName(x.url) && ' · ' + siteName(x.url)}
                    </small>
                    {going && (
                      <progress {...(x.size ? { value: x.got, max: x.size } : {})} aria-label={x.name} />
                    )}
                  </div>
                  {x.state === 'held' && (
                    <button className="primary" onClick={() => act(x, 'keep')}>
                      {tr('save')}
                    </button>
                  )}
                  {going && (
                    <button
                      className="iconButton"
                      title={tr(x.state === 'paused' ? 'resume' : 'pause')}
                      onClick={() => act(x, x.state === 'paused' ? 'resume' : 'pause')}
                    >
                      {x.state === 'paused' ? <Play /> : <Pause />}
                    </button>
                  )}
                  {x.state === 'failed' && (
                    <button className="iconButton" title={tr('tryAgain')} onClick={() => act(x, 'resume')}>
                      <RotateCw />
                    </button>
                  )}
                  {x.state === 'done' && (
                    <button
                      className="iconButton"
                      title={tr('showInFolder')}
                      onClick={() => act(x, 'reveal')}
                    >
                      <FolderSearch />
                    </button>
                  )}
                  <button
                    className="iconButton"
                    title={tr(going || x.state === 'held' ? 'stop' : 'takeOff')}
                    onClick={() => act(x, going || x.state === 'held' ? 'cancel' : 'forget')}
                  >
                    <X />
                  </button>
                </li>
              )
            })}
          </ul>
        </div>,
        document.body
      )}
    </>
  )
}
