import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Bookmark, BookmarkCheck, Folder, FolderPlus, Star } from 'lucide-react'
import { siteName } from '../../core/browser/address'
import type { Mark } from '../../shared/browser'
import { tr } from '../i18n'
import { openMenu, type MenuItem } from '../shell/menu'
import { keyLabel } from '../shell/tooltip'
import { allWithin, changeMark, childrenOf, markOf, removeMark, SiteIcon, useMarks } from './kept'

/** Folders in the order of the tree, each one with how deep it lies. */
export function foldersOf(
  list: Mark[],
  parent = 0,
  depth = 0
): { id: number; title: string; depth: number }[] {
  return childrenOf(list, parent)
    .filter((x) => !x.url)
    .flatMap((x) => [{ id: x.id, title: x.title, depth }, ...foldersOf(list, x.id, depth + 1)])
}
const add = 'star'
/** Keeps the page that is shown, from wherever the key was pressed. */
export const starPage = () => window.dispatchEvent(new Event(add))

/** The star in the address bar. One press keeps the page, and the card lets the person sort it in. */
export function MarkStar({ url, title }: { url: string; title: string }) {
  const marks = useMarks()
  const mark = markOf(marks, url)
  const card = useRef<HTMLFormElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  const [name, setName] = useState('')
  const [folder, setFolder] = useState('0')
  const [fresh, setFresh] = useState('')
  async function star() {
    if (!mark && (await changeMark({ do: 'add', title: title || siteName(url), url })) === undefined) return
    // The card selects the name as it opens, so the name has to stand there by then.
    flushSync(() => {
      setName(mark?.title ?? (title || siteName(url)))
      setFolder(String(mark?.parent ?? 0))
      setFresh('')
    })
    card.current?.showPopover()
  }
  const latest = useRef(star)
  latest.current = star
  useEffect(() => {
    const press = () => {
      if (button.current?.offsetParent) void latest.current()
    }
    window.addEventListener(add, press)
    return () => window.removeEventListener(add, press)
  }, [])
  async function save() {
    card.current?.hidePopover()
    if (!mark) return
    let parent = Number(folder)
    if (folder === 'new') {
      if (!fresh.trim()) return
      parent = (await changeMark({ do: 'add', title: fresh.trim() })) ?? 0
    }
    if (name.trim() && name !== mark.title) await changeMark({ do: 'edit', id: mark.id, title: name.trim() })
    if (parent !== mark.parent) await changeMark({ do: 'move', id: mark.id, parent })
  }
  return (
    <>
      <button
        type="button"
        ref={button}
        className="starButton"
        data-id="starPage"
        aria-pressed={!!mark}
        title={tr(mark ? 'editMark' : 'keepPage') + ' ' + keyLabel('d')}
        onClick={() => void star()}
      >
        <Star />
      </button>
      {createPortal(
        <form
          popover="auto"
          ref={card}
          id={id}
          className="markCard"
          aria-label={tr('bookmark')}
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
          onToggle={(e) => {
            if (e.newState !== 'open') return button.current?.focus()
            const at = button.current!.getBoundingClientRect()
            const box = e.currentTarget
            box.style.top = at.bottom + 8 + 'px'
            box.style.left =
              Math.max(8, Math.min(at.right - box.offsetWidth, innerWidth - box.offsetWidth - 8)) + 'px'
            box.querySelector('input')?.select()
          }}
        >
          <header>
            <BookmarkCheck />
            <b>{tr('pageKept')}</b>
          </header>
          <label>
            {tr('markName')}
            <input value={name} maxLength={500} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            {tr('folder')}
            <select value={folder} data-id="markFolder" onChange={(e) => setFolder(e.target.value)}>
              <option value="0">{tr('bookmarks')}</option>
              {foldersOf(marks).map((x) => (
                <option key={x.id} value={x.id}>
                  {'\u2003'.repeat(x.depth + 1) + x.title}
                </option>
              ))}
              <option value="new">{tr('newFolder')}…</option>
            </select>
          </label>
          {folder === 'new' && (
            <input
              autoFocus
              value={fresh}
              maxLength={200}
              aria-label={tr('newFolder')}
              placeholder={tr('newFolder')}
              onChange={(e) => setFresh(e.target.value)}
            />
          )}
          <footer>
            <button
              type="button"
              data-id="removeMark"
              onClick={() => {
                card.current?.hidePopover()
                if (mark) void removeMark(mark)
              }}
            >
              {tr('dropMark')}
            </button>
            <button className="primary" data-id="saveMark">
              {tr('done')}
            </button>
          </footer>
        </form>,
        document.body
      )}
    </>
  )
}

type Opens = { open: (url: string) => void; openBeside: (url: string) => void }
/** What is in a folder, as a menu. A folder within it takes the place of the one before. */
export function folderMenu(at: Element, marks: Mark[], folder: Mark, { open, openBeside }: Opens) {
  const all = allWithin(marks, folder.id)
  const up = marks.find((x) => x.id === folder.parent)
  const items: (MenuItem | false)[] = [
    !!up && {
      label: up.title,
      icon: <Folder />,
      hint: '←',
      run: () => folderMenu(at, marks, up, { open, openBeside })
    },
    '-',
    ...childrenOf(marks, folder.id)
      .slice(0, 60)
      .map((x): MenuItem => ({
        label: x.title || siteName(x.url ?? ''),
        icon: x.url ? <SiteIcon url={x.url} /> : <Folder />,
        hint: x.url ? undefined : '→',
        run: () => (x.url ? open(x.url) : folderMenu(at, marks, x, { open, openBeside }))
      })),
    '-',
    all.length > 1 &&
      all.length <= 30 && {
        label: tr('openAll').replace('{n}', () => String(all.length)),
        id: 'openAll',
        icon: <FolderPlus />,
        run: () => {
          for (const x of all) openBeside(x.url!)
        }
      }
  ]
  openMenu(at, items)
}
/** The first bookmarks in a row below the address. */
export function MarkBar({
  open,
  openBeside,
  manage
}: Opens & {
  manage: () => void
}) {
  const marks = useMarks()
  const top = childrenOf(marks, 0)
  const row = useRef<HTMLDivElement>(null)
  // What does not fit is found in the list, which the last button opens.
  const [hidden, setHidden] = useState(false)
  useLayoutEffect(() => {
    const box = row.current
    if (!box) return
    const check = () => setHidden(box.scrollHeight > box.clientHeight + 4)
    check()
    const watch = new ResizeObserver(check)
    watch.observe(box)
    return () => watch.disconnect()
  }, [marks])
  return (
    <div className="markBar">
      <div ref={row}>
        {top.map((x) => (
          <button
            key={x.id}
            className="clip"
            title={x.url ? x.title + '\n' + x.url : x.title}
            onClick={(e) => {
              if (!x.url) return folderMenu(e.currentTarget, marks, x, { open, openBeside })
              if (e.metaKey || e.ctrlKey) openBeside(x.url)
              else open(x.url)
            }}
            onAuxClick={(e) => e.button === 1 && x.url && openBeside(x.url)}
          >
            {x.url ? <SiteIcon url={x.url} /> : <Folder />}
            <span className="clip">{x.title || siteName(x.url ?? '')}</span>
          </button>
        ))}
        {!top.length && <small>{tr('noMarks')}</small>}
      </div>
      <button
        className="iconButton"
        data-id="manageMarks"
        data-more={hidden}
        title={tr('bookmarks')}
        onClick={manage}
      >
        <Bookmark />
      </button>
    </div>
  )
}
