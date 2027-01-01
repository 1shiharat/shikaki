import { useMemo, useState } from 'react'
import {
  CornerDownLeft,
  FolderInput,
  Library as Shelf,
  Plus,
  RefreshCw,
  Search,
  Sparkles
} from 'lucide-react'
import type { Release } from '../../core/playbooks/library'
import type { LibraryState } from '../../shared/playbooks/actions'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { PageHead } from '../settings/parts'
import { useInitialLoad } from '../shell/initialLoad'
import { openMenu } from '../shell/menu'
import { asPrompt, kindList, kinds, type Kind } from './content'
import { ItemEditor, type Send } from './editor'
import { ItemView, stateOf } from './item'

type Filter = Kind | 'all' | 'review'
type Making = { kind: Kind; from?: Release }

/** One entry per name: the version in use, or the newest one that could be. */
function stacks(state: LibraryState) {
  const groups = new Map<string, Release[]>()
  for (const x of state.entries) {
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
  annotate
}: {
  sid: number
  run: Run
  snapshot: Snapshot
  annotate: (value: string) => void
}) {
  const { data, setData, placeholder } = useInitialLoad<LibraryState>(
    () => run('library', { sid, command: { action: 'list' } }),
    sid
  )
  const [query, search] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [shown, show] = useState<string>()
  const [making, make] = useState<Making>()
  const [reading, read] = useState(false)
  const managed = !!snapshot.org?.schema
  const all = useMemo(() => (data ? stacks(data) : []), [data])
  if (!data) return placeholder
  const send: Send = async (command) => {
    const next = await run('library', { sid, command })
    if (next) setData(next)
    return next
  }
  const waiting = data.entries.filter((x) => x.state === 'review').length
  const words = query.trim().toLocaleLowerCase()
  const list = all
    .filter(
      ({ item, versions }) =>
        (filter === 'all' ||
          (filter === 'review' ? versions.some((x) => x.state === 'review') : item.kind === filter)) &&
        [item.name, item.description, item.author, tr(item.kind)].some((x) =>
          x.toLocaleLowerCase().includes(words)
        )
    )
    .sort((a, b) => Number(b.active) - Number(a.active) || a.item.name.localeCompare(b.item.name))
  const item = data.entries.find((x) => x.digest === shown)
  const makeMenu = (e: React.MouseEvent) =>
    openMenu(
      e,
      kindList.map((kind) => {
        const Icon = kinds[kind]
        return { label: tr(kind), id: 'make-' + kind, icon: <Icon />, run: () => make({ kind }) }
      })
    )
  return (
    <div className="sheet libraryPage">
      <PageHead title={tr('library')} help={tr('libraryHelp')}>
        {managed && (
          <button
            className="iconButton"
            title={tr('refresh')}
            data-busy={reading}
            onClick={async () => {
              read(true)
              await send({ action: 'library' })
              read(false)
            }}
          >
            <RefreshCw />
          </button>
        )}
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
              .filter((x) => x === 'all' || x === 'review' || all.some((y) => y.item.kind === x))
              .map((x) => (
                <button key={x} aria-pressed={filter === x} onClick={() => setFilter(x)}>
                  {tr(x === 'review' ? 'waitsApproval' : x)}
                  {x === 'review' && <b className="countBadge">{waiting}</b>}
                </button>
              ))}
          </div>
        </div>
      )}
      <ul className="shelf">
        {list.map(({ key, item, active, newer, versions }) => {
          const Icon = kinds[item.kind]
          const badge = stateOf(item, active)
          const words = item.kind === 'skill' || item.kind === 'playbook'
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
                        annotate(asPrompt(item))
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
              <FolderInput />
              {tr('makePlaybook')}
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
            annotate(text)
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
          }}
        />
      )}
    </div>
  )
}
