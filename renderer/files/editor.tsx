import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import CodeMirror, { EditorView, type ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { EditorState } from '@codemirror/state'
import { openSearchPanel } from '@codemirror/search'
import {
  Code,
  Ellipsis,
  ExternalLink,
  Eye,
  FileText,
  PenTool,
  Pencil,
  Save,
  Shapes,
  Table2
} from 'lucide-react'
import type { Run, Snapshot } from '../../shared/model'
import type { FileCommit } from '../../shared/review'
import { locale, tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { keyLabel } from '../shell/tooltip'
import { announce } from '../git/rewind'
import { ShareArtifact } from './artifactDialog'
import { PaperView } from '../looks/paper'
import { settlePaper } from '../looks/papers'
import { CanvasPane } from '../canvas/pane'
import { isCanvas, keep, settle, useSheet } from '../canvas/store'
import { canvasRequest } from '../../core/canvas/request'
import { ArtifactView } from './artifacts'
import { docPrefix } from '../workspace/model'
import { editorTheme, syntax } from './editorTheme'
import { lineStory } from './lineStory'
import { ChosenBar, choosing } from './chosen'
import { MarkBar, writing } from './marks'
import { FileStory } from './story'
import { OfficeView } from './office'
import { openOutside, outsideItems, saveCopy } from './outside'
import { PagesView } from './pages'
import { TableView } from './table'
import {
  changeDocument,
  type Document,
  forgetDocument,
  isTable,
  loadDocument,
  openDocument,
  overwriteDocument,
  readyToSave,
  reloadDocument,
  saveDocument,
  useDocument
} from './documents'

type Props = {
  sid: number
  file: string
  line?: { line?: number; at: number }
  org: Snapshot['org']
  run: Run
  annotate: (text: string) => void
  open: (file: string) => void
  browse: (url: string) => void
  closed: () => void
}
const phrases = () =>
  EditorState.phrases.of({
    Find: tr('search'),
    Replace: tr('replace'),
    next: tr('nextHit'),
    previous: tr('previous'),
    all: tr('all'),
    'match case': tr('caseSensitive'),
    regexp: tr('regex'),
    'by word': tr('whole'),
    replace: tr('replace'),
    'replace all': tr('replaceAll'),
    close: tr('close'),
    'Go to line': tr('goLine'),
    go: tr('go'),
    'current match': tr('search'),
    'on line': tr('line'),
    'replaced match on line $': tr('replace') + ' · $',
    'replaced $ matches': tr('replace') + ' · $'
  })
export function Editor({ sid, file, line, org, run, annotate, open, browse, closed }: Props) {
  const doc = useDocument(sid, file)
  const editor = useRef<ReactCodeMirrorRef>(null)
  const [failed, fail] = useState(false)
  const [wrap, setWrap] = useState(true)
  const [stale, setStale] = useState(false)
  const [checks, recheck] = useState(0)
  /** What was done to the file before, from its newest commit or from one that was asked for. */
  const [story, setStory] = useState<{ first?: FileCommit }>()
  const [who, setWho] = useState(false)
  const [view, setView] = useState<EditorView>()
  /** Counts what happened in the text, for what is shown beside it. */
  const [seen, see] = useState({ round: 0, held: false })
  const original = useRef('')
  original.current = doc?.original ?? ''
  const load = () => {
    fail(false)
    void loadDocument(run, sid, file).then((x) => fail(!x))
  }
  useEffect(load, [sid, file])
  // An artifact has no file name, so its format decides the colors.
  const isDoc = file.startsWith(docPrefix)
  const language = doc?.language
  const markdown = /^(?:md|markdown)$/i.test(isDoc ? (language ?? '') : (/\.(\w+)$/.exec(file)?.[1] ?? ''))
  const dark = document.documentElement.dataset.scheme === 'dark'
  const theme = useMemo(() => editorTheme(dark), [dark])
  const extensions = useMemo(
    () => [
      phrases(),
      ...(wrap ? [EditorView.lineWrapping] : []),
      ...syntax(isDoc ? 'x.' + language : file),
      ...choosing((held) => see((old) => ({ round: old.round + 1, held }))),
      ...(markdown ? writing(sid, isDoc ? undefined : file) : []),
      ...(who
        ? lineStory(
            (from, to, body) =>
              window.shikaki.call('lineStory', { sid, file, from, to, body }).catch(() => undefined),
            () => original.current,
            (origin) => 'hash' in origin && setStory({ first: origin })
          )
        : [])
    ],
    [sid, file, wrap, locale, language, who, markdown]
  )
  // A new function would set the editor up again and close its search panel at every change.
  const write = useCallback((body: string) => changeDocument(sid, file, { body }), [sid, file])
  function reveal(view?: EditorView) {
    const at = line?.line
    if (!view || !at || at > view.state.doc.lines) return
    const { from } = view.state.doc.line(at)
    view.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: 'center' }) })
  }
  useEffect(() => {
    if (line?.line && (doc?.render || doc?.looks)) changeDocument(sid, file, { render: false, looks: false })
    reveal(editor.current?.view)
  }, [line?.at, !!doc])
  useEffect(() => {
    setStale(false)
    if (!doc || doc.kind !== 'text' || doc.version) return
    const { original } = doc
    let live = true,
      stamp = '',
      busy = false
    const check = async () => {
      if (busy || document.hidden) return
      busy = true
      try {
        const next = await window.shikaki.call('fileStamp', { sid, file })
        if (next !== stamp) {
          const fresh = await window.shikaki.call('read', { sid, file })
          if (live && fresh !== original) {
            const now = openDocument(sid, file)
            // Follow an agent's edits until the person starts typing in this file.
            if (now?.body === original && now.original === original)
              changeDocument(sid, file, { body: fresh, original: fresh })
            // Two sides of a canvas fit together. Of a text only the person can tell.
            else if (!isCanvas(file) || !doc.looks || !settle(sid, file, fresh)) setStale(true)
          } else if (live) setStale(false)
          stamp = next
        }
      } catch {
        if (live) setStale(true)
        stamp = ''
      } finally {
        busy = false
      }
    }
    void check()
    const timer = setInterval(check, 2500)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [sid, file, doc?.original, doc?.kind, doc?.looks, doc && doc.body !== doc.original, checks])
  // What is only looked at is simply shown anew when it has changed.
  const looked = doc && doc.kind !== 'text' ? doc.kind : undefined
  useEffect(() => {
    if (!looked) return
    let live = true
    let busy = false
    const check = async () => {
      if (busy || document.hidden) return
      busy = true
      try {
        const stamp = await window.shikaki.call('fileStamp', { sid, file })
        const known = openDocument(sid, file)?.stamp
        if (!live || known === stamp) return
        if (known) await reloadDocument(run, sid, file)
        changeDocument(sid, file, { stamp })
      } catch {
        // It may be written anew at this very moment. The next look tells.
        return
      } finally {
        busy = false
      }
    }
    void check()
    const timer = setInterval(check, 2500)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [sid, file, looked])
  if (!doc)
    return (
      <section className="blankPane" role="status">
        <p>{tr(failed ? 'failed' : 'loading')}</p>
        {failed && (
          <div className="paneChoices">
            <button onClick={load}>{tr('refresh')}</button>
            {!isDoc && (
              <button data-id="failedOutside" onClick={() => void openOutside(run, sid, file)}>
                <ExternalLink />
                {tr('openUsual')}
              </button>
            )}
          </div>
        )}
      </section>
    )
  const changed = doc.body !== doc.original
  const isArtifact = !!doc.version
  const save = async () => {
    if (canvas && doc.looks) return void keep(sid, file)
    if (doc.looks) await settlePaper(sid, file)
    // A cell that was still being written has just become part of the text.
    const now = openDocument(sid, file)
    if (now?.kind !== 'text' || now.body === now.original || stale) return
    // Somebody else may have written it. What there is to choose between is shown at once.
    if (!(await saveDocument(run, now))) recheck((n) => n + 1)
  }
  const saveAs = async () => {
    const now = await readyToSave(openDocument(sid, file) ?? doc)
    if (!now) return
    void saveCopy(
      run,
      {
        sid,
        file: isArtifact ? undefined : file,
        name: isArtifact ? fileName(doc.title!, doc.language!) : undefined,
        body: text ? now.body : undefined
      },
      { open, same: save }
    )
  }
  async function reload() {
    if (changed && !(await verify(tr('discard'), true, tr('discardEdits'), tr('cancelChoice'), true))) return
    await reloadDocument(run, sid, file)
    setStale(false)
  }
  /** Both sides wrote something. Only the person can say which of it stays. */
  const choose = (e: React.MouseEvent) =>
    openMenu(e, [
      { label: tr('takeTheirs'), id: 'takeTheirs', detail: tr('takeTheirsNote'), run: () => void reload() },
      {
        label: tr('takeMine'),
        id: 'takeMine',
        detail: tr('takeMineNote'),
        caution: true,
        run: async () => {
          if (await overwriteDocument(run, sid, file)) setStale(false)
        }
      }
    ])
  const text = doc.kind === 'text'
  const canvas = text && !isArtifact && isCanvas(file)
  /** The text itself is on screen, and not something made of it. */
  const writes = text && !doc.looks && !doc.render && view?.dom.isConnected
  const table = text && (isArtifact ? isTable('.' + doc.language) : isTable(file))
  const html = text && (isArtifact ? /^html?$/i.test(doc.language ?? '') : /\.html?$/i.test(file))
  return (
    <section
      className="editorPane"
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
          e.preventDefault()
          e.stopPropagation()
          if (e.shiftKey) saveAs()
          else save()
        }
      }}
    >
      <div className="paneBar">
        <small className="clip grow" title={isArtifact ? doc.title : file}>
          {isArtifact ? doc.title : file}
        </small>
        {stale && (
          <button className="warn" role="status" data-id="stale" onClick={changed ? choose : reload}>
            {tr(changed ? 'changedBoth' : 'changedOnDisk')}
          </button>
        )}
        {isArtifact && (
          <>
            <select
              data-id="version"
              aria-label={tr('history')}
              value={doc.viewedVersion ?? doc.version}
              onChange={async (e) => {
                const version = Number(e.target.value)
                if (
                  changed &&
                  !(await verify(tr('discard'), true, tr('discardEdits'), tr('cancelChoice'), true))
                )
                  return
                const next = (await run('artifacts', { sid, id: file.slice(docPrefix.length), version }))
                  ?.document
                if (next)
                  changeDocument(sid, file, {
                    body: next.body,
                    original: next.body,
                    viewedVersion: version,
                    render: true
                  })
              }}
            >
              {Array.from({ length: doc.version! }, (_, i) => doc.version! - i).map((v) => (
                <option key={v} value={v}>
                  {'v' + v}
                </option>
              ))}
            </select>
            {!changed && (
              <ShareArtifact
                key={file + (doc.viewedVersion ?? doc.version)}
                {...{ run, org }}
                document={{
                  title: doc.title!,
                  language: doc.language!,
                  version: doc.viewedVersion ?? doc.version!,
                  body: doc.body
                }}
              />
            )}
          </>
        )}
        {(html || canvas) && (
          <button
            data-id="looks"
            title={tr(doc.looks ? 'editSource' : canvas ? 'canvasShow' : 'editLooks')}
            aria-pressed={!!doc.looks}
            onClick={() => changeDocument(sid, file, { looks: !doc.looks, render: false })}
          >
            {doc.looks ? <Code /> : canvas ? <Shapes /> : <PenTool />}
          </button>
        )}
        {doc.kind === 'pages' && (
          <button
            data-id="render"
            title={tr(doc.render ? 'onlyWords' : 'showPages')}
            onClick={() => changeDocument(sid, file, { render: !doc.render })}
          >
            {doc.render ? <FileText /> : <Eye />}
          </button>
        )}
        {text && !doc.looks && (isArtifact || /\.(md|markdown|html?|csv|tsv)$/i.test(file)) && (
          <button
            data-id="render"
            title={tr(table ? (doc.render ? 'editSource' : 'showTable') : doc.render ? 'edit' : 'preview')}
            onClick={() => changeDocument(sid, file, { render: !doc.render })}
          >
            {doc.render ? table ? <Code /> : <Pencil /> : table ? <Table2 /> : <Eye />}
          </button>
        )}
        {text && changed && !(canvas && doc.looks) && (
          <button className="primary" data-id="saveFile" disabled={stale} onClick={save}>
            <Save />
            {tr('save')}
          </button>
        )}
        <button
          title={tr('actions')}
          data-id="editorMenu"
          onClick={(e) =>
            openMenu(e, [
              text &&
                !doc.looks &&
                !doc.render && {
                  label: tr('replace'),
                  run: () => editor.current?.view && openSearchPanel(editor.current.view)
                },
              text &&
                !doc.looks &&
                !doc.render && { label: tr('wrap'), checked: wrap, run: () => setWrap(!wrap) },
              doc.kind !== 'image' && {
                label: tr('note'),
                run: () =>
                  annotate(
                    canvas
                      ? canvasRequest(file, undefined, {
                          lead: tr('canvasLead'),
                          chosen: '',
                          format: tr('canvasFormat')
                        })
                      : (doc.title || file) + '\n' + doc.body.slice(0, 20000)
                  )
              },
              '-',
              !isArtifact && {
                label: tr('fileStory'),
                id: 'fileStory',
                checked: !!story,
                run: () => setStory(story ? undefined : {})
              },
              !isArtifact &&
                text &&
                !doc.looks &&
                !doc.render && {
                  label: tr('whoChanged'),
                  id: 'whoChanged',
                  checked: who,
                  run: () => setWho(!who)
                },
              '-',
              ...(isArtifact ? [] : outsideItems(run, sid, file)),
              { label: tr('saveCopy'), id: 'saveCopy', hint: keyLabel('s', true), run: saveAs },
              '-',
              {
                label: tr('copy'),
                run: () => void run('copy', { code: isArtifact ? doc.body : file })
              },
              !isArtifact && {
                label: tr('fullPath'),
                run: async () => {
                  const code = await run('fullPath', { sid, file })
                  if (code) void run('copy', { code })
                }
              },
              !isArtifact && { label: tr('refresh'), run: () => void reload() },
              '-',
              !isArtifact &&
                text && {
                  label: tr('trash'),
                  id: 'trash',
                  danger: true,
                  disabled: changed,
                  run: async () => {
                    if (
                      !(await verify(tr('trash') + '\n' + file, true, tr('trash'), tr('cancelChoice'), true))
                    )
                      return
                    if (await run('trash', { sid, file, original: doc.original })) {
                      forgetDocument(sid, file)
                      announce()
                      closed()
                    }
                  }
                }
            ])
          }
        >
          <Ellipsis />
        </button>
      </div>
      {story && !isArtifact && (
        <FileStory {...{ sid, file, run, annotate }} first={story.first} close={() => setStory(undefined)} />
      )}
      {writes && markdown && (
        <MarkBar {...{ view, sid }} round={seen.round} file={isArtifact ? undefined : file} />
      )}
      <div className="paneBody" data-written={!!writes}>
        {writes && !seen.held && (
          <ChosenBar
            key={file}
            {...{ view, sid, annotate }}
            round={seen.round}
            name={isArtifact ? doc.title! : file}
          />
        )}
        {doc.kind === 'image' ? (
          <img src={doc.body} alt={file} />
        ) : doc.kind === 'office' ? (
          <OfficeView {...{ doc, run, annotate }} />
        ) : doc.kind === 'pages' ? (
          doc.render ? (
            <PagesView
              {...{ sid, file, run, browse }}
              stamp={doc.stamp}
              read={() => changeDocument(sid, file, { render: false })}
            />
          ) : (
            <PageWords key={doc.stamp} {...{ doc, run }} />
          )
        ) : doc.looks && canvas ? (
          <CanvasFile
            {...{ sid, file, annotate, open, browse }}
            body={doc.body}
            leave={() => changeDocument(sid, file, { looks: false })}
          />
        ) : doc.looks && html ? (
          <PaperView
            {...{ sid, file, save }}
            name={isArtifact ? '' : file}
            body={doc.body}
            leave={() => changeDocument(sid, file, { looks: false })}
          />
        ) : doc.render && table ? (
          <TableView
            {...{ write, annotate }}
            file={isArtifact ? doc.title! + '.' + doc.language : file}
            body={doc.body}
            leave={() => changeDocument(sid, file, { render: false })}
          />
        ) : doc.render ? (
          <div className="rendered">
            <ArtifactView language={doc.language || file.split('.').pop()!.toLowerCase()} body={doc.body} />
          </div>
        ) : (
          <CodeMirror
            ref={editor}
            onCreateEditor={(x) => {
              setView(x)
              reveal(x)
            }}
            value={doc.body}
            theme={theme}
            height="100%"
            extensions={extensions}
            onChange={write}
          />
        )}
      </div>
    </section>
  )
}
/** A file that is not a canvas although it is called one is left alone, and shown as the text it is. */
function CanvasFile({
  sid,
  file,
  body,
  leave,
  ...more
}: Pick<Props, 'sid' | 'file' | 'annotate' | 'open' | 'browse'> & { body: string; leave: () => void }) {
  const sheet = useSheet(sid, file, body)
  if (sheet?.body === body) return <CanvasPane sheet={sheet} {...more} />
  return (
    <div className="paneEmpty" role="status">
      <Shapes />
      <p>{tr('canvasBroken')}</p>
      <button data-id="canvasSource" onClick={leave}>
        <Code />
        {tr('editSource')}
      </button>
    </div>
  )
}
const suffix: { [language: string]: string } = {
  markdown: 'md',
  typescript: 'ts',
  javascript: 'js',
  python: 'py',
  text: 'txt',
  shell: 'sh'
}
/** What something is called once it becomes a file. */
function fileName(title: string, language: string) {
  const kind = suffix[language.toLowerCase()] ?? language.toLowerCase().replace(/[^a-z0-9]/g, '')
  const name =
    title
      .replace(/[\x00-\x1f<>:"/\\|?*]+/g, ' ')
      .trim()
      .slice(0, 120) || 'document'
  return kind && !name.toLowerCase().endsWith('.' + kind) ? name + '.' + kind : name
}
/** The words of a document with pages. They are read when somebody wants them. */
function PageWords({ doc, run }: { doc: Document; run: Run }) {
  const { sid, file, body, state, trouble } = doc
  const [asked, ask] = useState(!!body)
  useEffect(() => {
    if (asked) return
    let live = true
    void run('reading', { sid, file }).then((x) => {
      if (!live) return
      ask(true)
      if (x) changeDocument(sid, file, { body: x.text, original: x.text, state: x.state, trouble: x.trouble })
    })
    return () => {
      live = false
    }
  }, [])
  if (body)
    return (
      <div className="rendered pageWords">
        {state === 'partial' && <small>{tr('sourceCut')}</small>}
        <pre>{body}</pre>
      </div>
    )
  return (
    <div className="paneEmpty" role="status">
      <p>
        {tr(
          !asked ? 'loading' : trouble === 'Locked' ? 'readLocked' : trouble ? 'readFailed' : 'sourceEmpty'
        )}
      </p>
    </div>
  )
}
