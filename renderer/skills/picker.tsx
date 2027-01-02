import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, File, Library, Search, Sparkles } from 'lucide-react'
import { readFront } from '../../core/skills/front'
import { skillFile } from '../../core/skills/paths'
import { sections } from '../../core/skills/search'
import type { SkillCard, SkillDetail } from '../../shared/skills'
import { counted, tr } from '../i18n'
import { Counted } from '../git/counted'
import { Markdown } from '../sessions/markdown'
import { LoadFailed, useInitialLoad } from '../shell/initialLoad'
import { Modal } from '../shell/modal'
import { keyLabel } from '../shell/tooltip'
import { choose, leave, useChosen } from './chosen'
import { textOf } from './draft'
import { Lines } from './parts'

const { call } = window.shikaki
const titles: Record<string, string> = { recent: 'skillsRecent', mine: 'skillsMine', shared: 'skillsOrg' }
const row = (ref: string) => 'skill-row-' + ref

/** Finds the skills that go with the next message. The one that is marked is shown beside the list. */
export function SkillPicker({
  sid,
  manage,
  close
}: {
  sid: number
  /** Goes to the library, where skills are made. */
  manage: () => void
  close: () => void
}) {
  const { data, placeholder } = useInitialLoad<SkillCard[]>(
    () => call('skills', { do: 'list' }).then((x) => x.list ?? []),
    sid
  )
  const given = useChosen(sid)
  const [query, search] = useState('')
  const [at, move] = useState<string>()
  const list = useRef<HTMLDivElement>(null)
  const groups = useMemo(
    () => (data ? sections(data.filter((x) => x.usable).map(found), query, ['mine', 'shared']) : []),
    [data, query]
  )
  const all = groups.flatMap((x) => x.items)
  const marked = all.find((x) => x.card.ref === at) ?? all[0]
  const on = (ref: string) => given.some((x) => x.ref === ref)
  const toggle = ({ card }: Item) => (on(card.ref) ? (leave(sid, card.ref), true) : choose(sid, card))
  const step = (by: number) => {
    const next = all[(all.indexOf(marked) + by + all.length) % all.length]
    if (!next) return
    move(next.card.ref)
    requestAnimationFrame(() =>
      list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
    )
  }
  return (
    <Modal title={tr('skillPick')} close={close} wide id="skillPicker">
      {!data ? (
        placeholder
      ) : !data.length ? (
        <div className="emptyCard">
          <Sparkles />
          <h2>{tr('skillsEmpty')}</h2>
          <p>{tr('skillsEmptyHelp')}</p>
          <button
            className="primary"
            onClick={() => {
              close()
              manage()
            }}
          >
            {tr('skillsToLibrary')}
          </button>
        </div>
      ) : (
        <div className="skillPicker">
          <label className="findBox">
            <Search />
            <input
              type="search"
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls="skillList"
              aria-activedescendant={marked && row(marked.card.ref)}
              value={query}
              placeholder={tr('skillsFindHelp')}
              aria-label={tr('skillsFind')}
              onChange={(e) => {
                search(e.target.value)
                move(undefined)
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
                if (by) {
                  e.preventDefault()
                  step(by)
                } else if (e.key === 'Enter' && marked) {
                  e.preventDefault()
                  // With the key held, more can follow.
                  if (e.metaKey || e.ctrlKey) toggle(marked)
                  else if (choose(sid, marked.card)) close()
                } else if (e.key === 'Escape' && query) {
                  e.preventDefault()
                  e.stopPropagation()
                  search('')
                }
              }}
            />
          </label>
          <div className="skillChoice">
            <div
              className="skillRows"
              role="listbox"
              id="skillList"
              aria-multiselectable
              aria-label={tr('skillPick')}
              ref={list}
            >
              {groups.map(({ key, items }) => (
                <div role="group" key={key} aria-label={key ? tr(titles[key]) : undefined}>
                  {key && <h3>{tr(titles[key])}</h3>}
                  {items.map((x) => (
                    <button
                      key={x.card.ref}
                      id={row(x.card.ref)}
                      role="option"
                      tabIndex={-1}
                      data-ref={x.card.ref}
                      data-chosen={on(x.card.ref)}
                      aria-selected={x === marked}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        move(x.card.ref)
                        toggle(x)
                      }}
                      onPointerMove={() => x !== marked && move(x.card.ref)}
                    >
                      <Sparkles />
                      <span className="grow">
                        <b className="clip">{x.name}</b>
                        <small className="clip">{x.description || tr('noDescription')}</small>
                      </span>
                      {on(x.card.ref) && <Check className="chosenMark" aria-label={tr('skillChosen')} />}
                    </button>
                  ))}
                </div>
              ))}
              {!all.length && <p className="blank">{tr('empty')}</p>}
            </div>
            {marked && <Glance key={marked.card.ref} card={marked.card} />}
          </div>
          <footer className="modalFoot">
            <small className="grow">
              {given.length ? (
                <Counted name="skillsCount" n={given.length} />
              ) : (
                tr('skillsKeys').replace('{key}', keyLabel('⏎'))
              )}
            </small>
            <button
              type="button"
              className="quietButton"
              data-id="toLibrary"
              onClick={() => {
                close()
                manage()
              }}
            >
              <Library />
              {tr('skillsToLibrary')}
            </button>
            <button type="button" className="primary" data-id="pickDone" onClick={close}>
              {tr('skillsDone')}
            </button>
          </footer>
        </div>
      )}
    </Modal>
  )
}
/** As much of a long text as a look at it needs. */
const glance = 6000
type Item = ReturnType<typeof found>
const found = (card: SkillCard) => ({
  card,
  name: card.name,
  description: card.description,
  tags: card.tags,
  used: card.used,
  group: card.group
})
/** What the marked skill says, so that nobody has to guess from its name. */
function Glance({ card }: { card: SkillCard }) {
  const [shown, setShown] = useState<{ detail: SkillDetail; text: string }>()
  const [failed, fail] = useState(false)
  const [attempt, again] = useState(0)
  useEffect(() => {
    let live = true
    fail(false)
    // Whoever runs through the list does not wait for every one of them.
    const timer = setTimeout(async () => {
      try {
        const { detail } = await call('skills', { do: 'open', ref: card.ref })
        const now = detail?.versions.find((x) => x.n === detail.version)
        const main = now?.files.find((x) => x.path === skillFile)
        const text = await textOf(main)
        if (live && detail) setShown({ detail, text: text ?? '' })
      } catch {
        if (live) fail(true)
      }
    }, 110)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [card.ref, attempt])
  const body = useMemo(() => readFront(shown?.text ?? '').body, [shown])
  const [whole, readOn] = useState('')
  const files = shown?.detail.versions.find((x) => x.n === shown.detail.version)?.files ?? []
  return (
    <section className="skillGlance" aria-label={card.name}>
      <header>
        <b>{card.name}</b>
        <small>
          v{card.version} · {card.author === 'local' ? tr('you') : card.author}
        </small>
      </header>
      {card.description && <p>{card.description}</p>}
      {failed ? (
        <div className="loadState">
          <LoadFailed retry={() => again((n) => n + 1)} />
        </div>
      ) : shown ? (
        <>
          {files.length > 1 && (
            <ul key={card.ref}>
              <Lines
                list={files}
                most={6}
                line={(x) => (
                  <li key={x.path} className="clip">
                    <File />
                    {x.path}
                  </li>
                )}
              />
            </ul>
          )}
          <Markdown text={whole === card.ref ? body : body.slice(0, glance)} />
          {whole !== card.ref && body.length > glance && (
            <button type="button" className="textButton" onClick={() => readOn(card.ref)}>
              {counted('runWhole', body.split('\n').length)}
            </button>
          )}
        </>
      ) : (
        <div className="skeletonLines" role="status" aria-label={tr('loading')}>
          <i />
          <i />
          <i />
        </div>
      )}
    </section>
  )
}
