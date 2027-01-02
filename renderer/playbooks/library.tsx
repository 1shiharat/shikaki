import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow,
  CornerDownLeft,
  Download,
  FolderInput,
  Library as Shelf,
  ListChecks,
  Monitor,
  Plus,
  RefreshCw,
  Search,
  Sparkles
} from 'lucide-react'
import type { Release } from '../../core/playbooks/library'
import type { LibraryState } from '../../shared/playbooks/actions'
import type { Run, Snapshot } from '../../shared/model'
import type { SkillCard } from '../../shared/skills'
import { finds } from '../../core/skills/search'
import { counted, locale, tr } from '../i18n'
import { PageHead } from '../settings/parts'
import { useInitialLoad } from '../shell/initialLoad'
import { openMenu } from '../shell/menu'
import { chooseNamed, skillsChanged } from '../skills/chosen'
import { asPrompt, kindList, kinds, readSteps, type Kind } from './content'
import { ItemEditor, type Send } from './editor'
import { ItemView, stateOf } from './item'
import { BringSkills } from '../skills/bring'
import { SkillPage } from '../skills/page'
import { spotNames } from '../skills/places'
import { ago } from '../sidebar/state'
import { preferencesStore } from '../shell/preferences'

type Filter = Kind | 'all' | 'review'
type Making = { kind: Kind; from?: Release }
const orders = { updated: 'sortUpdated', used: 'sortUsed', times: 'sortTimes', name: 'sortName' } as const
type Order = keyof typeof orders
type Shown = {
  kind: Kind
  name: string
  description: string
  author: string
  active: boolean
  updated: number
  used: number
  times: number
  words: (string | undefined)[]
}
type Card = Shown &
  ({ stack: ReturnType<typeof stacks>[number] } | { skill: SkillCard; item?: Release; review?: Release })

