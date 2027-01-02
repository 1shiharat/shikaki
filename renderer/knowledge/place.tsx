import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Bookmark,
  Ellipsis,
  FileText,
  FolderOpen,
  Globe,
  History,
  Link,
  MessageSquareText,
  NotebookPen,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  StickyNote,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { learning, limits, type Memory, type MemoryKind, type Source } from '../../core/knowledge/model'
import { plainLine } from '../../core/text/markdown'
import type { Run, Snapshot } from '../../shared/model'
import { fmt, locale, tr } from '../i18n'
import { Markdown } from '../sessions/markdown'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { preferencesStore as storage } from '../shell/preferences'
import { ProviderMark } from '../shell/providerMark'
import { toast } from '../shell/toast'
import { keyLabel } from '../shell/tooltip'
import { folderName, threadState } from '../sidebar/rows'
import { StateMark, ago } from '../sidebar/state'
import { Changes } from './changes'
import { PlaceCode, treeName, type Code } from './placeCode'
import { AddMemory, MemoryRow, OfferRow } from './memories'
import { Switch } from './switch'
import { useBegun } from './kept'
import { forget, usePlace, type Place } from './usePlace'

const few = 8
/** A folder as a place to work in: its conversations and worktrees, and what each of them starts with. */
export function PlacePage({
  snapshot,
  run,
  project,
  collapsed,
  sidebarKey,
  showSidebar,
  close,
  select,
  begin,
  code
}: {
  snapshot: Snapshot
  run: Run
  project: number
  collapsed: boolean
  sidebarKey: string
  showSidebar: () => void
  close: () => void
  select: (sid: number) => void
  /** Starts a conversation in this folder with its first request. */
  begin: (body: string) => Promise<boolean>
  /** What belongs to the work on code. */
  code?: Code
}) {
  const place = usePlace(run, project, snapshot.kept)
  const { view } = place
  const [draft = '', setDraft] = useBegun('start:' + project)
  const [starting, setStarting] = useState(false)
  const [all, showAll] = useState(false)
  const page = useRef<HTMLDivElement>(null)
  const root = snapshot.projects.find((x) => x.id === project)?.root ?? ''
  const name = storage.getItem(`alias:${project}`) || folderName(view?.root ?? root)
  const threads = snapshot.threads.filter(
    (t) => !t.archived && (view?.projects ?? [project]).includes(t.project)
  )
  /** Only named where there is more than one. */
  const branch = (at: number) => {
    const tree = code && code.trees.length > 1 && code.trees.find((x) => x.project === at)
    return tree ? treeName(tree) : ''
  }
  const now = Date.now()
  useEffect(() => page.current?.focus(), [project])
  async function start() {
    if (!draft.trim() || starting) return
    setStarting(true)
    if (await begin(draft)) setDraft(undefined)
    else setStarting(false)
  }
  return (
    <>
      <header className="chatHeader">
        {collapsed && (
          <button
            className="iconButton"
            data-id="sidebar"
            data-keys={keyLabel(sidebarKey)}
            title={tr('showSidebar')}
            onClick={showSidebar}
          >
            <PanelLeftOpen />
          </button>
        )}
        <button className="iconButton" data-id="closePlace" title={tr('back')} onClick={close}>
          <ArrowLeft />
        </button>
        <div className="chatTitle">
          <strong className="clip">{name}</strong>
          <small className="clip" title={view?.root ?? root}>
            {view?.root ?? root}
          </small>
        </div>
      </header>
      <div className="place" ref={page} tabIndex={-1} role="region" aria-label={name} data-id="place">
        <div className="placeGrid">
          <section className="placeWork">
            <form
              className="placeStart"
              onSubmit={(e) => {
                e.preventDefault()
                void start()
              }}
            >
              <textarea
                rows={3}
                data-id="placeStart"
                value={draft}
                placeholder={tr('placeStart')}
                aria-label={tr('placeStart')}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
                  e.preventDefault()
                  void start()
                }}
              />
              <div className="row">
                <small className="grow">{tr(knows(place) ? 'placeKnows' : 'placeKnowsNot')}</small>
                <button
                  className="sendButton primary"
                  type="submit"
                  data-id="placeSend"
                  title={tr('send')}
                  disabled={!draft.trim() || starting}
                >
                  {starting ? <i className="spinner" /> : <ArrowUp />}
                </button>
              </div>
            </form>
            {code && <PlaceCode {...{ code, project, threads, snapshot, select }} />}
            <h2 className="sideLabel">{tr('conversation')}</h2>
            {threads.length ? (
              <ul className="placeTalks">
                {(all ? threads : threads.slice(0, few)).map((t) => (
                  <li key={t.id}>
                    <button onClick={() => select(t.id)}>
                      <ProviderMark name={t.provider} />
                      <span className="grow">
                        <b className="clip">{t.title || tr('new')}</b>
                        {(branch(t.project) || t.line) && (
                          <small className="clip">
                            {[branch(t.project), plainLine(t.line || '')].filter(Boolean).join(' · ')}
                          </small>
                        )}
                      </span>
                      <StateMark state={threadState(t, snapshot)} />
                      <time className="tabular" title={fmt(t.updated)}>
                        {ago(t.updated, now, locale)}
                      </time>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="placeEmpty">{tr('placeNoTalks')}</p>
            )}
            {threads.length > few && !all && (
              <button className="quietButton" onClick={() => showAll(true)}>
                {tr('placeMore').replace('{n}', String(threads.length - few))}
              </button>
            )}
          </section>
          <aside className="placeKept">
            <Instructions place={place} owner={String(project)} />
            <Sources place={place} project={project} />
            <Memories place={place} show={select} />
          </aside>
        </div>
      </div>
    </>
  )
}
const knows = ({ view }: Place) =>
  !!view &&
  (!!view.instructions || view.memories.length > 0 || view.sources.some((x) => x.enabled && x.size > 0))

/** A titled part of what is kept. */
export function Card({
  id,
  title,
  help,
  icon,
  count,
  action,
  children,
  ...drop
}: {
  id: string
  title: string
  help: string
  icon: ReactNode
  count?: number
  action?: ReactNode
  children: ReactNode
} & Pick<React.HTMLAttributes<HTMLElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'>) {
  return (
    <section className="keptCard" data-id={id} aria-label={title} {...drop}>
      <header>
        {icon}
        <h2>{title}</h2>
        {!!count && (
          <small className="tabular" key={count}>
            {count}
          </small>
        )}
        <span className="grow" />
        {action}
      </header>
      <p className="keptHelp">{help}</p>
      {children}
    </section>
  )
}
export const Waiting = () => <div className="keptWait" role="status" aria-label={tr('loading')} />

type Wording = { title: string; help: string; example: string; add: string }
const folderWords: Wording = {
  title: 'placeInstructions',
  help: 'placeInstructionsHelp',
  example: 'placeInstructionsExample',
  add: 'placeInstructionsAdd'
}
/** What the person wrote for every conversation of a folder, or for a bot. */
export function Instructions({
  place: { view, act },
  owner,
  words = folderWords,
  max = limits.instructions
}: {
  place: Place
  owner: string
  words?: Wording
  max?: number
}) {
  const [text, setText] = useBegun('instructions:' + owner)
  const [saving, setSaving] = useState(false)
  const editing = text !== undefined
  async function save() {
    if (!editing || saving) return
    setSaving(true)
    if (await act({ do: 'instruct', text })) setText(undefined)
    setSaving(false)
  }
  return (
    <Card
      id="instructions"
      title={tr(words.title)}
      help={tr(words.help)}
      icon={<NotebookPen />}
      action={
        view &&
        !editing && (
          <>
            {view.versions.length > 0 && (
              <button
                className="iconButton"
                title={tr('versions')}
                onClick={(e) =>
                  openMenu(
                    e,
                    view.versions.map((x) => ({
                      label: x.body.replace(/\s+/g, ' ').slice(0, 60),
                      detail: fmt(x.created),
                      icon: <RotateCcw />,
                      run: () => setText(x.body)
                    }))
                  )
                }
              >
                <History />
              </button>
            )}
            {view.instructions && (
              <button
                className="iconButton"
                data-id="editInstructions"
                title={tr('edit')}
                onClick={() => setText(view.instructions)}
              >
                <Pencil />
              </button>
            )}
          </>
        )
      }
    >
      {!view ? (
        <Waiting />
      ) : editing ? (
        <form
          className="keptForm"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <textarea
            autoFocus
            rows={9}
            data-id="instructionsText"
            maxLength={max}
            value={text}
            placeholder={tr(words.example)}
            aria-label={tr(words.title)}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                e.stopPropagation()
                void save()
              }
              if (e.key === 'Escape' && text === view.instructions) {
                e.preventDefault()
                e.stopPropagation()
                setText(undefined)
              }
            }}
          />
          <div className="row">
            <small className="grow tabular">
              {text.length.toLocaleString(locale)} / {max.toLocaleString(locale)}
            </small>
            <button type="button" className="quietButton" onClick={() => setText(undefined)}>
              {tr('cancelChoice')}
            </button>
            <button
              className="primary"
              type="submit"
              data-id="saveInstructions"
              data-busy={saving}
              disabled={saving || text.trim() === view.instructions}
            >
              {tr('save')}
            </button>
          </div>
        </form>
      ) : view.instructions ? (
        <Long>
          <Markdown text={view.instructions} />
        </Long>
      ) : (
        <button className="addRow" data-id="editInstructions" onClick={() => setText('')}>
          <Plus />
          {tr(words.add)}
        </button>
      )}
    </Card>
  )
}
/** Shows the beginning, and the rest when asked. */
function Long({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  useEffect(() => {
    const el = box.current
    if (el) setLong(el.scrollHeight > el.clientHeight + 4 || open)
  }, [children])
  return (
    <>
      <div className="keptText" ref={box} data-open={open} data-long={long}>
        {children}
      </div>
      {long && (
        <button className="quietButton" aria-expanded={open} onClick={() => setOpen(!open)}>
          {tr(open ? 'showLess' : 'expand')}
        </button>
      )}
    </>
  )
}

const kindIcons = { file: FileText, url: Globe, note: StickyNote, answer: MessageSquareText }
const unread: Record<string, string> = {
  Locked: 'readLocked',
  Unsupported: 'readUnsupported',
  'Too large': 'readLarge',
  'Sources full': 'sourcesFull'
}
function Sources({ place: { view, act }, project }: { place: Place; project: number }) {
  const [adding, add] = useState<'url' | 'note'>()
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [reading, read] = useState<Source>()
  async function work(command: Parameters<Place['act']>[0]) {
    setBusy(true)
    const next = await act(command)
    setBusy(false)
    for (const x of next?.unread ?? [])
      toast(x.name + ' · ' + tr(unread[x.reason] ?? 'readFailed'), { kind: 'error' })
    if (next?.added) toast(tr('sourceAdded').replace('{n}', String(next.added)), { kind: 'done' })
    return next
  }
  async function drop(files: File[]) {
    setOver(false)
    for (const file of files) {
      if (file.size > limits.file) {
        toast(file.name + ' · ' + tr('readLarge'), { kind: 'error' })
        continue
      }
      const data = new Uint8Array(await file.arrayBuffer())
      await work({ do: 'upload', name: file.name.slice(0, limits.title), data })
    }
  }
  const menu = (e: React.MouseEvent, x: Source) =>
    openMenu(e, [
      { label: tr('sourceRead'), icon: <BookOpen />, run: () => read(x) },
      !!x.origin &&
        x.kind !== 'answer' && {
          label: tr('sourceAgain'),
          detail: fmt(x.checked),
          icon: <RefreshCw />,
          run: () => void work({ do: 'reread', id: x.id })
        },
      '-',
      {
        label: tr('sourceDrop'),
        id: 'dropSource',
        icon: <Trash2 />,
        danger: true,
        run: () =>
          void act({ do: 'drop', id: x.id }).then((next) => {
            if (next)
              toast(x.title + ' · ' + tr('removed'), {
                action: { label: tr('takeBack'), run: () => void act({ do: 'bringBack', id: x.id }) }
              })
          })
      }
    ])
  return (
    <Card
      id="sources"
      title={tr('sources')}
      help={tr(view && view.sources.length > 0 && !view.whole ? 'sourcesPart' : 'sourcesHelp')}
      icon={<BookOpen />}
      count={view?.sources.length}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        void drop([...e.dataTransfer.files])
      }}
      action={busy && <i className="spinner" role="status" aria-label={tr('sourceReading')} />}
    >
      {!view ? (
        <Waiting />
      ) : (
        <>
          {view.sources.length > 0 && (
            <ul className="sourceList">
              {view.sources.map((x) => {
                const Icon = kindIcons[x.kind]
                return (
                  <li key={x.id} data-off={!x.enabled} data-source={x.id} onContextMenu={(e) => menu(e, x)}>
                    <button className="sourceName" title={x.origin || x.title} onClick={() => read(x)}>
                      <Icon />
                      <span className="grow">
                        <span className="clip">{x.title}</span>
                        <small className={x.state === 'ready' ? undefined : 'warnText'}>
                          {x.state === 'ready'
                            ? tr('letters').replace('{n}', x.size.toLocaleString(locale))
                            : tr(x.state === 'partial' ? 'sourceCut' : 'sourceEmpty')}
                        </small>
                      </span>
                    </button>
                    <button className="iconButton onHover" title={tr('actions')} onClick={(e) => menu(e, x)}>
                      <Ellipsis />
                    </button>
                    <Switch
                      label={tr('sourceUse') + ' · ' + x.title}
                      title={tr('sourceUse')}
                      on={x.enabled}
                      change={(enabled) => act({ do: 'source', id: x.id, enabled })}
                    />
                  </li>
                )
              })}
            </ul>
          )}
          {adding ? (
            <AddSource kind={adding} busy={busy} work={work} close={() => add(undefined)} />
          ) : (
            <div className="keptAdd">
              <button data-id="addFiles" disabled={busy} onClick={() => work({ do: 'files' })}>
                <FolderOpen />
                {tr('files')}
              </button>
              <button data-id="addUrl" disabled={busy} onClick={() => add('url')}>
                <Link />
                URL
              </button>
              <button data-id="addNote" disabled={busy} onClick={() => add('note')}>
                <StickyNote />
                {tr('sourceNote')}
              </button>
            </div>
          )}
        </>
      )}
      {over && (
        <div className="keptDrop" aria-hidden="true">
          <Upload />
          {tr('sourceHere')}
        </div>
      )}
      {reading && (
        <SourceText
          project={project}
          source={reading}
          rename={(title) => act({ do: 'source', id: reading.id, title })}
          close={() => read(undefined)}
        />
      )}
    </Card>
  )
}
function AddSource({
  kind,
  busy,
  work,
  close
}: {
  kind: 'url' | 'note'
  busy: boolean
  work: (command: Parameters<Place['act']>[0]) => Promise<unknown>
  close: () => void
}) {
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const url = text.trim()
  const ready = kind === 'url' ? /^https:\/\/\S+\.\S+/.test(url) : !!title.trim() && !!text.trim()
  return (
    <form
      className="keptForm"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready || busy) return
        void work(kind === 'url' ? { do: 'url', url } : { do: 'note', title, text }).then(
          (next) => next && close()
        )
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing || text) return
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
    >
      {kind === 'url' ? (
        <input
          autoFocus
          type="url"
          data-id="sourceUrl"
          value={text}
          maxLength={2000}
          placeholder="https://"
          aria-label="URL"
          onChange={(e) => setText(e.target.value)}
        />
      ) : (
        <>
          <input
            autoFocus
            data-id="noteTitle"
            value={title}
            maxLength={limits.title}
            placeholder={tr('title')}
            aria-label={tr('title')}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            rows={6}
            data-id="noteText"
            value={text}
            maxLength={limits.sourceText}
            placeholder={tr('sourceNoteText')}
            aria-label={tr('sourceNoteText')}
            onChange={(e) => setText(e.target.value)}
          />
        </>
      )}
      <div className="row">
        <small className="grow">{kind === 'url' && tr('sourceUrlHelp')}</small>
        <button type="button" className="quietButton" onClick={close}>
          {tr('cancelChoice')}
        </button>
        <button
          className="primary"
          type="submit"
          data-id="saveSource"
          disabled={!ready || busy}
          data-busy={busy}
        >
          {tr('add')}
        </button>
      </div>
    </form>
  )
}
/** What was understood of a document, which is all that an AI gets of it. */
function SourceText({
  project,
  source,
  rename,
  close
}: {
  project: number
  source: Source
  rename: (title: string) => Promise<unknown>
  close: () => void
}) {
  const [body, setBody] = useState<string>()
  const [title, setTitle] = useState(source.title)
  useEffect(() => {
    let live = true
    window.shikaki.call('placeText', { project, id: source.id }).then(
      (x) => live && setBody(x.body),
      () => live && setBody('')
    )
    return () => {
      live = false
    }
  }, [])
  return (
    <Modal title={tr('sourceRead')} close={close} wide id="sourceText">
      <div className="sourceText">
        <input
          aria-label={tr('title')}
          value={title}
          maxLength={limits.title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => {
            const next = title.trim()
            if (next && next !== source.title) void rename(next)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
          }}
        />
        <small className="clip">
          {[!/^\d+:\d+$/.test(source.origin) && source.origin, fmt(source.checked)]
            .filter(Boolean)
            .join(' · ')}
        </small>
        {body === undefined ? <Waiting /> : <pre>{body.slice(0, 200000) || tr('sourceEmpty')}</pre>}
      </div>
    </Modal>
  )
}

