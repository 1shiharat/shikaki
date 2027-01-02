import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  ChevronRight,
  Download,
  FilePlus,
  FolderPlus,
  Pencil,
  Plus,
  Replace,
  Save,
  SquareTerminal,
  Trash2,
  Undo2,
  X
} from 'lucide-react'
import { folderOf, type Draft, type Row } from '../../core/skills/tree'
import { skillFile, type SkillEntry } from '../../core/skills/paths'
import type { RunPart } from '../../core/skills/runs'
import type { Run } from '../../shared/model'
import type { LeftOut, SkillReply } from '../../shared/skills'
import { counted, tr } from '../i18n'
import { Counted } from '../git/counted'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { keyLabel } from '../shell/tooltip'
import type { DraftState } from './draft'
import { FilePane } from './filePane'
import { LeftOutList, RunList } from './parts'
import { markWords, signs, SkillTree, type Naming } from './tree'

/** The folder of a skill: its tree beside the chosen file, and one bar for saving all of it at once. */
export function SkillFiles({
  draft,
  selected,
  select,
  locked,
  busy,
  run,
  save,
  exportFile
}: {
  draft: DraftState
  selected: string
  select: (path: string) => void
  /** A skill of the organization, or an older version: it can be read, not changed. */
  locked: boolean
  busy: boolean
  run: Run
  save: (note: string) => Promise<boolean>
  exportFile: (path: string) => void
}) {
  const { files, changes, saved } = draft
  const [naming, name] = useState<Naming>()
  const [line, setLine] = useState<{ n: number }>()
  const [left, setLeft] = useState<LeftOut[]>()
  const [reading, read] = useState(false)
  const [note, setNote] = useState('')
  const [listed, showList] = useState(false)
  const [ask, question] = useState<{ entries: SkillEntry[]; runs: RunPart[] }>()
  const words = useRef<HTMLInputElement>(null)
  const file = files.find((x) => x.path === selected) ?? files.find((x) => x.path === skillFile) ?? files[0]
  const open = (path: string, n?: number) => {
    select(path)
    setLine(n ? { n } : undefined)
  }
  async function bring(ask: () => Promise<SkillReply | undefined>) {
    read(true)
    const reply = await ask()
    read(false)
    setLeft(reply?.left?.length ? reply.left : undefined)
    return reply
  }
  async function add(ask: () => Promise<SkillReply | undefined>, folder: string) {
    const fresh = (await bring(ask))?.entries
    if (!fresh?.length) return
    const next = draft.added(fresh, folder)
    if (!next || !(await mayReplace(next.replaced))) return
    step(
      next.files,
      counted(next.replaced.length ? 'skillAddedOver' : 'skillAddedFiles', next.added.length).replace(
        '{m}',
        String(next.replaced.length)
      )
    )
    open(next.added[0].path)
  }
  /** Words that were written and not saved are only given up when the person says so. */
  async function mayReplace(paths?: string[]) {
    const lost = draft.unsaved(paths)
    return (
      !lost.length ||
      verify(tr('skillOverwrite') + '\n' + lost.join('\n'), true, tr('replace'), tr('cancelChoice'), true)
    )
  }
  /** Changes many files at once, and offers the way back. */
  function step(next: Draft[], text: string) {
    const before = draft.latest()
    draft.exchange(next)
    toast(text, { action: { label: tr('undoStep'), run: () => draft.undo(before, next) } })
  }
  const fromDisk = (what: 'files' | 'folder', folder = '') =>
    void add(() => run('skills', { do: 'pick', what }), folder)
  async function replaceFile(path: string) {
    const fresh = (await bring(() => run('skills', { do: 'pick', what: 'file' })))?.entries
    if (!fresh?.[0]) return
    // It takes the place and the name of the old one, whatever it was called on the disk.
    const next = draft.added([{ ...fresh[0], path }], '')
    if (!next || !(await mayReplace([path]))) return
    step(
      next.files,
      tr('skillReplaced').replace('{name}', () => path)
    )
  }
  async function replaceAll() {
    const { entries, runs = [] } = (await bring(() => run('skills', { do: 'pick', what: 'archive' }))) ?? {}
    if (!entries?.length) return
    // It comes from outside like a skill that is brought, so what it could do is shown first as well.
    if (runs.length) question({ entries, runs })
    else await exchange(entries)
  }
  async function exchange(fresh: SkillEntry[]) {
    question(undefined)
    if (!(await mayReplace())) return
    step(fresh, tr('skillAllReplaced'))
    select(skillFile)
  }
  function remove(path: string) {
    const gone = (x: string) => x === path || x.startsWith(path + '/')
    if (gone(skillFile)) return toast(tr('skillNeedsMain'))
    step(
      draft.latest().filter((x) => !gone(x.path)),
      tr('skillDeleted').replace('{name}', () => path)
    )
    if (gone(selected)) select(skillFile)
  }
  const rename = (from: string, to: string) => {
    if (!draft.move(from, to)) return false
    if (selected === from || selected.startsWith(from + '/')) select(to + selected.slice(from.length))
    return true
  }
  const settle = ({ path, kind }: Naming, to: string) => {
    const clean = to.replaceAll('\\', '/').replace(/^\/+|\/+$/g, '')
    const folder = kind === 'new' ? path : folderOf(path)
    const full = (folder ? folder + '/' : '') + clean
    if (kind === 'rename') return rename(path, full)
    if (!draft.create(full)) return false
    open(full)
    return true
  }
  const plus = (folder: string) => [
    {
      id: 'skillNewFile',
      label: tr('skillNewFile'),
      icon: <FilePlus />,
      run: () => name({ path: folder, kind: 'new' as const })
    },
    {
      id: 'skillAddFiles',
      label: tr('skillAddFiles'),
      icon: <Plus />,
      run: () => fromDisk('files', folder)
    },
    {
      id: 'skillAddFolder',
      label: tr('skillAddFolder'),
      icon: <FolderPlus />,
      run: () => fromDisk('folder', folder)
    }
  ]
  const menu = ({ path, dir }: Pick<Row, 'path' | 'dir'>) => {
    const change = changes.find((x) => x.path === path)
    const main = path === skillFile || (dir && skillFile.startsWith(path + '/'))
    const entry = files.find((x) => x.path === path)
    return [
      ...(locked ? [] : plus(dir ? path : folderOf(path))),
      !locked && ('-' as const),
      !locked && {
        id: 'skillRename',
        label: tr('rename'),
        icon: <Pencil />,
        hint: 'F2',
        disabled: main,
        run: () => name({ path, kind: 'rename' })
      },
      !locked &&
        !dir && {
          id: 'skillReplaceFile',
          label: tr('skillReplaceFile'),
          icon: <Replace />,
          run: () => void replaceFile(path)
        },
      !locked &&
        !dir &&
        entry &&
        !main && {
          id: 'skillRunnable',
          label: tr('skillRunnable'),
          detail: tr('skillRunnableHelp'),
          icon: <SquareTerminal />,
          checked: entry.program,
          run: () => draft.program(path, !entry.program)
        },
      !dir && {
        id: 'skillExportFile',
        label: tr('skillExportFile'),
        icon: <Download />,
        disabled: !saved.some((x) => x.path === path),
        run: () => exportFile(path)
      },
      !locked &&
        change && {
          id: 'skillUndoFile',
          label: tr('skillUndoFile'),
          icon: <Undo2 />,
          run: () => void draft.restore(path, change.from)
        },
      !locked && ('-' as const),
      !locked && {
        id: 'skillDeleteFile',
        label: tr('dropMark'),
        icon: <Trash2 />,
        danger: true,
        disabled: main,
        run: () => remove(path)
      }
    ]
  }
  async function keep() {
    if (busy || !changes.length) return
    if (await save(note)) {
      setNote('')
      showList(false)
    }
  }
  const latest = useRef(keep)
  latest.current = keep
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 's' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      if (document.querySelector('dialog:modal')) return
      e.preventDefault()
      void latest.current()
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [])
  return (
    <div className="skillFiles">
      {left && <LeftOutList list={left} close={() => setLeft(undefined)} />}
      <div className="skillWork" data-busy={busy || reading}>
        <div className="skillSide">
          <div className="paneBar">
            <small className="grow">
              <Counted name="skillFileCount" n={files.length} />
            </small>
            {reading && <i className="spinner" />}
            {!locked && (
              <button
                className="iconButton"
                data-id="skillAdd"
                title={tr('addMore')}
                aria-haspopup="menu"
                onClick={(e) =>
                  openMenu(e, [
                    ...plus(''),
                    '-',
                    {
                      id: 'skillReplaceAll',
                      label: tr('skillReplaceAll'),
                      detail: tr('skillReplaceAllHelp'),
                      icon: <Archive />,
                      run: () => void replaceAll()
                    }
                  ])
                }
              >
                <Plus />
              </button>
            )}
          </div>
          <SkillTree
            {...{ files, changes, selected, open, locked, naming, name, settle, menu, remove }}
            move={(from, folder) => {
              const to = (folder ? folder + '/' : '') + from.split('/').at(-1)
              if (to !== from) rename(from, to)
            }}
            drop={(paths, folder) => void add(() => run('skills', { do: 'add', paths }), folder)}
          />
          {!locked && <p className="skillDropHint">{tr('skillDropHint')}</p>}
        </div>
        {file && (
          <FilePane
            key={file.path}
            file={file}
            was={saved.find((x) => x.path === file.path)}
            locked={locked || busy}
            line={line}
            write={(text, original) => draft.write(file.path, text, original)}
            menu={() => menu({ path: file.path, dir: false })}
          />
        )}
      </div>
      {!locked && changes.length > 0 && (
        <form
          className="skillSave"
          data-id="skillSave"
          onSubmit={(e) => {
            e.preventDefault()
            void keep()
          }}
        >
          {listed && (
            <ul>
              {changes.map((x) => (
                <li key={x.path} data-mark={x.kind}>
                  <i className="changeMark">{signs[x.kind]}</i>
                  <button
                    type="button"
                    className="clip"
                    disabled={x.kind === 'removed'}
                    onClick={() => open(x.path)}
                  >
                    {x.from ? `${x.from} → ${x.path}` : x.path}
                  </button>
                  <small>{tr(x.from ? 'skillMoved' : markWords[x.kind])}</small>
                  <button
                    type="button"
                    className="iconButton"
                    title={tr('skillUndoFile')}
                    onClick={() => draft.restore(x.path, x.from)}
                  >
                    <Undo2 />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="row">
            <button
              type="button"
              className="quietButton"
              data-id="skillChanges"
              aria-expanded={listed}
              onClick={() => showList(!listed)}
            >
              <ChevronRight className="chevron" />
              <Counted name="skillChangeCount" n={changes.length} />
            </button>
            <input
              ref={words}
              className="grow"
              name="skillNote"
              data-autosave
              maxLength={500}
              value={note}
              placeholder={tr('skillNoteHint')}
              aria-label={tr('skillNote')}
              onChange={(e) => setNote(e.target.value)}
            />
            <button
              type="button"
              data-id="skillDiscard"
              disabled={busy}
              onClick={async () => {
                if (
                  !(await verify(tr('skillDiscardAsk'), true, tr('discardEdits'), tr('cancelChoice'), true))
                )
                  return
                step(saved, tr('changeUndone'))
                if (!saved.some((x) => x.path === selected)) select(skillFile)
              }}
            >
              <X />
              {tr('skillDiscardAll')}
            </button>
            <button
              className="primary"
              data-id="skillKeep"
              data-keys={keyLabel('s')}
              title={tr('save')}
              disabled={busy}
            >
              {busy ? <i className="spinner" /> : <Save />}
              {tr('save')}
            </button>
          </div>
        </form>
      )}
      {ask && (
        <Modal title={tr('skillRunsAsk')} close={() => question(undefined)} wide id="skillAsk">
          <div className="dialogForm">
            <p>{tr('skillAskHelp')}</p>
            <RunList runs={ask.runs} />
            <footer className="modalFoot">
              <span className="grow" />
              <button autoFocus onClick={() => question(undefined)}>
                {tr('cancelChoice')}
              </button>
              <button className="primary" data-id="skillTrust" onClick={() => void exchange(ask.entries)}>
                {tr('skillTrust')}
              </button>
            </footer>
          </div>
        </Modal>
      )}
    </div>
  )
}
