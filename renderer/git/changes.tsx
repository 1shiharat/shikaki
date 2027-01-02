import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Minus,
  Plus,
  RefreshCw,
  Undo2
} from 'lucide-react'
import type { Run } from '../../shared/model'
import type { Change, Line, Review } from '../../shared/review'
import { tr } from '../i18n'
import { useRowHeight } from '../settings/preferences'
import { verify } from '../shell/controls'
import { LoadFailed } from '../shell/initialLoad'
import { dragOut } from '../shell/dragOut'
import { openMenu } from '../shell/menu'
import { toast } from '../shell/toast'
import { ChangedFile, Counts } from './changedFile'
import { Conflicts } from './conflicts'
import { AskWords } from './words'
import { Patch } from './patch'
import { announce, folderChanged } from './rewind'

type Props = {
  sid: number
  shown: boolean
  /** The folder is known to be under Git, so a failure is not a missing repository. */
  tracked: boolean
  run: Run
  annotate: (text: string) => void
  openFile: (file: string) => void
  openPull: () => void
  changed: () => void
}
type Shown = { text: string; version: string }
type Target = { kind: 'file'; file: string; staged: boolean } | { kind: 'commit' | 'branch'; ref: string }
type Row = { type: 'head'; staged: boolean; count: number } | { type: 'file'; change: Change }
/** Git has no earlier state of it, so what is thrown away is the file. */
const isNew = (x: Change) => !x.staged && ['?', 'A', 'R', 'C'].includes(x.code)
const same = (a: Change, b?: Target) => b?.kind === 'file' && a.file === b.file && a.staged === b.staged
const blank: Shown = { text: '', version: '' }

