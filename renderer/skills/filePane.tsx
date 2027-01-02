import { useEffect, useMemo, useRef, useState } from 'react'
import CodeMirror, { EditorView, type ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { EditorState } from '@codemirror/state'
import { Ellipsis, FileQuestion, SquareTerminal } from 'lucide-react'
import { readFront, setFront } from '../../core/skills/front'
import { keepEnds, patchOf, plainEnds } from '../../core/skills/lines'
import { skillFile } from '../../core/skills/paths'
import { isProgram } from '../../core/skills/runs'
import type { Draft } from '../../core/skills/tree'
import type { SkillFile } from '../../shared/skills'
import { bytes, tr } from '../i18n'
import { editorTheme, syntax } from '../files/editorTheme'
import { Patch } from '../git/patch'
import { Markdown } from '../sessions/markdown'
import { LoadFailed } from '../shell/initialLoad'
import { openMenu, type MenuItem } from '../shell/menu'
import { readFile, textOf } from './draft'

type View = 'edit' | 'read' | 'diff'
const isMarkdown = (path: string) => /\.(?:md|markdown)$/i.test(path)

/** One file of a skill: its words, its picture, or why neither can be shown. */
export function FilePane({
  file,
  was,
  locked,
  write,
  menu,
  line
}: {
  file: Draft
  /** The file as it was saved last, if it was there. */
  was?: Draft
  /** Nothing can be changed here. */
  locked: boolean
  write: (text: string, original?: string) => void
  menu: () => (MenuItem | false | undefined)[]
  /** Where the search found something. */
  line?: { n: number }
}) {
  const [read, setRead] = useState<{ hash: string; file: SkillFile }>()
  const [original, setOriginal] = useState<string>()
  const [failed, fail] = useState(false)
  const [attempt, again] = useState(0)
  const [view, setView] = useState<View>(locked && isMarkdown(file.path) ? 'read' : 'edit')
  const editor = useRef<ReactCodeMirrorRef>(null)
  const hash = 'hash' in file ? file.hash : ''
  const oldHash = was && 'hash' in was ? was.hash : ''
  useEffect(() => {
    let live = true
    fail(false)
    if (hash)
      void readFile({ hash, path: file.path }).then(
        (x) => live && setRead({ hash, file: x }),
        () => live && fail(true)
      )
    return () => {
      live = false
    }
  }, [hash, attempt])
  useEffect(() => {
    let live = true
    setOriginal(undefined)
    void textOf(was).then((x) => live && setOriginal(x))
    return () => {
      live = false
    }
  }, [oldHash])
  const loaded = read?.hash === hash ? read.file : undefined
  // Right after saving the words have a new name and are not read again yet. They go on standing here.
  const last = useRef<string>(undefined)
  const text = 'text' in file ? file.text : loaded ? loaded.text : last.current
  last.current = text
  const picture =
    loaded?.image ??
    (text !== undefined && /\.svg$/i.test(file.path)
      ? 'data:image/svg+xml,' + encodeURIComponent(text)
      : undefined)
  const reveal = (at?: EditorView) => {
    if (!line || !at || at.state.doc.lines < line.n) return
    const { from, to } = at.state.doc.line(line.n)
    at.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: 'center' })
    })
  }
  useEffect(() => {
    if (!line) return
    setView('edit')
    reveal(editor.current?.view)
  }, [line])
  const dark = document.documentElement.dataset.scheme === 'dark'
  const theme = useMemo(() => editorTheme(dark), [dark])
  const extensions = useMemo(
    () => [
      ...syntax(file.path),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': file.path }),
      ...(locked ? [EditorState.readOnly.of(true)] : [])
    ],
    [file.path, locked]
  )
  const changed = text !== undefined && original !== undefined && text !== original
  const views: [View, string][] = [
    ['edit', locked ? 'skillSource' : 'edit'],
    ...(isMarkdown(file.path) || picture ? ([['read', 'preview']] as [View, string][]) : []),
    ...(changed ? ([['diff', 'diff']] as [View, string][]) : [])
  ]
  const shown = views.some(([x]) => x === view) ? view : 'edit'
  const front = file.path === skillFile && text !== undefined ? readFront(text, true) : undefined
  const size = 'size' in file ? file.size : new Blob([file.text]).size
  return (
    <section className="skillPane" aria-label={file.path} data-id="skillFile">
      <header className="paneBar">
        <b className="clip grow" title={file.path}>
          {file.path}
        </b>
        {isProgram(file) && (
          <span className="stateTag" data-state="pending" title={tr('skillProgramHelp')}>
            <SquareTerminal />
            {tr('skillProgram')}
          </span>
        )}
        <small className="tabular">{bytes(size)}</small>
        {text !== undefined && views.length > 1 && (
          <div className="segments" role="group" aria-label={tr('skillView')}>
            {views.map(([x, label]) => (
              <button key={x} data-view={x} aria-pressed={shown === x} onClick={() => setView(x)}>
                {tr(label)}
              </button>
            ))}
          </div>
        )}
        <button
          className="iconButton"
          title={tr('actions')}
          data-id="skillFileMenu"
          aria-haspopup="menu"
          onClick={(e) => openMenu(e, menu())}
        >
          <Ellipsis />
        </button>
      </header>
      {front?.broken && (
        <p className="notice" role="alert">
          {tr('skillHeadBroken')} {!locked && tr('skillHeadMend').replace('{name}', () => tr('edit'))}
        </p>
      )}
      <div className="skillBody" data-view={shown}>
        {failed && text === undefined ? (
          <div className="loadState">
            <LoadFailed retry={() => again((n) => n + 1)} />
          </div>
        ) : text === undefined && !loaded ? (
          <div className="skeletonLines" role="status" aria-label={tr('loading')}>
            <i />
            <i />
            <i />
          </div>
        ) : picture && (text === undefined || shown === 'read') ? (
          <figure className="skillPicture">
            <img src={picture} alt={file.path} />
          </figure>
        ) : text === undefined ? (
          <div className="emptyCard">
            <FileQuestion />
            <p>{tr('skillNoView')}</p>
          </div>
        ) : shown === 'read' ? (
          <div className="skillRead">
            {front && <FrontTable {...front} />}
            <Markdown text={front ? front.body : text} />
          </div>
        ) : shown === 'diff' ? (
          <Patch text={patchOf(file.path, original, text)} name={file.path} reverse={false} />
        ) : (
          <>
            {front && !front.broken && !locked && (
              <Facts front={front} change={(x) => write(setFront(text, x), original)} />
            )}
            <CodeMirror
              ref={editor}
              value={plainEnds(text)}
              theme={theme}
              height="100%"
              extensions={extensions}
              onCreateEditor={reveal}
              // The editor only knows one kind of line end. The file keeps the ones it has.
              onChange={(x) => write(keepEnds(text, x), original)}
            />
          </>
        )}
      </div>
    </section>
  )
}
type Front = ReturnType<typeof readFront>
/** The head of a SKILL.md as people read it, not as it is written. */
function FrontTable({ name, description, tags }: Front) {
  if (!name && !description) return null
  return (
    <dl className="skillHead">
      <dt>{tr('itemName')}</dt>
      <dd>{name || '—'}</dd>
      <dt>{tr('whenToUse')}</dt>
      <dd>{description || '—'}</dd>
      {tags.length > 0 && (
        <>
          <dt>{tr('skillTags')}</dt>
          <dd>{tags.join(', ')}</dd>
        </>
      )}
    </dl>
  )
}
/** What agents read first, as fields, so that nobody has to know how it is written in the file. */
function Facts({
  front,
  change
}: {
  front: Front
  change: (x: { name?: string; description?: string; tags?: string[] }) => void
}) {
  return (
    <div className="skillFacts">
      <Fact
        label={tr('itemName')}
        id="skillName"
        most={120}
        value={front.name}
        write={(name) => change({ name })}
      />
      <Fact
        label={tr('skillTags')}
        id="skillTags"
        most={300}
        hint={tr('skillTagsHint')}
        value={front.tags.join(', ')}
        write={(text) =>
          change({
            tags: [
              ...new Set(
                text
                  .split(/[,、，]/)
                  .map((x) => x.trim())
                  .filter(Boolean)
              )
            ]
          })
        }
      />
      <Fact
        label={tr('whenToUse')}
        id="skillPurpose"
        most={1200}
        hint={tr('skillPurposeHint')}
        value={front.description}
        write={(description) => change({ description })}
      />
    </div>
  )
}
function Fact({
  label,
  id,
  hint,
  most,
  value,
  write
}: {
  label: string
  id: string
  hint?: string
  most: number
  value: string
  write: (text: string) => void
}) {
  // While somebody types here the words stay as they were typed. The file gets them in its own form.
  const [typed, type] = useState<string>()
  return (
    <label className="field">
      {label}
      <input
        data-id={id}
        data-autosave
        maxLength={most}
        placeholder={hint}
        value={typed ?? value}
        onChange={(e) => {
          type(e.target.value)
          write(e.target.value)
        }}
        onBlur={() => type(undefined)}
      />
    </label>
  )
}
