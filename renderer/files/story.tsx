import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { Run } from '../../shared/model'
import type { FileCommit } from '../../shared/review'
import { locale, tr } from '../i18n'
import { Patch } from '../git/patch'
import { ago } from '../sidebar/state'

/** The commits that changed a file, and what each of them did to it. */
export function FileStory({
  sid,
  file,
  run,
  first,
  annotate,
  close
}: {
  sid: number
  file: string
  run: Run
  /** The commit to begin with. It may be older than those that were read. */
  first?: FileCommit
  annotate: (text: string) => void
  close: () => void
}) {
  const [list, setList] = useState<FileCommit[]>()
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [chosen, choose] = useState<FileCommit | undefined>(first)
  const [patch, setPatch] = useState<string>()
  const [calm, setCalm] = useState(false)
  const rows = useRef<HTMLDivElement>(null)
  async function read(skip: number) {
    setBusy(true)
    const next = await run('fileStory', { sid, file, skip })
    setBusy(false)
    if (!next) return setList((old) => old ?? [])
    setList((old) => (skip ? [...(old ?? []), ...next.commits] : next.commits))
    setMore(next.more)
    if (!skip) choose((old) => old ?? next.commits[0])
  }
  useEffect(() => {
    void read(0)
  }, [sid, file])
  useEffect(() => {
    if (first) choose(first)
  }, [first])
  useEffect(() => {
    if (!chosen) return
    let live = true
    setPatch(undefined)
    void run('storyPatch', { sid, file: chosen.file || file, hash: chosen.hash, calm }).then(
      (text) => live && setPatch(text ?? '')
    )
    return () => {
      live = false
    }
  }, [chosen?.hash, chosen?.file, calm])
  function move(e: React.KeyboardEvent) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!by || !list?.length) return
    e.preventDefault()
    const at = Math.max(0, Math.min(list.length - 1, list.findIndex((x) => x.hash === chosen?.hash) + by))
    choose(list[at])
    rows.current?.querySelectorAll<HTMLElement>('button[data-hash]')[at]?.focus()
  }
  const listed = list?.some((x) => x.hash === chosen?.hash)
  return (
    <div
      className="fileStory"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return
        e.stopPropagation()
        close()
      }}
    >
      <div className="paneBar">
        <b className="grow">{tr('fileStory')}</b>
        <button data-id="closeStory" title={tr('close')} onClick={close}>
          <X />
        </button>
      </div>
      {!list ? (
        <div className="skeletonLines" role="status" aria-label={tr('loading')}>
          <i />
          <i />
          <i />
        </div>
      ) : !list.length && !chosen ? (
        <div className="blankPane" role="status">
          <p>{tr('noStory')}</p>
        </div>
      ) : (
        <>
          <div className="storyList" ref={rows} onKeyDown={move}>
            {[...(chosen && !listed ? [chosen] : []), ...list].map((x) => (
              <button
                key={x.hash}
                data-hash={x.hash}
                aria-pressed={x.hash === chosen?.hash}
                title={x.subject}
                onClick={() => choose(x)}
              >
                <span className="clip">{x.subject}</span>
                <small>
                  {x.author} · {ago(x.at, Date.now(), locale)}
                </small>
                <code>{x.short}</code>
              </button>
            ))}
            {more && (
              <button className="quietButton" disabled={busy} onClick={() => void read(list.length)}>
                {tr(busy ? 'loading' : 'olderOnes')}
              </button>
            )}
          </div>
          {chosen && patch !== undefined && (
            <Patch
              {...{ annotate, calm, setCalm }}
              text={patch}
              name={chosen.file && chosen.file !== file ? chosen.file : file}
              reverse={false}
            />
          )}
        </>
      )}
    </div>
  )
}
