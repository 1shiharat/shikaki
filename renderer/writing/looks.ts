import { Facet, StateEffect, type Range } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view'
import { liveMarks, namesAt, type Live } from '../../core/text/live'

const settled = StateEffect.define<null>()
const mark = (name: string) => Decoration.mark({ class: name })
const inline = {
  bold: mark('liveBold'),
  italic: mark('liveItalic'),
  strike: mark('liveStrike'),
  code: mark('liveCode'),
  heading: mark('liveBold'),
  number: mark('liveSign')
}
const sign = mark('liveSign')
const called = mark('liveName')
/** What may be called by its name: files that go along, bots and commands. */
export const known = Facet.define<string[], string[]>({ combine: (all) => all.flat() })
const language = mark('liveLanguage')
const quote = Decoration.line({ class: 'liveQuote' })
const fence = Decoration.line({ class: 'liveFence' })
const fenceFirst = Decoration.line({ class: 'liveFence liveFenceFirst' })
const fenceLast = Decoration.line({ class: 'liveFence liveFenceLast' })
const hidden = Decoration.replace({})
/** Stands for the sign of an item, and takes the same place. */
class Dot extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const dot = document.createElement('span')
    dot.className = 'liveDot'
    dot.textContent = '•'
    return dot
  }
}
const dot = Decoration.replace({ widget: new Dot() })

/** Signs are shown where somebody writes, and only there. The text itself never changes. */
function draw(view: EditorView, marks: Live[]) {
  const { doc, selection } = view.state
  const { from: top, to: bottom } = view.viewport
  const list: Range<Decoration>[] = []
  const near = (from: number, to: number) =>
    view.hasFocus && selection.ranges.some((x) => x.to >= from && x.from <= to)
  const within = (from: number, to: number) =>
    view.hasFocus && selection.ranges.some((x) => x.to >= from && x.from < to)
  for (const x of marks) {
    if (x.kind === 'fence') {
      const shown = near(x.from, x.to)
      for (let at = Math.max(x.from, top); at <= Math.min(x.to, bottom);) {
        const line = doc.lineAt(at)
        list.push((line.from === x.from ? fenceFirst : line.to === x.to ? fenceLast : fence).range(line.from))
        at = line.to + 1
      }
      for (const [from, to] of x.signs) if (to > from) list.push((shown ? sign : hidden).range(from, to))
      const head = doc.lineAt(x.from).to
      if (head > x.signs[0][1]) list.push(language.range(x.signs[0][1], head))
    } else if (x.kind === 'quote') {
      list.push(quote.range(x.from))
      for (const [from, to] of x.signs) list.push((within(from, to) ? sign : hidden).range(from, to))
    } else if (x.kind === 'bullet') {
      list.push((within(x.from, x.to) ? sign : dot).range(x.from, x.from + 1))
    } else {
      const look =
        x.kind === 'link'
          ? Decoration.mark({ class: 'liveLink', attributes: { title: x.href! } })
          : inline[x.kind]
      list.push(look.range(x.from, x.to))
      const shown = near(x.from, x.to)
      for (const [from, to] of x.signs) list.push((shown ? sign : hidden).range(from, to))
    }
  }
  const code = marks.filter((x) => x.kind === 'fence' || x.kind === 'code')
  const names = view.state.facet(known)
  if (names.length)
    for (const { from, to } of namesAt(doc.toString(), names, top, bottom))
      if (!code.some((x) => from < x.to && to > x.from)) list.push(called.range(from, to))
  return Decoration.set(list, true)
}
export const looks = ViewPlugin.fromClass(
  class {
    marks: Live[]
    decorations: DecorationSet
    /** While the mouse chooses, nothing may move below it. */
    held = false
    constructor(readonly view: EditorView) {
      this.marks = this.read()
      this.decorations = draw(view, this.marks)
    }
    read() {
      const { from, to } = this.view.viewport
      return liveMarks(this.view.state.doc.toString(), from, to)
    }
    update(update: ViewUpdate) {
      // An input method writes into the page itself. What it writes in has to stay as it is until it is done.
      if (this.view.compositionStarted || (this.held && !update.docChanged)) {
        this.decorations = this.decorations.map(update.changes)
        return
      }
      const fresh = update.transactions.some((x) => x.effects.some((y) => y.is(settled)))
      if (update.docChanged || update.viewportChanged || fresh) this.marks = this.read()
      else if (
        !update.selectionSet &&
        !update.focusChanged &&
        update.startState.facet(known) === update.state.facet(known)
      )
        return
      this.decorations = draw(this.view, this.marks)
    }
    settle() {
      setTimeout(() => {
        if (this.view.dom.isConnected && !this.view.compositionStarted)
          this.view.dispatch({ effects: settled.of(null) })
      })
    }
  },
  {
    decorations: (x) => x.decorations,
    eventObservers: {
      compositionend() {
        this.settle()
      },
      mousedown(event) {
        if (event.button) return
        this.held = true
        const stop = new AbortController()
        const free = () => {
          stop.abort()
          this.held = false
          this.settle()
        }
        for (const type of ['pointerup', 'pointercancel', 'dragend', 'blur'])
          window.addEventListener(type, free, { signal: stop.signal })
      }
    }
  }
)
