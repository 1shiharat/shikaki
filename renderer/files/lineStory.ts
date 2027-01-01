import { EditorView, GutterMarker, gutter, ViewPlugin, type ViewUpdate } from '@uiw/react-codemirror'
import { StateEffect, StateField } from '@codemirror/state'
import type { LineOrigin } from '../../shared/review'
import { locale, tr } from '../i18n'
import { ago } from '../sidebar/state'

type Origins = ReadonlyMap<number, LineOrigin>
const learned = StateEffect.define<LineOrigin[]>()
const known = StateField.define<Origins>({
  create: () => new Map(),
  update(value, transaction) {
    // A changed text has other lines. They are asked for again, and the old ones must not point at the wrong ones.
    let next = transaction.docChanged ? new Map<number, LineOrigin>() : value
    for (const effect of transaction.effects)
      if (effect.is(learned)) next = new Map([...next, ...effect.value.map((x) => [x.line, x] as const)])
    return next
  }
})
class Who extends GutterMarker {
  constructor(
    readonly origin: LineOrigin,
    readonly first: boolean
  ) {
    super()
  }
  eq(other: Who) {
    return other.origin === this.origin && other.first === this.first
  }
  toDOM() {
    const box = document.createElement('span')
    const x = this.origin
    box.className = 'whoLine'
    if ('own' in x) {
      box.dataset.own = 'true'
      if (this.first) box.textContent = tr('notCommitted')
      return box
    }
    box.title = `${x.short} · ${x.author} · ${new Date(x.at).toLocaleString(locale)}\n${x.subject}`
    if (this.first) {
      const name = document.createElement('span')
      name.textContent = x.author
      const time = document.createElement('time')
      time.textContent = ago(x.at, Date.now(), locale)
      box.append(name, time)
    }
    return box
  }
}
const size = 200
/** Who changed each line last, beside the lines that are on screen. */
export function lineStory(
  read: (from: number, to: number, body?: string) => Promise<LineOrigin[] | undefined>,
  original: () => string,
  open: (origin: LineOrigin) => void
) {
  const asking = ViewPlugin.fromClass(
    class {
      timer = 0
      parts = new Set<number>()
      gone = false
      constructor(readonly view: EditorView) {
        this.plan(0)
      }
      update(change: ViewUpdate) {
        if (change.docChanged) this.parts.clear()
        if (change.docChanged || change.viewportChanged) this.plan(change.docChanged ? 700 : 80)
      }
      plan(wait: number) {
        clearTimeout(this.timer)
        this.timer = window.setTimeout(() => void this.ask(), wait)
      }
      async ask() {
        const { doc } = this.view.state
        const first = doc.lineAt(this.view.viewport.from).number,
          last = doc.lineAt(this.view.viewport.to).number
        for (let part = Math.floor((first - 1) / size); part * size < last; part++) {
          if (this.parts.has(part)) continue
          this.parts.add(part)
          const body = doc.toString()
          // The empty line after the last one belongs to nobody.
          const end = Math.min((part + 1) * size, body.endsWith('\n') ? doc.lines - 1 : doc.lines)
          if (end <= part * size) continue
          const list = await read(part * size + 1, end, body === original() ? undefined : body)
          if (this.gone || this.view.state.doc !== doc) return
          if (list) this.view.dispatch({ effects: learned.of(list) })
        }
      }
      destroy() {
        this.gone = true
        clearTimeout(this.timer)
      }
    }
  )
  const beside = gutter({
    class: 'cm-who',
    lineMarker(view, line) {
      const map = view.state.field(known)
      const at = view.state.doc.lineAt(line.from).number
      const origin = map.get(at)
      if (!origin) return null
      const before = map.get(at - 1)
      const same =
        !!before && ('own' in origin ? 'own' in before : 'hash' in before && before.hash === origin.hash)
      return new Who(origin, !same)
    },
    lineMarkerChange: (change) => change.startState.field(known) !== change.state.field(known),
    domEventHandlers: {
      click(view, line) {
        const origin = view.state.field(known).get(view.state.doc.lineAt(line.from).number)
        if (origin && !('own' in origin)) open(origin)
        return true
      }
    }
  })
  return [known, asking, beside]
}
