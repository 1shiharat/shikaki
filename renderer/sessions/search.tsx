import { useEffect, useRef, useState } from 'react'
import { GitFork, Search } from 'lucide-react'
import type { Hit, Run } from '../../shared/model'
import { fmt, locale, providerName, tr } from '../i18n'
import { LoadFailed } from '../shell/initialLoad'
import { ago } from '../sidebar/state'

/** Finds what was said in a conversation or a room. What is found follows the typing. */
export function SearchPane({
  sid,
  run,
  jump,
  room
}: {
  sid: number
  run: Run
  jump: (id: number) => void
  /** Several speak there, and nobody can go on from the middle. */
  room?: boolean
}) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Hit[]>()
  const [failed, setFailed] = useState(false)
  const latest = useRef(0)
  const words = query.trim()
  async function find() {
    const n = ++latest.current
    const found = words ? await run('search', { sid, q: words }) : undefined
    // An earlier search may take longer than a later one.
    if (latest.current !== n) return
    setHits(found)
    setFailed(!!words && !found)
  }
  useEffect(() => {
    const timer = setTimeout(() => void find(), words ? 140 : 0)
    return () => clearTimeout(timer)
  }, [words, sid])
  const step = (from: HTMLElement, by: number) => {
    const all = [...from.closest('.searchPane')!.querySelectorAll<HTMLElement>('input, .searchHit > .grow')]
    all[all.indexOf(from) + by]?.focus()
  }
  return (
    <section
      className="searchPane"
      onKeyDown={(e) => {
        if (!['ArrowDown', 'ArrowUp'].includes(e.key) || e.nativeEvent.isComposing) return
        e.preventDefault()
        step(e.target as HTMLElement, e.key === 'ArrowDown' ? 1 : -1)
      }}
    >
      <form
        className="paneBar"
        onSubmit={(e) => {
          e.preventDefault()
          void find()
        }}
      >
        <label className="findBox grow">
          <Search />
          <input
            autoFocus
            type="search"
            aria-label={tr('searchChat')}
            placeholder={tr('searchChat')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {!!hits?.length && <small className="tabular">{hits.length}</small>}
      </form>
      <div className="paneScroll">
        {failed && (
          <div className="loadState" role="status">
            <LoadFailed retry={() => void find()} />
          </div>
        )}
        {hits?.length === 0 && <p role="status">{tr('empty')}</p>}
        {hits?.map((x) => (
          <div className="searchHit" key={x.id}>
            <button className="grow" data-hit={x.id} onClick={() => jump(x.id)}>
              <small>
                <b className="clip">
                  {x.who.bot ?? (x.who.ai !== undefined ? providerName(x.who.ai) : tr('you'))}
                </b>
                <time title={fmt(x.at)}>{ago(x.at, Date.now(), locale)}</time>
              </small>
              <span>
                {x.before}
                <mark>{x.hit}</mark>
                {x.after}
              </span>
            </button>
            {!room && (
              <button
                className="iconButton"
                title={tr('fork')}
                onClick={() => run('fork', { sid, until: x.id })}
              >
                <GitFork />
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