export function Memories({
  place: { view, act },
  bot,
  show,
  children
}: {
  place: Place
  /** The name of the bot that remembers it. */
  bot?: string
  show?: (sid: number) => void
  children?: ReactNode
}) {
  const [looking, look] = useState(false)
  const keep = (id: number) => (value?: { kind: Memory['kind']; body: string }) =>
    act({ do: 'keep', id, ...(value && { kind: value.kind as MemoryKind, body: value.body }) })
  return (
    <Card
      id="memories"
      title={tr('memory')}
      help={tr(bot ? 'botMemoryHelp' : 'placeMemoryHelp')}
      icon={<Bookmark />}
      count={view?.memories.length}
      action={
        !!view?.changes.length && (
          <button
            className="iconButton"
            data-id="showChanges"
            title={tr('memoryChanges')}
            onClick={() => look(true)}
          >
            <History />
          </button>
        )
      }
    >
      {!view ? (
        <Waiting />
      ) : (
        <>
          {view.proposed.length > 0 && (
            <div className="offers">
              <h3>{tr('offers')}</h3>
              <ul>
                {view.proposed.map((x) => (
                  <OfferRow
                    key={x.id}
                    item={x}
                    keep={keep(x.id)}
                    dismiss={() => act({ do: 'dismiss', id: x.id })}
                  />
                ))}
              </ul>
            </div>
          )}
          {view.memories.length > 0 && (
            <ul className="memoryList">
              {view.memories.map((x) => (
                <MemoryRow key={x.id} item={x} change={keep(x.id)}>
                  <button
                    className="iconButton"
                    data-id="forgetMemory"
                    title={tr('forget')}
                    onClick={() => void forget(act, x.id)}
                  >
                    <X />
                  </button>
                </MemoryRow>
              ))}
            </ul>
          )}
          <AddMemory
            own={false}
            add={({ kind, body }) => act({ do: 'add', kind: kind as MemoryKind, body })}
          />
          {!bot && (
            <label className="keptChoice">
              <span className="grow">
                {tr('learnFrom')}
                <small>{tr(learnHelp[view.learning])}</small>
              </span>
              <select
                data-id="placeLearning"
                value={view.learning}
                onChange={(e) =>
                  void act({ do: 'learn', mode: learning.find((x) => x === e.target.value) ?? 'suggest' })
                }
              >
                {learning.map((x) => (
                  <option key={x} value={x}>
                    {tr(learnLabels[x])}
                  </option>
                ))}
              </select>
            </label>
          )}
          {children}
          {looking && (
            <Changes changes={view.changes} name={bot} act={act} show={show} close={() => look(false)} />
          )}
        </>
      )}
    </Card>
  )
}
export const learnLabels = { suggest: 'learnSuggest', auto: 'learnAuto', off: 'learnOff' } as const
const learnHelp = { suggest: 'learnSuggestHelp', auto: 'learnAutoHelp', off: 'learnOffHelp' } as const
