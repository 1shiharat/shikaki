import type { StyleName, Styles } from '../../../core/notes/shape'
import { attributeOf, dropAttribute, hasAttribute, styleOf } from './dom'

type Own = { styled: boolean; values: Map<string, { value: string; strong: string }> }
/** Shows elements the way they could look, and puts everything back the way the page had it. */
export function wardrobe() {
  const worn = new Map<Element, Own>()
  function undress() {
    for (const [el, { styled, values }] of worn) {
      const style = styleOf(el)
      if (!style) continue
      for (const [name, { value, strong }] of values)
        if (value) style.setProperty(name, value, strong)
        else style.removeProperty(name)
      if (!styled && !attributeOf(el, 'style')) dropAttribute(el, 'style')
    }
    worn.clear()
  }
  function put(el: Element, name: StyleName, value: string) {
    const style = styleOf(el)
    if (!style) return
    const own = worn.get(el) ?? { styled: hasAttribute(el, 'style'), values: new Map() }
    worn.set(el, own)
    // A short name such as `gap` stands for several, and each of them has a value of its own.
    const before = new Map<string, { value: string; strong: string }>()
    for (const x of style)
      before.set(x, { value: style.getPropertyValue(x), strong: style.getPropertyPriority(x) })
    style.setProperty(name, value, 'important')
    for (const x of style)
      if (!own.values.has(x) && before.get(x)?.value !== style.getPropertyValue(x))
        own.values.set(x, before.get(x) ?? { value: '', strong: '' })
  }
  return {
    undress,
    /** Answers with the names whose value means nothing. */
    wear(elements: Element[], styles: Styles) {
      undress()
      const wanted = Object.entries(styles) as [StyleName, string][]
      const refused = wanted.filter(([name, value]) => !CSS.supports(name, value)).map(([name]) => name)
      for (const [name, value] of wanted)
        if (!refused.includes(name)) for (const el of elements) put(el, name, value)
      return refused
    }
  }
}
