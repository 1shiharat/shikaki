import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ChevronDown, ChevronRight, Ellipsis, File, FilePlus, FileText, Search, Shapes } from 'lucide-react'
import { newCanvas } from '../canvas/create'
import { isCanvas } from '../canvas/store'
import type { Run, Snapshot } from '../../shared/model'
import type { FileResult } from '../../shared/ipc'
import { folderChanged } from '../git/rewind'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { dragOut } from '../shell/dragOut'
import { LoadFailed } from '../shell/initialLoad'
import { ArtifactShelf } from './artifactDialog'
import { forgetDocument, isEdited } from './documents'
import { outsideItems } from './outside'
import { useRowHeight } from '../settings/preferences'

type Entry = { name: string; dir: boolean }
type Hit = { file: string; line?: number; text?: string }
type Mode = 'name' | 'content' | 'symbol'
type Props = {
  sid: number
  org: Snapshot['org']
  run: Run
  active?: string
  open: (file: string, line?: number) => void
  close: (file: string) => void
  annotate: (text: string) => void
}
/** Long names often differ only at their end, so that part always stays in sight. */
function FileName({ name }: { name: string }) {
  const letters = [...name]
  const end = letters.length > 20 ? 12 : 0
  return end ? (
    <span className="wholeName">
      <span className="clip">{letters.slice(0, -end).join('')}</span>
      <span>{letters.slice(-end).join('')}</span>
    </span>
  ) : (
    <span className="clip">{name}</span>
  )
}
export function Explorer({ sid, org, run, active, open, close, annotate }: Props) {
  const [dirs, setDirs] = useState<Record<string, Entry[]>>({})
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<Mode>('name')
  const [hits, setHits] = useState<Hit[]>()
  const [hidden, setHidden] = useState(false)
  const [failed, fail] = useState(false)
  const [moves, setMoves] = useState({ undo: '', redo: '' })
  const [naming, setNaming] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  async function list(dir: string) {
    const entries = await run('list', { sid, file: dir || '.' })
    if (!dir) fail(!entries)
    if (entries) setDirs((old) => ({ ...old, [dir]: entries }))
  }
  const refresh = () => {
    for (const dir of new Set(['', ...Object.keys(dirs)])) void list(dir)
  }
  useEffect(() => {
    const history = () =>
      void window.shikaki
        .call('fileHistory', { sid, direction: 'read' })
        .then(setMoves)
        .catch(() => fail(true))
    void list('')
    history()
    // An agent may have created files while it ran, and the editor can move one to the trash.
    const again = () => {
      latest.current()
      history()
    }
    document.addEventListener(folderChanged, again)
    const off = window.shikaki.listen((...[kind, data]) => {
      if (kind === 'finish' && data === sid) again()
    })
    return () => {
      document.removeEventListener(folderChanged, again)
      off()
    }
  }, [sid])
  const latest = useRef(refresh)
  latest.current = refresh
  useEffect(() => {
    let live = true
    setHits(undefined)
    if (!query.trim()) return
    const timer = setTimeout(async () => {
      const rows = await run('lookup', {
        sid,
        q: query,
        content: mode !== 'name',
        symbol: mode === 'symbol'
      })
      if (live) setHits(rows || [])
    }, 180)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, mode, sid])
  const rows = useMemo(() => {
    if (query.trim())
      return (hits || []).map((h) => ({
        file: h.file,
        name: h.file.split('/').pop()!,
        detail: h.line ? `${h.line}  ${h.text?.trim()}` : h.file.split('/').slice(0, -1).join('/'),
        dir: false,
        depth: 0,
        line: h.line
      }))
    const out: { file: string; name: string; detail?: string; dir: boolean; depth: number; line?: number }[] =
      []
    const walk = (dir: string, depth: number) => {
      for (const f of dirs[dir] || []) {
        if (!hidden && f.name.startsWith('.')) continue
        const file = (dir ? dir + '/' : '') + f.name
        out.push({ ...f, file, depth })
        if (f.dir && dirs[file]) walk(file, depth + 1)
      }
    }
    walk('', 0)
    return out
  }, [dirs, query, hits, hidden])
  const tall = useRowHeight()(26)
  const windowed = useVirtualizer({
    count: rows.length,
    estimateSize: () => tall,
    getScrollElement: () => box.current,
    overscan: 10
  })
  useLayoutEffect(() => windowed.measure(), [tall])
  function toggle(file: string) {
    if (!dirs[file]) return void list(file)
    const next = { ...dirs }
    for (const dir of Object.keys(next)) if (dir === file || dir.startsWith(file + '/')) delete next[dir]
    setDirs(next)
  }
  function apply(result?: FileResult) {
    if (!result) return
    setMoves(result)
    refresh()
    if (!result.file) return
    if (result.created) open(result.file)
    else {
      forgetDocument(sid, result.file)
      close(result.file)
    }
  }
  async function step(direction: 'undo' | 'redo') {
    const file = moves[direction]
    if (isEdited(sid, file)) return void verify(tr('save'), false)
    if (await verify(tr(direction) + ' · ' + file)) apply(await run('fileHistory', { sid, direction }))
  }
  async function copyPath(file: string) {
    const code = await run('fullPath', { sid, file })
    if (code) void run('copy', { code })
  }
  return (
    <section className="explorer" aria-label={tr('files')}>
      <div className="paneBar">
        <label className="findBox grow">
          <Search />
          <input
            type="search"
            value={query}
            aria-label={tr('search')}
            placeholder={tr(mode === 'name' ? 'fileName' : mode === 'content' ? 'fileContent' : 'symbol')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.stopPropagation()
                setQuery('')
              }
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && rows[0]) open(rows[0].file, rows[0].line)
            }}
          />
        </label>
        <button
          title={tr('actions')}
          data-id="fileMenu"
          onClick={(e) =>
            openMenu(e, [
              { label: tr('newNote'), id: 'newNote', icon: <FilePlus />, run: () => setNaming(true) },
              {
                label: tr('canvasNew'),
                id: 'newCanvas',
                icon: <Shapes />,
                run: async () => {
                  const file = await newCanvas(sid)
                  if (file) open(file)
                }
              },
              { label: tr('refresh'), run: refresh },
              { label: tr('hidden'), checked: hidden, run: () => setHidden(!hidden) },
              '-',
              ...(['name', 'content', 'symbol'] as const).map((key) => ({
                label: tr(key === 'name' ? 'fileName' : key === 'content' ? 'fileContent' : 'symbol'),
                id: 'find-' + key,
                checked: mode === key,
                run: () => setMode(key)
              })),
              '-',
              {
                label: tr('undo') + (moves.undo ? ' · ' + moves.undo : ''),
                disabled: !moves.undo,
                run: () => void step('undo')
              },
              {
                label: tr('redo') + (moves.redo ? ' · ' + moves.redo : ''),
                disabled: !moves.redo,
                run: () => void step('redo')
              }
            ])
          }
        >
          <Ellipsis />
        </button>
      </div>
      {naming && (
        <form
          className="inlineForm"
          onSubmit={async (e) => {
            e.preventDefault()
            const name = String(new FormData(e.currentTarget).get('name')).trim()
            const result = await run('newNote', { sid, file: name.replace(/\.md$/i, '') + '.md' })
            if (result) setNaming(false)
            apply(result)
          }}
        >
          <input name="name" autoFocus required maxLength={110} placeholder={tr('itemName')} />
          <button className="primary">{tr('save')}</button>
          <button type="button" onClick={() => setNaming(false)}>
            {tr('close')}
          </button>
        </form>
      )}
      <div className="fileList" ref={box}>
        {!rows.length &&
          (failed ? (
            <div className="loadState" role="status">
              <LoadFailed retry={() => list('')} />
            </div>
          ) : (
            <p role="status">{tr((query.trim() ? hits : dirs['']) ? 'empty' : 'loading')}</p>
          ))}
        <div style={{ height: windowed.getTotalSize(), position: 'relative' }}>
          {windowed.getVirtualItems().map(({ index, start }) => {
            const x = rows[index]
            return (
              <button
                key={index}
                className={'fileRow' + (active === x.file ? ' on' : '')}
                style={{ top: start, height: tall, paddingLeft: x.depth * 14 + 6 }}
                title={x.file}
                draggable={!x.dir}
                onDragStart={(e) => dragOut(e, { sid, files: [x.file] })}
                aria-expanded={x.dir ? !!dirs[x.file] : undefined}
                onClick={() => (x.dir ? toggle(x.file) : open(x.file, x.line))}
                onContextMenu={(e) =>
                  openMenu(e, [
                    !x.dir && { label: tr('openFile'), run: () => open(x.file) },
                    !x.dir && { label: tr('note'), run: () => annotate(x.file) },
                    { label: tr('copy'), run: () => void run('copy', { code: x.file }) },
                    { label: tr('fullPath'), run: () => void copyPath(x.file) },
                    '-',
                    ...outsideItems(run, sid, x.file, x.dir)
                  ])
                }
              >
                {x.dir ? (
                  dirs[x.file] ? (
                    <ChevronDown />
                  ) : (
                    <ChevronRight />
                  )
                ) : /\.md$/i.test(x.name) ? (
                  <FileText />
                ) : isCanvas(x.name) ? (
                  <Shapes />
                ) : (
                  <File />
                )}
                <FileName name={x.name} />
                {x.detail && <small className="clip">{x.detail}</small>}
              </button>
            )
          })}
        </div>
      </div>
      <div className="paneFoot">
        <ArtifactShelf {...{ sid, run, org, open }} />
      </div>
    </section>
  )
}
