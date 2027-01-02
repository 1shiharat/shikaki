import {
  Bold,
  Code,
  Heading,
  Image,
  Italic,
  Link,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  SquareCode,
  Strikethrough,
  Table2
} from 'lucide-react'
import { EditorView, keymap } from '@uiw/react-codemirror'
import { Prec } from '@codemirror/state'
import { applyMark, marksAt, type Mark } from '../../core/text/marks'
import { tr } from '../i18n'
import { openMenu } from '../shell/menu'
import { keyLabel } from '../shell/tooltip'
import { toast } from '../shell/toast'
import { between } from '../../core/looks/between'

/** One press is one step, so that it can be taken back as one. */
export function apply(view: EditorView, mark: Mark) {
  const { from, to } = view.state.selection.main
  const names = [1, 2, 3].map((n) => tr('columnName').replace('{n}', () => String(n)))
  const edit = applyMark(view.state.doc.toString(), from, to, mark, names)
  view.dispatch({
    changes: { from: edit.from, to: edit.to, insert: edit.insert },
    selection: { anchor: edit.select[0], head: edit.select[1] },
    scrollIntoView: true,
    userEvent: 'input.format'
  })
  view.focus()
  return true
}
const pictures = /^image\/(?:png|jpeg|webp|gif)$/
/** Puts pictures next to the file, and shows them where the cursor is. */
export async function insertPictures(view: EditorView, sid: number, file: string, files: File[]) {
  for (const picture of files) {
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(picture)
      })
      const kept = await window.shikaki.call('keepPicture', { sid, file, data })
      const { from, to } = view.state.selection.main
      const name = view.state
        .sliceDoc(from, to)
        .replace(/[[\]\n]/g, ' ')
        .trim()
      const insert = `![${name}](${encodeURI(between(file, kept))})`
      view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length } })
    } catch {
      toast(tr('pictureFailed'), { kind: 'error' })
    }
  }
  view.focus()
}
/** The keys people know for this, and pictures that are pasted or dropped into the text. */
export function writing(sid: number, file: string | undefined) {
  const keys = (['bold', 'italic', 'strike', 'code', 'link'] as const).map((mark, i) => ({
    key: ['Mod-b', 'Mod-i', 'Mod-Shift-x', 'Mod-Shift-e', 'Mod-Shift-k'][i],
    run: (view: EditorView) => apply(view, mark)
  }))
  const take = (event: Event, data: DataTransfer | null, view: EditorView) => {
    const files = [...(data?.files ?? [])].filter((x) => pictures.test(x.type))
    // Words that came with a picture of themselves are meant as words.
    if (!files.length || !file || data!.getData('text/plain')) return false
    event.preventDefault()
    void insertPictures(view, sid, file, files)
    return true
  }
  return [
    Prec.high(keymap.of(keys)),
    EditorView.domEventHandlers({
      paste: (event, view) => take(event, event.clipboardData, view),
      drop: (event, view) => {
        const at = view.posAtCoords({ x: event.clientX, y: event.clientY })
        if (at !== null && event.dataTransfer?.files.length) view.dispatch({ selection: { anchor: at } })
        return take(event, event.dataTransfer, view)
      }
    })
  ]
}
const tools: (readonly [Mark, React.ReactNode, string, string?] | undefined)[] = [
  ['bold', <Bold />, 'markBold', keyLabel('b')],
  ['italic', <Italic />, 'markItalic', keyLabel('i')],
  ['strike', <Strikethrough />, 'markStrike', keyLabel('x', true)],
  ['code', <Code />, 'markCode', keyLabel('e', true)],
  ['link', <Link />, 'markLink', keyLabel('k', true)],
  undefined,
  ['bullets', <List />, 'markBullets'],
  ['numbers', <ListOrdered />, 'markNumbers'],
  ['checks', <ListChecks />, 'markChecks'],
  ['quote', <Quote />, 'markQuote'],
  undefined,
  ['block', <SquareCode />, 'markBlock'],
  ['table', <Table2 />, 'markTable'],
  ['rule', <Minus />, 'markRule']
]
const levels = [
  ['h1', 'markLarge'],
  ['h2', 'markMiddle'],
  ['h3', 'markSmall'],
  ['plain', 'markPlain']
] as const
/** What a text can look like, above the text it is for. Pressed buttons tell what the cursor stands in. */
export function MarkBar({
  view,
  round,
  sid,
  file
}: {
  view: EditorView
  round: number
  sid: number
  /** Where pictures can be put. Without a file there is no place next to it. */
  file?: string
}) {
  const { from, to } = view.state.selection.main
  const now = marksAt(view.state.doc.toString(), from, to)
  const heading = levels.find(([mark]) => now.includes(mark))
  return (
    <div
      className="writeBar"
      role="toolbar"
      aria-label={tr('marks')}
      data-round={round}
      // The choice in the text stays while a button is pressed.
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        data-id="mark-heading"
        title={tr('markHeading')}
        aria-pressed={!!heading}
        aria-haspopup="menu"
        onClick={(e) =>
          openMenu(
            e,
            levels.map(([mark, label]) => ({
              label: tr(label),
              id: 'mark-' + mark,
              checked: mark === 'plain' ? !heading : now.includes(mark),
              run: () => void (now.includes(mark) || apply(view, mark))
            }))
          )
        }
      >
        <Heading />
        {heading && <small>{heading[0].slice(1)}</small>}
      </button>
      {tools.map((x, i) =>
        x ? (
          <button
            key={i}
            data-id={'mark-' + x[0]}
            title={tr(x[2])}
            data-keys={x[3]}
            aria-pressed={now.includes(x[0])}
            onClick={() => apply(view, x[0])}
          >
            {x[1]}
          </button>
        ) : (
          <i key={i} />
        )
      )}
      {file && (
        <label className="markPicture" title={tr('markPicture')}>
          <Image />
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            aria-label={tr('markPicture')}
            onChange={(e) => {
              void insertPictures(view, sid, file, [...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
        </label>
      )}
    </div>
  )
}