/** One entry per name: the version in use, or the newest one that could be. */
function stacks(state: LibraryState) {
  const groups = new Map<string, Release[]>()
  for (const x of state.entries) {
    if (x.kind === 'skill') continue
    const key = x.kind + ':' + x.name
    groups.set(key, [...(groups.get(key) ?? []), x])
  }
  return [...groups].map(([key, list]) => {
    const versions = list.sort((a, b) => b.version - a.version)
    const active = versions.find((x) => state.active.includes(x.digest))
    const newest = versions.find((x) => x.eligible && x.state === 'published')
    const item = active ?? newest ?? versions[0]
    return {
      key,
      item,
      versions,
      active: !!active,
      newer: !!active && !!newest && newest.version > active.version
    }
  })
}
/** Everything worth reusing: made here, or handed out by the organization. */
export function Library({
  sid,
  run,
  snapshot,
  annotate,
  use
}: {
  sid: number
  run: Run
  snapshot: Snapshot
  annotate: (value: string) => void
  /** Takes a skill along into the conversation. */
  use: (skill: { ref: string; name: string }) => void
}) {
  // One read for the whole shelf: one failure to tell, and one press to try again.
  const readAll = async () => {
    const [state, skills] = await Promise.all([
      run('library', { sid, command: { action: 'list' } }),
      run('skills', { do: 'list' })
    ])
    return state && skills?.list ? { state, skills: skills.list } : undefined
  }
  const shelf = useInitialLoad<{ state: LibraryState; skills: SkillCard[] }>(readAll, sid)
  const data = shelf.data?.state
  const skills = shelf.data?.skills
  const [opened, openSkill] = useState<string>()
  const [bringing, bring] = useState<{ paths?: string[] }>()
  const [over, setOver] = useState(false)
  const [order, setOrder] = useState<Order>(() => {
    const kept = preferencesStore.getItem('shelf')
    return kept && Object.hasOwn(orders, kept) ? (kept as Order) : 'updated'
  })
  const [tag, pickTag] = useState('')
  const grid = useRef<HTMLUListElement>(null)
  const from = useRef('')
  const [query, search] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [shown, show] = useState<string>()
  const [making, make] = useState<Making>()
  const [reading, read] = useState(false)
  const managed = !!snapshot.org?.schema
  const all = useMemo(() => (data && skills ? cardsOf(data, skills) : []), [data, skills])
  // Coming back from a skill, the eye and the keyboard are where they left.
  useEffect(() => {
    if (opened || !from.current) return
    grid.current?.querySelector<HTMLElement>(`[data-ref="${from.current}"] .shelfOpen`)?.focus()
    from.current = ''
  }, [opened])
  if (!data || !skills) return shelf.placeholder
  const send: Send = async (command) => {
    const next = await run('library', { sid, command })
    if (next) shelf.setData((x) => x && { ...x, state: next })
    return next
  }
  async function reread() {
    skillsChanged()
    const next = await readAll()
    if (next) shelf.setData(next)
  }
  /** What a way of working names goes along with it. */
  const put = (text: string, from: Release) => {
    void chooseNamed(sid, readSteps(from.body)?.skills ?? [])
    annotate(text)
  }
  const open = (ref: string) => {
    from.current = ref
    openSkill(ref)
    document.querySelector('.pageView')?.scrollTo(0, 0)
  }
  if (opened)
    return (
      <SkillPage
        key={opened}
        refId={opened}
        {...{ run, snapshot, use }}
        state={data}
        send={async (command) => {
          const next = await send(command)
          if (next) void reread()
          return next
        }}
        back={() => openSkill(undefined)}
        show={open}
        touched={() => void reread()}
      />
    )
  const waiting = data.entries.filter((x) => x.state === 'review').length
  const tags = [...new Set(skills.flatMap((x) => x.tags))].sort((a, b) => a.localeCompare(b)).slice(0, 24)
  const words = query.trim()
  const reviewOf = (x: Card) => ('skill' in x ? x.review : x.stack.versions.find((y) => y.state === 'review'))
  const list = all
    .filter(
      (x) =>
        (filter === 'all' || (filter === 'review' ? !!reviewOf(x) : x.kind === filter)) &&
        (!tag || ('skill' in x && x.skill.tags.includes(tag))) &&
        finds(words, x.name, x.description, x.author, tr(x.kind), ...x.words)
    )
    .sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        (order === 'name' ? 0 : b[order] - a[order]) ||
        a.name.localeCompare(b.name, locale, { numeric: true })
    )
  const item = data.entries.find((x) => x.digest === shown)
  const makeMenu = (e: React.MouseEvent) =>
    openMenu(
      e,
      kindList.map((kind) => {
        const Icon = kinds[kind]
        return { label: tr(kind), id: 'make-' + kind, icon: <Icon />, run: () => make({ kind }) }
      })
    )
  // A dialog in front takes its files itself.
  const takes = (e: React.DragEvent) =>
    !bringing && !making && !item && e.dataTransfer.types.includes('Files')
  return (
    <div
      className="sheet libraryPage"
      data-over={over}
      onDragOver={(e) => {
        if (!takes(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        if (!takes(e)) return
        e.preventDefault()
        setOver(false)
        const paths = [...e.dataTransfer.files].map((x) => window.shikaki.placeOf(x)).filter(Boolean)
        if (paths.length) bring({ paths })
      }}
    >
      {over && (
        <p className="shelfDrop">
          <FolderInput />
          {tr('skillDropShelf')}
        </p>
      )}
      <PageHead title={tr('library')} help={tr('libraryHelp')}>
        {managed && (
          <button
            className="iconButton"
            title={tr('refresh')}
            data-busy={reading}
            onClick={async () => {
              read(true)
              await send({ action: 'library' })
              await reread()
              read(false)
            }}
          >
            <RefreshCw />
          </button>
        )}
        <button data-id="bringSkills" onClick={() => bring({})}>
          <Download />
          {tr('skillBring')}
        </button>
        <button className="primary" data-id="makeItem" onClick={makeMenu}>
          <Plus />
          {tr('makeItem')}
        </button>
      </PageHead>
      {data.damaged > 0 && (
        <p className="notice" data-kind="error" role="alert">
          {tr('damaged')} · {data.damaged}
        </p>
      )}
      {all.length > 0 && (
        <div className="filterBar">
          <label className="sideSearch grow">
            <Search />
            <input
              type="search"
              data-autosave
              value={query}
              placeholder={tr('findItem')}
              aria-label={tr('findItem')}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="segments" role="group" aria-label={tr('unitKind')}>
            {(['all', ...kindList, ...(waiting ? (['review'] as const) : [])] as Filter[])
              .filter((x) => x === 'all' || x === 'review' || all.some((y) => y.kind === x))
              .map((x) => (
                <button key={x} aria-pressed={filter === x} onClick={() => setFilter(x)}>
                  {tr(x === 'review' ? 'waitsApproval' : x)}
                  {x === 'review' && <b className="countBadge">{waiting}</b>}
                </button>
              ))}
          </div>
          <button
            className="iconButton"
            data-id="shelfOrder"
            title={tr('shelfOrder') + ' · ' + tr(orders[order])}
            aria-haspopup="menu"
            onClick={(e) =>
              openMenu(
                e,
                (Object.keys(orders) as Order[]).map((x) => ({
                  id: 'order-' + x,
                  label: tr(orders[x]),
                  checked: order === x,
                  run: () => {
                    setOrder(x)
                    preferencesStore.setItem('shelf', x)
                  }
                }))
              )
            }
          >
            <ArrowDownWideNarrow />
          </button>
          {tags.length > 0 && (filter === 'all' || filter === 'skill') && (
            <div className="chips shelfTags" role="group" aria-label={tr('skillTags')}>
              {tags.map((x) => (
                <button key={x} aria-pressed={tag === x} onClick={() => pickTag(tag === x ? '' : x)}>
                  {x}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <ul className="shelf" ref={grid}>
        {list.map((card) => {
          if ('skill' in card) {
            const review = filter === 'review' ? card.review : undefined
            return (
              <SkillTile
                key={card.skill.ref}
                {...card}
                open={() => open(review?.digest ?? card.skill.ref)}
                use={() => use(card.skill)}
              />
            )
          }
          const { key, item, active, newer, versions } = card.stack
          const Icon = kinds[item.kind]
          const badge = stateOf(item, active)
          const words = item.kind === 'playbook'
          const pending = versions.find((x) => x.state === 'review')
          return (
            <li key={key} className="shelfCard" data-kind={item.kind} data-active={active}>
              <button
                className="shelfOpen"
                onClick={() => show((filter === 'review' && pending ? pending : item).digest)}
              >
                <span className="settingIcon">
                  <Icon />
                </span>
                <b className="clip">{item.name}</b>
                <p>{item.description || tr('noDescription')}</p>
              </button>
              <footer>
                <small className="clip">
                  {[item.author === 'local' ? tr('you') : item.author, 'v' + item.version].join(' · ')}
                </small>
                {newer ? (
                  <span className="stateTag" data-state="open">
                    {tr('newerThere')}
                  </span>
                ) : (
                  badge && (
                    <span className="stateTag" data-state={badge.state}>
                      {tr(badge.text)}
                    </span>
                  )
                )}
                {active && words && (
                  <button
                    className="iconButton"
                    title={tr('putInPrompt')}
                    onClick={async () => {
                      if (await send({ action: 'use', hash: item.digest, input: '' }))
                        put(asPrompt(item), item)
                    }}
                  >
                    <CornerDownLeft />
                  </button>
                )}
              </footer>
            </li>
          )
        })}
      </ul>
      {!all.length && (
        <div className="emptyCard">
          <Shelf />
          <h2>{tr('shelfEmpty')}</h2>
          <p>{tr('shelfEmptyHelp')}</p>
          <div className="row wrap">
            <button onClick={() => make({ kind: 'skill' })}>
              <Sparkles />
              {tr('makeSkill')}
            </button>
            <button onClick={() => make({ kind: 'playbook' })}>
              <ListChecks />
              {tr('makePlaybook')}
            </button>
            <button onClick={() => bring({})}>
              <Download />
              {tr('skillBring')}
            </button>
          </div>
        </div>
      )}
      {all.length > 0 && !list.length && (
        <div className="emptyCard">
          <Search />
          <p>{tr('empty')}</p>
        </div>
      )}
      {item && (
        <ItemView
          key={item.digest}
          {...{ item, run, send, snapshot, show }}
          state={data}
          versions={data.entries
            .filter((x) => x.kind === item.kind && x.name === item.name)
            .sort((a, b) => b.version - a.version)}
          insert={(text) => {
            show(undefined)
            put(text, item)
          }}
          revise={() => {
            show(undefined)
            make({ kind: item.kind, from: item })
          }}
          close={() => show(undefined)}
        />
      )}
      {making && (
        <ItemEditor
          {...{ sid, run, send, snapshot, managed, ...making }}
          state={data}
          close={(saved) => {
            make(undefined)
            if (saved) setFilter('all')
            if (saved && making.kind === 'skill') {
              void reread()
              open(saved)
            }
          }}
        />
      )}
      {bringing && (
        <BringSkills
          {...{ run, snapshot }}
          first={bringing.paths}
          close={() => bring(undefined)}
          done={(ids) => {
            bring(undefined)
            setFilter('all')
            void reread()
            if (ids.length === 1) open(ids[0])
          }}
        />
      )}
    </div>
  )
}
/** Skills come from their own list, everything else from the library, and both stand on one shelf. */
function cardsOf(state: LibraryState, skills: SkillCard[]): Card[] {
  const others = stacks(state).map((stack): Card => {
    const { item, active } = stack
    return {
      stack,
      kind: item.kind,
      name: item.name,
      description: item.description,
      author: item.author,
      active,
      updated: 0,
      used: 0,
      times: 0,
      words: []
    }
  })
  return [
    ...skills.map((skill): Card => {
      const mine = skill.group === 'mine'
      const same = state.entries.filter(
        (x) => x.kind === 'skill' && x.name === skill.name && state.local.includes(x.digest) === mine
      )
      return {
        skill,
        item: same.find((x) => x.digest === skill.ref),
        review: same.find((x) => x.state === 'review'),
        kind: 'skill',
        name: skill.name,
        description: skill.description,
        author: skill.author,
        active: skill.enabled,
        updated: skill.updated,
        used: skill.used,
        times: skill.times,
        words: skill.tags
      }
    }),
    ...others
  ]
}
function SkillTile({
  skill,
  item,
  review,
  open,
  use
}: {
  skill: SkillCard
  item?: Release
  review?: Release
  open: () => void
  use: () => void
}) {
  const badge = item && skill.group === 'shared' ? stateOf(item, skill.enabled) : undefined
  const state =
    skill.group === 'mine' ? (skill.enabled ? { state: 'done', text: 'inUseNow' } : undefined) : badge
  return (
    <li className="shelfCard" data-kind="skill" data-active={skill.enabled} data-ref={skill.ref}>
      <button className="shelfOpen" onClick={open}>
        <span className="settingIcon">
          <Sparkles />
        </span>
        <b className="clip">{skill.name}</b>
        <p>{skill.description || tr('noDescription')}</p>
      </button>
      <footer>
        <small className="clip">
          {[
            skill.author === 'local' ? tr('you') : skill.author,
            'v' + skill.version,
            skill.updated > 0 && ago(skill.updated, Date.now(), locale),
            skill.times > 0 && counted('skillTimes', skill.times)
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
        {skill.placed.length > 0 && (
          <span
            className="placedMark"
            title={tr('skillPlaced') + ': ' + skill.placed.map((x) => spotNames[x]).join(', ')}
          >
            <Monitor />
          </span>
        )}
        {review && review.digest !== skill.ref ? (
          <span className="stateTag" data-state="review">
            {tr('waitsApproval')}
          </span>
        ) : (
          state && (
            <span className="stateTag" data-state={state.state}>
              {tr(state.text)}
            </span>
          )
        )}
        {skill.usable && (
          <button className="iconButton" data-id="useSkillCard" title={tr('skillUse')} onClick={use}>
            <CornerDownLeft />
          </button>
        )}
      </footer>
    </li>
  )
}