export function Changes({ sid, shown, tracked, run, annotate, openFile, openPull, changed }: Props) {
  const [info, setInfo] = useState<Review>()
  const [failed, fail] = useState(false)
  const [target, setTarget] = useState<Target>()
  const chosen = useRef<Target>(undefined)
  const [patch, setPatch] = useState<Shown>(blank)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')
  const [folded, setFolded] = useState<boolean[]>([])
  const [history, setHistory] = useState(false)
  const [branching, setBranching] = useState(false)
  /** Changes of spaces are left out of what is shown. */
  const [calm, setCalm] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const reading = useRef(0),
    listing = useRef(0)
  const files = info?.files || []
  const staged = files.filter((x) => x.staged),
    unstaged = files.filter((x) => !x.staged)
  const conflicts = files.some((x) => x.code === 'U')
  const rows: Row[] = [true, false].flatMap((side) => {
    const list = side ? staged : unstaged
    if (!list.length) return []
    return [
      { type: 'head' as const, staged: side, count: list.length },
      ...(folded[Number(side)] ? [] : list.map((change) => ({ type: 'file' as const, change })))
    ]
  })
  const tall = useRowHeight()(28)
  const windowed = useVirtualizer({
    count: rows.length,
    estimateSize: () => tall,
    getScrollElement: () => box.current,
    overscan: 8
  })
  useLayoutEffect(() => windowed.measure(), [tall])
  const selected = target?.kind === 'file' ? files.find((x) => same(x, target)) : undefined

  async function show(next?: Target, list = files, quiet = calm) {
    const n = ++reading.current
    chosen.current = next
    setTarget(next)
    if (!next) return setPatch(blank)
    const change = next.kind === 'file' ? list.find((x) => same(x, next)) : undefined
    const value =
      next.kind === 'file'
        ? change &&
          (await run('patch', {
            sid,
            file: next.file,
            staged: next.staged,
            untracked: change.code === '?',
            calm: quiet
          }))
        : {
            text:
              (await run('comparison', {
                sid,
                ref: next.ref,
                commit: next.kind === 'commit',
                calm: quiet
              })) || '',
            version: ''
          }
    if (n === reading.current) setPatch(value || blank)
  }
  async function refresh() {
    const n = ++listing.current
    const data = await run('changes', { sid })
    if (n !== listing.current) return
    fail(!data)
    if (!data) return
    setInfo(data)
    changed()
    // Another file may have been picked while the list was being read. That choice stays.
    const now = chosen.current
    if (now && now.kind !== 'file') return
    const kept = data.files.find((x) => same(x, now)) || data.files.find((x) => x.file === now?.file)
    const next = kept || data.files.find((x) => !x.staged) || data.files[0]
    await show(next && { kind: 'file', file: next.file, staged: next.staged }, data.files)
  }
  const latest = useRef(refresh)
  latest.current = refresh
  useEffect(() => {
    if (shown) void latest.current()
  }, [sid, shown])
  useEffect(() => {
    if (!shown) return
    const update = () => {
      if (!document.hidden) void latest.current()
    }
    window.addEventListener('focus', update)
    document.addEventListener(folderChanged, update)
    const off = window.shikaki.listen((...[kind, data]) => {
      if (kind === 'finish' && data === sid) update()
    })
    return () => {
      window.removeEventListener('focus', update)
      document.removeEventListener(folderChanged, update)
      off()
    }
  }, [sid, shown])
  /** The whole of one file as it stands in what is shown, to read between the changes. */
  const whole = async (file: string) => {
    if (!target) return
    if (target.kind !== 'file')
      return run('comparison', { sid, ref: target.ref, commit: target.kind === 'commit', whole: file })
    const text = (await run('patch', { sid, file: target.file, staged: target.staged, whole: true }))?.text
    return text
  }
  async function act(key: string, work: () => Promise<unknown>) {
    if (busy) return
    setBusy(key)
    try {
      await work()
    } finally {
      setBusy('')
      await latest.current()
    }
  }
  const stage = (isStaged: boolean, change?: Change, row?: Line) =>
    act('stage', () =>
      run('stage', {
        sid,
        staged: isStaged,
        file: change?.file,
        version: patch.version,
        ...(row?.raw.startsWith('@@ ') ? { hunk: row.index } : { line: row?.index })
      })
    )
  async function discard(change: Change) {
    const thrown = isNew(change)
    // What is on the screen now is what the person decides about, and not what an agent writes meanwhile.
    const now =
      change.code === '?' ? undefined : await run('patch', { sid, file: change.file, staged: false })
    if (change.code !== '?' && !now) return
    const text = tr(thrown ? 'trash' : 'discardFile') + ' · ' + change.file
    if (!(await verify(text, true, tr(thrown ? 'trash' : 'discardEdits'), tr('cancelChoice'), true))) return
    await act('discard', () => run('discard', { sid, file: change.file, version: now?.version }))
  }
  const sync = (action: 'fetch' | 'pull' | 'push') => act(action, () => run('sync', { sid, action }))
  async function commit(push: boolean) {
    await act(push ? 'push' : 'commit', async () => {
      if ((await run('commit', { sid, message, staged: staged.length > 0 })) === undefined) return
      setMessage('')
      if (push) await run('sync', { sid, action: 'push' })
    })
  }
  const canCommit = !!message.trim() && !conflicts && files.some((x) => x.code !== '?') && !busy
  function step(by: number) {
    if (!files.length) return
    const at = files.findIndex((x) => same(x, target))
    const next = files[(at + by + files.length) % files.length]
    void show({ kind: 'file', file: next.file, staged: next.staged })
  }
  if (!info)
    return (
      <section className="blankPane" hidden={!shown} role="status">
        {failed && tracked ? (
          <div className="loadState">
            <LoadFailed retry={() => void refresh()} />
          </div>
        ) : (
          <p>{tr(failed ? 'notRepository' : 'loading')}</p>
        )}
        {failed && !tracked && <button onClick={refresh}>{tr('refresh')}</button>}
      </section>
    )
  const publish = info.remote && (!info.upstream || info.ahead > 0)
  return (
    <section
      className="changesPane"
      hidden={!shown}
      onKeyDown={(e) => {
        if (!e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
        e.preventDefault()
        step(e.key === 'ArrowUp' ? -1 : 1)
      }}
    >
      <div className="paneBar">
        <button
          data-id="branchMenu"
          className="branchButton"
          title={tr('switchBranch')}
          onClick={(e) =>
            openMenu(e, [
              { label: tr('branch'), icon: <Plus />, run: () => setBranching(true) },
              '-',
              ...info.branches.slice(0, 40).map((name) => ({
                label: name,
                checked: name === info.branch,
                run: () => void act('branch', () => run('branch', { sid, branch: name, create: false }))
              }))
            ])
          }
        >
          <GitBranch />
          <span className="clip">{info.branch || 'HEAD'}</span>
          <ChevronDown />
        </button>
        <span className="grow" />
        {info.behind > 0 && (
          <button data-id="pull" title={tr('pull')} disabled={!!busy} onClick={() => sync('pull')}>
            <ArrowDownToLine />
            {info.behind}
          </button>
        )}
        {publish && (
          <button
            data-id="push"
            className={files.length ? '' : 'primary'}
            disabled={!!busy || !info.branch}
            onClick={() => sync('push')}
          >
            <ArrowUpFromLine />
            {tr(busy === 'push' ? 'loading' : info.upstream ? 'push' : 'publishBranch')}
            {info.ahead > 0 && ' ' + info.ahead}
          </button>
        )}
        <button data-id="openPull" title={tr('pullRequest')} onClick={openPull}>
          <GitPullRequest />
        </button>
        <button title={tr('refresh')} data-id="refreshChanges" onClick={refresh}>
          <RefreshCw />
        </button>
        <button
          title={tr('actions')}
          data-id="changesMenu"
          onClick={(e) =>
            openMenu(e, [
              { label: tr('fetch'), disabled: !info.remote, run: () => void sync('fetch') },
              { label: tr('pull'), disabled: !info.upstream, run: () => void sync('pull') },
              { label: tr('push'), disabled: !info.remote, run: () => void sync('push') },
              '-',
              { label: tr('history'), id: 'git-history', checked: history, run: () => setHistory(!history) },
              '-',
              ...info.branches
                .filter((x) => x !== info.branch)
                .slice(0, 12)
                .map((ref) => ({
                  label: tr('compare') + ' · ' + ref,
                  run: () => void show({ kind: 'branch', ref })
                }))
            ])
          }
        >
          <Ellipsis />
        </button>
      </div>
      {branching && (
        <form
          className="inlineForm"
          onSubmit={(e) => {
            e.preventDefault()
            const name = String(new FormData(e.currentTarget).get('branch')).trim()
            setBranching(false)
            void act('branch', () => run('branch', { sid, branch: name, create: true }))
          }}
        >
          <input name="branch" autoFocus required placeholder={tr('branch')} />
          <button className="primary">{tr('createIt')}</button>
          <button type="button" onClick={() => setBranching(false)}>
            {tr('close')}
          </button>
        </form>
      )}
      {files.length > 0 && (
        <div className="commitBox">
          <textarea
            rows={1}
            value={message}
            aria-label={tr('commitMessage')}
            placeholder={tr('commitMessage')}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && canCommit) {
                e.preventDefault()
                void commit(false)
              }
            }}
          />
          <AskWords
            {...{ sid, run }}
            title={tr('writeMessage')}
            disabled={conflicts || !files.some((x) => x.code !== '?')}
            about={() => ({ kind: 'commit', staged: staged.length > 0 })}
            done={(words) => {
              const before = message
              setMessage([words.title, words.body].filter(Boolean).join('\n\n').slice(0, 4000))
              if (before.trim())
                toast(tr('messageReplaced'), {
                  action: { label: tr('rewindUndo'), run: () => setMessage(before) }
                })
            }}
          />
          <div className="splitButton">
            <button
              data-id="commit"
              className="primary"
              disabled={!canCommit}
              title={tr(staged.length ? 'commitIndex' : 'commitTracked')}
              onClick={() => commit(false)}
            >
              <GitCommitHorizontal />
              {tr('commitNow')} {staged.length || ''}
            </button>
            <button
              className="primary"
              title={tr('actions')}
              data-id="commitMenu"
              disabled={!canCommit}
              onClick={(e) =>
                openMenu(e, [
                  {
                    label: tr('commitPush'),
                    id: 'commitPush',
                    icon: <ArrowUpFromLine />,
                    disabled: !info.remote,
                    run: () => void commit(true)
                  }
                ])
              }
            >
              <ChevronDown />
            </button>
          </div>
        </div>
      )}
      <div className="changesBody">
        {files.length ? (
          <div className="changesList" ref={box}>
            <div style={{ height: windowed.getTotalSize(), position: 'relative' }}>
              {windowed.getVirtualItems().map(({ index, start }) => {
                const row = rows[index]
                if (row.type === 'head')
                  return (
                    <div
                      key={'head' + row.staged}
                      className="changesHead"
                      style={{ top: start, height: tall }}
                    >
                      <button
                        className="grow"
                        aria-expanded={!folded[Number(row.staged)]}
                        onClick={() => {
                          const next = [...folded]
                          next[Number(row.staged)] = !next[Number(row.staged)]
                          setFolded(next)
                        }}
                      >
                        {folded[Number(row.staged)] ? <ChevronRight /> : <ChevronDown />}
                        {tr(row.staged ? 'staged' : 'changes')} {row.count}
                      </button>
                      <button
                        data-id={row.staged ? 'unstageAll' : 'stageAll'}
                        title={tr(row.staged ? 'unstage' : 'stage') + ' · ' + tr('all')}
                        disabled={conflicts || !!busy}
                        onClick={() => stage(row.staged)}
                      >
                        {row.staged ? <Minus /> : <Plus />}
                      </button>
                    </div>
                  )
                const x = row.change
                return (
                  <div
                    key={x.file + x.staged}
                    className={'changeRow' + (same(x, target) ? ' on' : '')}
                    style={{ top: start, height: tall }}
                    onContextMenu={(e) =>
                      openMenu(e, [
                        x.code !== 'D' && { label: tr('openFile'), run: () => openFile(x.file) },
                        {
                          label: tr(x.staged ? 'unstage' : 'stage'),
                          run: () => void stage(x.staged, x)
                        },
                        { label: tr('note'), run: () => annotate(x.file) },
                        '-',
                        !x.staged &&
                          x.code !== 'U' && {
                            label: tr(isNew(x) ? 'trash' : 'discardFile'),
                            danger: true,
                            run: () => void discard(x)
                          }
                      ])
                    }
                  >
                    <button
                      className="grow"
                      title={(x.original ? x.original + ' → ' : '') + x.file}
                      onClick={() => show({ kind: 'file', file: x.file, staged: x.staged })}
                      draggable={x.code !== 'D'}
                      onDragStart={(e) => dragOut(e, { sid, files: [x.file] })}
                      onDoubleClick={() => x.code !== 'D' && openFile(x.file)}
                    >
                      <ChangedFile {...x} />
                    </button>
                    <Counts {...x} />
                    {!x.staged && x.code !== 'U' && (
                      <button
                        className="onHover"
                        title={tr(isNew(x) ? 'trash' : 'discardFile')}
                        onClick={() => discard(x)}
                      >
                        <Undo2 />
                      </button>
                    )}
                    {x.code !== 'U' && (
                      <button
                        title={tr(x.staged ? 'unstage' : 'stage')}
                        disabled={!!busy}
                        onClick={() => stage(x.staged, x)}
                      >
                        {x.staged ? <Minus /> : <Plus />}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ) : (
          !history &&
          target?.kind !== 'branch' && (
            <div className="blankPane">
              <Check />
              <p>{tr('clean')}</p>
              <button data-id="showHistory" onClick={() => setHistory(true)}>
                {tr('history')}
              </button>
            </div>
          )
        )}
        {history && (
          <div className="historyList" aria-label={tr('history')}>
            {info.history.map((entry) => {
              const [ref, ...subject] = entry.split('\t')
              return (
                <button
                  key={ref}
                  className={target?.kind === 'commit' && target.ref === ref ? 'on' : ''}
                  onClick={() => show({ kind: 'commit', ref })}
                >
                  <code>{ref}</code>
                  <span className="clip">{subject.join('\t')}</span>
                </button>
              )
            })}
          </div>
        )}
        {selected?.code === 'U' ? (
          <Conflicts
            key={selected.file}
            {...{ sid, run }}
            file={selected.file}
            version={info}
            saved={announce}
            plain={
              <>
                <div className="conflictBar" role="alert">
                  <b className="grow">{tr('conflict')}</b>
                  {(['ours', 'theirs'] as const).map((side) => (
                    <button
                      key={side}
                      onClick={async () => {
                        if (await verify(tr(side) + '?'))
                          await act('resolve', () => run('resolve', { sid, side, file: selected.file }))
                      }}
                    >
                      {tr(side)}
                    </button>
                  ))}
                </div>
                {patch.text && (
                  <Patch {...{ annotate, text: patch.text }} name={selected.file} reverse={false} />
                )}
              </>
            }
          />
        ) : !patch.text && calm && target ? (
          <div className="blankPane" role="status">
            <p>{tr('onlySpaces')}</p>
            <button
              data-id="showSpaces"
              onClick={() => {
                setCalm(false)
                void show(target, files, false)
              }}
            >
              {tr('showSpaces')}
            </button>
          </div>
        ) : (
          patch.text && (
            <Patch
              {...{ annotate, text: patch.text, reverse: !!selected?.staged, calm, whole }}
              setCalm={(next) => {
                setCalm(next)
                void show(target, files, next)
              }}
              name={selected?.file || (target && target.kind !== 'file' ? target.ref : '')}
              apply={
                selected?.code === 'M' && !calm
                  ? (row) => void stage(selected.staged, selected, row)
                  : undefined
              }
            />
          )
        )}
      </div>
    </section>
  )
}
