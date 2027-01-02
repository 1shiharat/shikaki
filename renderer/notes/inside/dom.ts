/*
 * A form answers with its fields, and a document with its pictures, when something is asked by a name that one of
 * them has: `<input name="children">` hides the children of its form, and `<img name="title">` the title. So
 * whatever belongs to the page is only asked through the prototypes, which are this world's own.
 */
type Getter<T, K extends keyof T> = (of: T) => T[K]
function getter<T, K extends keyof T & string>(prototype: T, name: K): Getter<T, K> {
  for (let at: unknown = prototype; at; at = Object.getPrototypeOf(at)) {
    const found = Object.getOwnPropertyDescriptor(at, name)
    if (found?.get) return (of) => found.get!.call(of) as T[K]
  }
  throw Error(name)
}
type Method<T, K extends keyof T> = T[K] extends (...rest: infer A) => infer R
  ? (of: T, ...rest: A) => R
  : never
const method = <T, K extends keyof T & string>(prototype: T, name: K) => {
  const found = prototype[name] as (...rest: unknown[]) => unknown
  return ((of: T, ...rest: unknown[]) => found.apply(of, rest)) as Method<T, K>
}
const el = Element.prototype
export const idOf = getter(el, 'id')
export const classesOf = getter(el, 'classList')
export const attributesIn = getter(el, 'attributes')
export const childrenOf = getter(el, 'children')
export const parentOf = getter(el as Node, 'parentElement')
export const nodesOf = getter(el as Node, 'childNodes')
export const inPage = getter(el as Node, 'isConnected')
const contentOf = getter(el as Node, 'textContent')
const innerOf = getter(HTMLElement.prototype, 'innerText')
const styleHtml = getter(HTMLElement.prototype, 'style')
const styleSvg = getter(SVGElement.prototype, 'style')
const tagIn = getter(el, 'tagName')
export const attributeOf = method(el, 'getAttribute')
export const hasAttribute = method(el, 'hasAttribute')
export const dropAttribute = method(el, 'removeAttribute')
export const matches = method(el, 'matches')
export const rectOf = method(el, 'getBoundingClientRect')
export const scrollTo = method(el, 'scrollIntoView')
const closest = method(el, 'closest')
const checkVisibility = method(el, 'checkVisibility')
export const tagOf = (of: Element) => tagIn(of).toLowerCase()
export const around = (of: Element, selector: string) => closest(of, selector) as Element | null
export const textOf = (of: Element) => (of instanceof HTMLElement ? innerOf(of) : contentOf(of)) ?? ''
export const styleOf = (of: Element) =>
  of instanceof HTMLElement ? styleHtml(of) : of instanceof SVGElement ? styleSvg(of) : undefined
export function visible(of: Element) {
  const { width, height } = rectOf(of)
  return width > 0 && height > 0 && checkVisibility(of, { opacityProperty: true, visibilityProperty: true })
}

const page = Document.prototype
const title = getter(page, 'title')
const kind = getter(page, 'contentType')
const rootElement = getter(page, 'documentElement')
const query = method(page, 'querySelector')
const queryAll = method(page, 'querySelectorAll')
const fromPoint = method(page as DocumentOrShadowRoot, 'elementsFromPoint')
const create = method(page, 'createElement') as (self: Document, tag: string) => HTMLElement
const createDrawn = method(page, 'createElementNS')
export const titleOf = () => title(document)
export const kindOfPage = () => kind(document)
export const root = () => rootElement(document)
export const find = (selector: string) => query(document, selector) as Element | null
export const findAll = (selector: string) => queryAll(document, selector) as NodeListOf<Element>
export const elementsAt = (x: number, y: number) => fromPoint(document, x, y)
export const make = <K extends keyof HTMLElementTagNameMap>(tag: K) =>
  create(document, tag) as HTMLElementTagNameMap[K]
export const makeDrawn = (tag: 'svg' | 'path') =>
  createDrawn(document, 'http://www.w3.org/2000/svg', tag) as SVGElement
