import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, Folder, FolderX, Folders, History, RotateCw, Search, X } from 'lucide-react'
import type { ChatMessage, PastSession, Run, Snapshot } from '../../shared/model'
import { fmt, locale, providerName, tr } from '../i18n'
import { Transcript } from '../conversation/transcript'
import { Modal } from '../shell/modal'
import { preferencesStore as storage } from '../shell/preferences'
import { ProviderMark } from '../shell/providerMark'
import { toast } from '../shell/toast'
import { folderName } from '../sidebar/rows'
import { ago } from '../sidebar/state'

type Talk = { key: string; messages: ChatMessage[]; more: boolean }
/** Enough to recognize a conversation. The whole of it is there once it is brought in. */
const shown = 60
const idle = async () => undefined

/** The conversations of Claude Code and Codex on this computer, to look into and to go on with here. */
export function Past({
  snapshot,
  run,
  close,
  select
}: {
  snapshot: Snapshot
  run: Run
  close: () => void
  select: (sid: number) => void
}) {
  const [found, setFound] = useState<{ sessions: PastSession[]; more: boolean }>()
  const [automated, setAutomated] = useState(false)
  const [reading, setReading] = useState(false)
  const [source, setSource] = useState('')
  const [folder, setFolder] = useState('')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [at, setAt] = useState('')
  const [talk, setTalk] = useState<Talk>()
  const [placed, setPlace] = useState<number>()
  // The first conversation that is brought in may also bring the first folder.
  const place = placed ?? snapshot.t?.project ?? snapshot.projects[0]?.id
  /** How many of the chosen ones are done while they are brought in. */
  const [progress, setProgress] = useState<number>()
  const taking = progress !== undefined
  const list = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const q = useDeferredValue(query.trim().toLowerCase())
  const now = Date.now()

  async function read() {
    setReading(true)
    const result = await run('pastSessions', { automated })
    setReading(false)
    setFound((old) => result ?? old ?? { sessions: [], more: false })
  }
  useEffect(() => void read(), [automated])
  const all = found?.sessions ?? []
  const sources = [...new Set(all.map((x) => x.provider))].sort()
  const ofSource = useMemo(() => all.filter((x) => !source || x.provider === source), [found, source])
  const folders = useMemo(() => {
    const counts = new Map<string, { count: number; missing: boolean }>()
    for (const x of ofSource)
      counts.set(x.folder, { count: (counts.get(x.folder)?.count ?? 0) + 1, missing: x.missing })
    return [...counts].map(([root, x]) => ({ root, ...x }))
  }, [ofSource])
  const within = folders.some((x) => x.root === folder) ? folder : ''
  const rows = useMemo(() => {
    const words = q.split(/\s+/).filter(Boolean)
    return ofSource.filter((x) => {
      const text = [x.title, x.folder, x.branch].join(' ').toLowerCase()
      return (!within || x.folder === within) && words.every((word) => text.includes(word))
    })
  }, [ofSource, within, q])
  const current = all.find((x) => x.key === at)
  /** Without its folder a conversation needs another one to go to. */
  const free = (x: PastSession) => !x.known && (!x.missing || snapshot.projects.length > 0)
  const open = rows.filter(free)
  const chosen = all.filter((x) => picked.has(x.key) && free(x))
  const every = open.length > 0 && open.every((x) => picked.has(x.key))

  useEffect(() => {
    if (!at) return
    let live = true
    void run('pastTalk', { key: at }).then((result) => {
      if (!live) return
      const messages = (result?.messages ?? []).map((m, i): ChatMessage => ({
        ...m,
        id: i + 1,
        sid: 0,
        provider: null,
        usage: null
      }))
      setTalk({
        key: at,
        messages: messages.slice(-shown),
        more: messages.length > shown || !!result?.shortened
      })
    })
    return () => {
      live = false
    }
  }, [at])
  // The latest words tell best which conversation it was.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [talk])

  const toggle = (keys: string[], on: boolean) =>
    setPicked((old) => {
      const next = new Set(old)
      for (const key of keys)
        if (on) next.add(key)
        else next.delete(key)
      return next
    })
  function step(by: number) {
    const next = rows[Math.max(0, Math.min(rows.length - 1, rows.findIndex((x) => x.key === at) + by))]
    if (!next) return
    setAt(next.key)
    list.current?.querySelector<HTMLElement>(`[data-key="${next.key}"]`)?.focus()
  }
  async function take(items: PastSession[], go: boolean) {
    if (taking || !items.length) return
    const taken: number[] = []
    let shortened = 0
    let failed = 0
    // A few at a time, so that one sees it move.
    for (let i = 0; i < items.length; i += 4) {
      setProgress(i)
      const keys = items.slice(i, i + 4).map((x) => x.key)
      const result = await run('takeOver', { keys, ...(place && { place }) })
      if (!result) {
        failed += items.length - i
        break
      }
      taken.push(...result.taken)
      shortened += result.shortened
      failed += result.failed
    }
    setProgress(undefined)
    toast(
      [
        taken.length > 0 && tr('pastTaken').replace('{n}', String(taken.length)),
        shortened > 0 && tr('pastShort').replace('{n}', String(shortened)),
        failed > 0 && tr('pastFailed').replace('{n}', String(failed))
      ]
        .filter(Boolean)
        .join(' '),
      { kind: taken.length ? 'done' : 'error' }
    )
    setPicked(new Set())
    if (go && taken[0]) return select(taken[0])
    await read()
  }
  const target = (
    <label className="pastPlace">
      <FolderX />
      {tr('pastPlace')}
      <select data-id="pastPlace" value={place} onChange={(e) => setPlace(Number(e.target.value))}>
        {snapshot.projects.map((p) => (
          <option key={p.id} value={p.id}>
            {storage.getItem(`alias:${p.id}`) || folderName(p.root)}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <Modal title={tr('past')} close={close} busy={taking} id="past">
      <div className="past" data-look={!!current}>
        <nav className="pastSide" aria-label={tr('pastWhere')}>
          <div role="group" aria-label={tr('providers')}>
            <button aria-pressed={!source} onClick={() => setSource('')}>
              <History />
              <span className="grow clip">{tr('all')}</span>
              <small className="tabular">{all.length}</small>
            </button>
            {sources.map((name) => (
              <button
                key={name}
                data-source={name}
                aria-pressed={source === name}
                onClick={() => setSource(source === name ? '' : name)}
              >
                <ProviderMark name={name} />
                <span className="grow clip">{providerName(name)}</span>
                <small className="tabular">{all.filter((x) => x.provider === name).length}</small>
              </button>
            ))}
          </div>
          <h3 className="sideLabel">{tr('pastFolders')}</h3>
          <div className="pastFolders" role="group" aria-label={tr('pastFolders')}>
            <button aria-pressed={!within} onClick={() => setFolder('')}>
              <Folders />
              <span className="grow clip">{tr('all')}</span>
              <small className="tabular">{ofSource.length}</small>
            </button>
            {folders.map((x) => (
              <button
                key={x.root}
                data-missing={x.missing}
                title={x.missing ? tr('pastMissing') + ' · ' + x.root : x.root}
                aria-pressed={within === x.root}
                onClick={() => setFolder(within === x.root ? '' : x.root)}
              >
                {x.missing ? <FolderX /> : <Folder />}
                <span className="grow clip">{folderName(x.root)}</span>
                <small className="tabular">{x.count}</small>
              </button>
            ))}
          </div>
          <label className="pastAuto">
            <span className="grow">{tr('pastAutomated')}</span>
            <input
              type="checkbox"
              data-id="pastAutomated"
              checked={automated}
              onChange={(e) => setAutomated(e.target.checked)}
            />
          </label>
        </nav>
        <section className="pastMain">
          <div className="pastTools">
            <label className="pastSearch">
              <Search />
              <input
                type="search"
                autoFocus
                value={query}
                placeholder={tr('pastSearch')}
                aria-label={tr('pastSearch')}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowDown' || e.nativeEvent.isComposing) return
                  e.preventDefault()
                  step(at ? 0 : 1)
                }}
              />
            </label>
            <button
              className="iconButton"
              title={tr('refresh')}
              data-busy={reading}
              disabled={reading}
              onClick={read}
            >
              <RotateCw />
            </button>
          </div>
          {rows.length > 0 && (
            <label className="pastAll">
              <input
                type="checkbox"
                data-id="pastAll"
                checked={every}
                disabled={!open.length}
                onChange={() =>
                  toggle(
                    open.map((x) => x.key),
                    !every
                  )
                }
              />
              <span className="tabular">{tr('pastShown').replace('{n}', String(rows.length))}</span>
              {found?.more && !q && !within && <small>{tr('pastMore')}</small>}
            </label>
          )}
          <div
            className="pastList"
            ref={list}
            role="list"
            aria-busy={reading}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
              e.preventDefault()
              step(e.key === 'ArrowDown' ? 1 : -1)
            }}
          >
            {!found ? (
              <div className="pastBlank" role="status">
                <i className="spinner" />
                <p>{tr('loading')}</p>
              </div>
            ) : !rows.length ? (
              <div className="pastBlank" role="status">
                {all.length ? <Search /> : <History />}
                <p>{tr(all.length ? 'noHits' : 'pastNone')}</p>
                {all.length > 0 && (
                  <button
                    onClick={() => {
                      setQuery('')
                      setFolder('')
                      setSource('')
                    }}
                  >
                    {tr('reset')}
                  </button>
                )}
              </div>
            ) : (
              rows.map((x) => (
                <div key={x.key} role="listitem" className="pastRow" data-on={x.key === at}>
                  {x.known ? (
                    <Check className="pastKnown" />
                  ) : (
                    <input
                      type="checkbox"
                      aria-label={x.title}
                      checked={picked.has(x.key)}
                      disabled={!free(x)}
                      onChange={(e) => toggle([x.key], e.target.checked)}
                    />
                  )}
                  <button
                    data-key={x.key}
                    aria-current={x.key === at || undefined}
                    onClick={() => setAt(x.key)}
                    onDoubleClick={() => (x.known ? select(x.known) : free(x) && void take([x], true))}
                    onKeyDown={(e) => {
                      if (e.key !== ' ' || !free(x)) return
                      e.preventDefault()
                      toggle([x.key], !picked.has(x.key))
                    }}
                  >
                    <b className="clip">{x.title}</b>
                    <small>
                      <ProviderMark name={x.provider} />
                      <span className="clip">{folderName(x.folder)}</span>
                      {x.known ? <em>{tr('pastHere')}</em> : x.missing && <em>{tr('pastGone')}</em>}
                      <time className="tabular" title={fmt(x.updated)}>
                        {ago(x.updated, now, locale)}
                      </time>
                    </small>
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
        {current ? (
          <section className="pastLook" aria-label={current.title}>
            <header>
              <div className="grow">
                <h3>{current.title}</h3>
                <p>
                  <ProviderMark name={current.provider} />
                  <span className="clip" title={current.folder}>
                    {[folderName(current.folder), current.branch, fmt(current.updated)]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </p>
              </div>
              <button className="iconButton" title={tr('pastBack')} onClick={() => setAt('')}>
                <X />
              </button>
            </header>
            <div className="pastTalk" key={current.key}>
              {talk?.key !== current.key ? (
                <i className="spinner" />
              ) : talk.messages.length ? (
                <>
                  {talk.more && <p className="eventLine">{tr('pastLast')}</p>}
                  <Transcript
                    messages={talk.messages}
                    sid={0}
                    root={current.folder}
                    run={idle as Run}
                    provider={current.provider}
                    inner
                  />
                  <div ref={end} />
                </>
              ) : (
                <p className="eventLine">{tr('pastUnread')}</p>
              )}
            </div>
            <footer>
              {current.missing && !current.known && (
                <p className="pastNote">
                  {tr(snapshot.projects.length ? 'pastMissingHelp' : 'pastMissingNone')}
                </p>
              )}
              {current.missing && !current.known && snapshot.projects.length > 0 && target}
              <span className="grow" />
              {current.known ? (
                <button className="primary" data-id="pastOpen" onClick={() => select(current.known!)}>
                  {tr('pastOpen')}
                  <ArrowRight />
                </button>
              ) : (
                <button
                  className={chosen.length ? undefined : 'primary'}
                  data-id="pastContinue"
                  disabled={!free(current) || taking || (talk?.key === current.key && !talk.messages.length)}
                  data-busy={taking}
                  onClick={() => take([current], true)}
                >
                  {tr('pastContinue')}
                  <ArrowRight />
                </button>
              )}
            </footer>
          </section>
        ) : (
          <section className="pastLook pastBlank">
            <History />
            <p>{tr('pastPick')}</p>
            <small>{tr('pastSafe')}</small>
          </section>
        )}
        {chosen.length > 0 && (
          <div className="pastFoot">
            <button className="quietButton" onClick={() => setPicked(new Set())}>
              <X />
              {tr('pastClear')}
            </button>
            {chosen.some((x) => x.missing) && target}
            <span className="grow" />
            <button
              className="primary"
              data-id="pastTake"
              data-busy={taking}
              disabled={taking}
              onClick={() => take(chosen, false)}
            >
              <span className="tabular">
                {taking
                  ? progress + ' / ' + chosen.length
                  : tr('pastTake').replace('{n}', String(chosen.length))}
              </span>
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
