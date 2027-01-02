import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { history, isolateHistory, redo, standardKeymap, undo } from '@codemirror/commands'
import { Annotation, Compartment, EditorState, Prec } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { changeBetween, lineAfter } from '../../core/text/live'
import { apply } from '../files/marks'
import { WritingBar } from './bar'
import { known, looks } from './looks'

/** Marks what came from elsewhere, so that it is not told back. */
const given = Annotation.define<true>()
/** An input method may report its last key only after it has finished. That key chose a word. */
const afterwards = 50
const unix = (text: string) => text.replace(/\r\n?/g, '\n')
export type Hand = { focus: () => void }
type Props = {
  ref?: Ref<Hand>
  /** Each conversation has its own history of changes. */
  sid: number
  value: string
  write: (text: string) => void
  label: string
  hint: string
  /** The list that is open for what is being written, and what is chosen in it. */
  list?: { id: string; option: string }
  /** What is called by a name in the text, as it is written there. */
  names: string[]
  /** Keys of the app. What they do stays as it is. */
  keys: Record<string, string>
  onKey: (e: KeyboardEvent) => void
  /** Whether something that is pasted has been taken already. */
  onPaste: (data: DataTransfer) => boolean
  /** Whether something that is dropped belongs to what is around the field. */
  passes: (data: DataTransfer) => boolean
}
/** The text stays plain from end to end. Only its look follows the marks in it. */
export function WritingField(props: Props) {
  const { sid, value, label, hint, list, names } = props
  const place = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(undefined)
  const now = useRef(props)
  now.current = props
  const shown = useRef(0)
  const [around] = useState(() => new Compartment())
  const [round, turn] = useState(0)
  useImperativeHandle(props.ref, () => ({ focus: () => view.current?.focus() }), [])
  const described = () => {
    const { label, hint, list, names } = now.current
    return [
      placeholder(hint),
      known.of(names),
      EditorView.contentAttributes.of({
        'aria-label': label,
        spellcheck: 'true',
        'aria-autocomplete': 'list',
        ...(list && { 'aria-controls': list.id, 'aria-activedescendant': list.option })
      })
    ]
  }
  const fresh = (doc: string) => {
    let ended = -Infinity
    const mark = (letter: string, kind: 'bold' | 'italic', also?: string) => ({
      key: 'Mod-' + letter,
      // Without chosen words the key keeps what it does in the app.
      run: (view: EditorView) =>
        !view.state.selection.main.empty &&
        !Object.entries(now.current.keys).some(([name, key]) => key === letter && name !== also) &&
        apply(view, kind)
    })
    return EditorState.create({
      doc,
      selection: { anchor: unix(doc).length },
      extensions: [
        Prec.highest(
          EditorView.domEventHandlers({
            compositionend: (e) => {
              ended = e.timeStamp
            },
            keydown: (e, view) => {
              if (e.isComposing || e.keyCode === 229 || view.compositionStarted) return false
              const late = e.key === 'Enter' && e.timeStamp - ended < afterwards
              ended = -Infinity
              if (late) return true
              now.current.onKey(e)
              return e.defaultPrevented
            },
            // A key that was let go is over, and the next one is meant.
            keyup: () => {
              ended = -Infinity
            },
            // Without a choice there is nothing to copy. The editor would take the whole line.
            copy: (_, view) => view.state.selection.main.empty,
            cut: (_, view) => view.state.selection.main.empty,
            paste: (e) => !!e.clipboardData && now.current.onPaste(e.clipboardData),
            drop: (e) => !!e.dataTransfer && now.current.passes(e.dataTransfer),
            // The page would format its own elements, and not the text.
            beforeinput: (e) => e.inputType.startsWith('format')
          })
        ),
        history(),
        keymap.of([
          mark('b', 'bold', 'sidebar'),
          mark('i', 'italic'),
          { key: 'Mod-z', run: undo, preventDefault: true },
          { key: 'Mod-Shift-z', run: redo, preventDefault: true },
          { win: 'Ctrl-y', linux: 'Ctrl-y', run: redo, preventDefault: true },
          {
            key: 'Shift-Enter',
            run: (view) => {
              const { from, to } = view.state.selection.main
              const edit = lineAfter(view.state.doc.toString(), from, to)
              view.dispatch({
                changes: edit,
                selection: { anchor: edit.from + edit.insert.length },
                scrollIntoView: true,
                userEvent: 'input'
              })
              return true
            }
          },
          // What the system does with Control on a Mac it does here too, and the app keeps its own keys.
          ...standardKeymap.filter((x) => x.key !== 'Enter' && !/^Ctrl-[a-z]$/.test(x.mac ?? ''))
        ]),
        EditorView.lineWrapping,
        looks,
        around.of(described()),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !update.transactions.some((x) => x.annotation(given)))
            // The next key may already send it.
            flushSync(() => now.current.write(update.state.doc.toString()))
          if (update.selectionSet || update.docChanged || update.focusChanged || update.geometryChanged)
            turn((n) => n + 1)
        })
      ]
    })
  }
  useLayoutEffect(() => {
    const made = new EditorView({ state: fresh(now.current.value), parent: place.current! })
    view.current = made
    shown.current = now.current.sid
    return () => made.destroy()
  }, [])
  useLayoutEffect(() => {
    const at = view.current!
    if (shown.current !== sid) {
      shown.current = sid
      at.setState(fresh(value))
      return turn((n) => n + 1)
    }
    const edit = changeBetween(at.state.doc.toString(), unix(value))
    if (!edit) return
    const { head } = at.state.selection.main
    at.dispatch({
      changes: edit,
      // Whoever writes goes on behind what was put in, except that it stands before their words.
      ...((head >= edit.from && head <= edit.to) || edit.to === at.state.doc.length
        ? { selection: { anchor: edit.from + edit.insert.length } }
        : {}),
      annotations: [given.of(true), isolateHistory.of('full')],
      scrollIntoView: true
    })
  }, [sid, value])
  useLayoutEffect(() => {
    view.current!.dispatch({ effects: around.reconfigure(described()) })
  }, [label, hint, list?.id, list?.option, names.join('\n')])
  return (
    <>
      <div className="writing" ref={place} />
      <WritingBar view={view.current} round={round} />
    </>
  )
}
