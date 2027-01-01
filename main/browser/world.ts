import type { Control } from '../../shared/browser'

type Spot = { x: number; y: number }
export type Reading = { text: string; from: number; next?: number; lines: number; found?: number }
/**
 * What an agent sees of a page and how it finds the controls in it. This function is sent into the page as
 * text and runs in a world of its own, so it must not use anything from outside of itself.
 */
export function world() {
  const g = globalThis as unknown as { __shikakiPage?: World }
  g.__shikakiPage ??= make()
  return true

  function make(): World {
    const refs = new Map<number, WeakRef<Element>>()
    const numbers = new WeakMap<Element, number>()
    let last = 0
    let mark: { host: HTMLElement; hand: HTMLElement; ring: HTMLElement; at?: Spot } | undefined

    const short = (value: string | null | undefined, room = 120) => {
      const text = (value ?? '').replace(/\s+/g, ' ').trim()
      return text.length > room ? text.slice(0, room - 1) + '…' : text
    }
    /** Words of the page must not look like the marks that stand for its controls. */
    const plain = (text: string) => text.replace(/\[(?=\d)/g, '(')
    const styleOf = (el: Element) => el.ownerDocument.defaultView!.getComputedStyle(el)
    const shown = (el: Element) => {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
      return el.getAttribute('aria-hidden') !== 'true'
    }
    const above = (el: Element): Element | null => {
      const root = el.getRootNode()
      return el.parentElement ?? ('host' in root ? (root as ShadowRoot).host : null)
    }
    const holds = (el: Element, inner: Element | null) => {
      for (let n = inner; n; n = above(n)) if (n === el) return true
      return false
    }

    const roles: Record<string, string> = {
      button: 'button',
      link: 'link',
      checkbox: 'checkbox',
      switch: 'switch',
      radio: 'radio',
      tab: 'tab',
      menuitem: 'menu item',
      menuitemcheckbox: 'menu item',
      menuitemradio: 'menu item',
      option: 'option',
      treeitem: 'item',
      slider: 'slider',
      textbox: 'field',
      searchbox: 'field',
      combobox: 'field',
      spinbutton: 'field'
    }
    function kindOf(el: Element): string {
      const tag = el.localName
      if (tag === 'input') {
        const { type } = el as HTMLInputElement
        if (type === 'hidden') return ''
        if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button'
        return ['checkbox', 'radio', 'file'].includes(type) ? type : 'field'
      }
      if (tag === 'textarea') return 'field'
      if (tag === 'select') return 'choice'
      const role = roles[(el.getAttribute('role') ?? '').split(' ')[0]]
      if (role) return role
      if (tag === 'button' || tag === 'summary') return 'button'
      if (tag === 'a' && el.hasAttribute('href')) return 'link'
      const edits = (x: Element | null) => !!x && 'isContentEditable' in x && !!x.isContentEditable
      if (edits(el) && !edits(el.parentElement)) return 'field'
      return ''
    }
    /** Many pages make buttons out of anything. The pointer tells people so, and here it does as well. */
    function pressable(el: Element) {
      if (styleOf(el).cursor !== 'pointer') return false
      const up = above(el)
      if (!up || styleOf(up).cursor === 'pointer' || el.localName === 'label') return false
      return !el.querySelector('a[href],button,input,select,textarea,[role=button]')
    }
    /** The words of a label, without what stands in the field itself. */
    function wordsOf(label: Element) {
      const copy = label.cloneNode(true) as Element
      for (const inner of copy.querySelectorAll('select,textarea,button,script,style')) inner.remove()
      return copy.textContent
    }
    function nameOf(el: Element): string {
      const said = el.getAttribute('aria-label')
      if (said?.trim()) return short(said)
      const by = (el.getAttribute('aria-labelledby') ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => (el.getRootNode() as Document).getElementById?.(id)?.textContent ?? '')
        .join(' ')
      if (by.trim()) return short(by)
      const field = el as HTMLInputElement
      if (['input', 'textarea', 'select'].includes(el.localName)) {
        const label = [...(field.labels ?? [])].map(wordsOf).join(' ')
        const own = ['button', 'submit', 'reset'].includes(field.type) ? field.value || field.type : ''
        return short(own || label || field.placeholder || field.title || field.alt || field.name)
      }
      const inner = 'innerText' in el ? (el as HTMLElement).innerText : el.textContent
      const image = el.querySelector('img[alt],svg[aria-label],[title]')
      return short(
        inner?.trim() ||
          image?.getAttribute('alt') ||
          image?.getAttribute('aria-label') ||
          el.getAttribute('title') ||
          image?.getAttribute('title') ||
          el.getAttribute('placeholder') ||
          el.getAttribute('data-placeholder')
      )
    }
    const secret = (el: Element) =>
      el.localName === 'input' &&
      ((el as HTMLInputElement).type === 'password' ||
        /password|one-time-code|cc-/.test(el.getAttribute('autocomplete') ?? ''))
    function valueOf(el: Element): string | undefined {
      if (el.localName === 'select')
        return [...(el as HTMLSelectElement).selectedOptions].map((x) => short(x.label)).join(', ')
      if (el.localName === 'input' && (el as HTMLInputElement).type === 'file')
        return [...((el as HTMLInputElement).files ?? [])].map((x) => x.name).join(', ')
      if (el.localName === 'input' || el.localName === 'textarea') return (el as HTMLInputElement).value
      if (kindOf(el) === 'field') return (el as HTMLElement).innerText
    }
    function checked(el: Element) {
      if (el.localName === 'input' && ['checkbox', 'radio'].includes((el as HTMLInputElement).type))
        return (el as HTMLInputElement).checked
      const said = el.getAttribute('aria-checked')
      return said ? said === 'true' : undefined
    }
    const disabled = (el: Element) => el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true'
    function numberOf(el: Element) {
      let ref = numbers.get(el)
      if (!ref) {
        numbers.set(el, (ref = ++last))
        refs.set(ref, new WeakRef(el))
      }
      return ref
    }
    function told(el: Element, kind: string) {
      const more: string[] = []
      const value = ['field', 'choice', 'file'].includes(kind) ? valueOf(el) : undefined
      if (value) more.push(secret(el) ? 'filled' : `= "${plain(short(value))}"`)
      const on = checked(el)
      if (on !== undefined) more.push(on ? 'on' : 'off')
      if (kind === 'choice') {
        const options = [...(el as HTMLSelectElement).options].map((x) => plain(short(x.label, 40)))
        more.push('of ' + options.slice(0, 20).join(' / ') + (options.length > 20 ? ' / …' : ''))
      }
      if (kind === 'link') {
        const url = (el as HTMLAnchorElement).href
        const here = el.ownerDocument.location
        if (/^https?:/.test(url) && url.split('#')[0] !== here.href.split('#')[0])
          more.push('→ ' + short(url.startsWith(here.origin) ? url.slice(here.origin.length) : url, 70))
      }
      if (disabled(el)) more.push('off limits now')
      if ((el as HTMLInputElement).required) more.push('required')
      if (el.getAttribute('aria-invalid') === 'true') more.push('wrong')
      const open = el.getAttribute('aria-expanded')
      if (open) more.push(open === 'true' ? 'open' : 'closed')
      if (el.getAttribute('aria-selected') === 'true' || el.hasAttribute('aria-current')) more.push('current')
      const name = plain(nameOf(el))
      return ` [${[numberOf(el), kind, name && `"${name}"`, ...more].filter(Boolean).join(' ')}] `
    }

    const left = new Set(['script', 'style', 'noscript', 'template', 'head', 'svg', 'canvas', 'object'])
    function read({ from = 0, find = '', room = 12000 }): Reading {
      const lines: string[] = []
      let line = ''
      let steps = 0
      const flush = () => {
        const text = line.replace(/\s+/g, ' ').trim()
        if (text && text !== '-' && !/^#+$/.test(text)) lines.push(text)
        line = ''
      }
      const inner = (el: Element) => {
        const slot = el.localName === 'slot' ? (el as HTMLSlotElement).assignedNodes() : []
        for (const child of slot.length ? slot : (el.shadowRoot ?? el).childNodes) walk(child)
      }
      function walk(node: Node) {
        if (++steps > 50000) return
        if (node.nodeType === 3) return void (line += plain((node as Text).data.replace(/\s+/g, ' ')))
        if (node.nodeType !== 1) return
        const el = node as Element
        const tag = el.localName
        if (left.has(tag) || el === mark?.host) return
        const kind = kindOf(el)
        // The real field for a file is often hidden behind a nicer button.
        if (kind !== 'file' && !shown(el)) return
        // Cells of a row stay on one line.
        const cell = tag === 'td' || tag === 'th'
        const block = !cell && !/^(?:inline|contents)/.test(styleOf(el).display)
        if (block) flush()
        const level = /^h([1-6])$/.exec(tag)
        if (level) line += '#'.repeat(+level[1]) + ' '
        else if (tag === 'li') line += '- '
        if (kind) line += told(el, kind)
        else if (pressable(el)) line += told(el, 'part')
        else if (tag === 'img')
          line += el.getAttribute('alt') ? ` (picture: ${short(plain(nameOf(el)))}) ` : ''
        else if (tag === 'iframe') {
          let body: Element | null | undefined
          try {
            body = (el as HTMLIFrameElement).contentDocument?.body
          } catch {
            body = undefined
          }
          if (body) walk(body)
          else {
            const { src } = el as HTMLIFrameElement
            if (/^https?:/.test(src)) line += ` (a part of ${new URL(src).host}, which cannot be read here) `
          }
        } else inner(el)
        if (cell) line += ' | '
        else if (block || tag === 'br') flush()
      }
      const over = [...document.querySelectorAll('dialog[open],[aria-modal=true]')].filter(shown).at(-1)
      if (over) lines.push('(This lies over the page and has to be answered first.)')
      const body = over ?? document.body
      if (body) walk(body)
      flush()
      const words = find.toLowerCase()
      if (words) {
        const hits = lines.flatMap((x, i) => (x.toLowerCase().includes(words) ? [i] : []))
        const near = [...new Set(hits.flatMap((i) => [i - 1, i, i + 1]))].filter((i) => i >= 0 && lines[i])
        const text = near.map((i) => lines[i]).join('\n')
        return { text: text.slice(0, room), from: 0, lines: lines.length, found: hits.length }
      }
      let size = 0
      let end = from
      while (end < lines.length && (end === from || size + lines[end].length < room))
        size += lines[end++].length + 1
      return {
        text: lines.slice(from, end).join('\n').slice(0, room),
        from,
        lines: lines.length,
        ...(end < lines.length && { next: end })
      }
    }

    function focused() {
      let el = document.activeElement
      for (;;) {
        const inner: Element | null | undefined =
          el?.shadowRoot?.activeElement ??
          (el?.localName === 'iframe' ? (el as HTMLIFrameElement).contentDocument?.activeElement : undefined)
        if (!inner) return el
        el = inner
      }
    }
    function found(ref: number | 'focus') {
      const el = ref === 'focus' ? focused() : refs.get(ref)?.deref()
      return el?.isConnected ? el : undefined
    }
    /** Where frames within the page begin, seen from the whole page. */
    function offset(el: Element): Spot {
      let x = 0
      let y = 0
      for (let win = el.ownerDocument.defaultView; win?.frameElement; win = win.parent as typeof win) {
        const box = win.frameElement.getBoundingClientRect()
        x += box.left + win.frameElement.clientLeft
        y += box.top + win.frameElement.clientTop
      }
      return { x, y }
    }
    function under({ x, y }: Spot, doc: Document) {
      let hit = doc.elementFromPoint(x, y)
      while (hit?.shadowRoot) {
        const inner = hit.shadowRoot.elementFromPoint(x, y)
        if (!inner || inner === hit) break
        hit = inner
      }
      return hit
    }
    function spotOf(el: Element): { at?: Spot; over?: Element | null } {
      const { innerWidth, innerHeight } = el.ownerDocument.defaultView!
      let over: Element | null | undefined
      for (const box of el.getClientRects()) {
        const x = (Math.max(0, box.left) + Math.min(innerWidth, box.right)) / 2
        const y = (Math.max(0, box.top) + Math.min(innerHeight, box.bottom)) / 2
        if (box.width < 1 || box.height < 1 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue
        if (box.right <= 0 || box.bottom <= 0 || box.left >= innerWidth || box.top >= innerHeight) continue
        const hit = under({ x, y }, el.ownerDocument)
        if (holds(el, hit) || (hit?.closest('label') as HTMLLabelElement | null)?.control === el)
          return { at: { x, y } }
        over = hit
      }
      return { over }
    }
    /** A search only looks something up, so nobody has to agree to it. */
    function searches(form: HTMLFormElement) {
      if (form.getAttribute('role') === 'search' || form.closest('[role=search],search')) return true
      const fields = [...form.elements].filter((x) => kindOf(x) === 'field') as HTMLInputElement[]
      return (
        fields.length === 1 &&
        (fields[0].type === 'search' || /^(?:q|s|query|search|keywords?)$/i.test(fields[0].name))
      )
    }
    function control(ref: number | 'focus'): (Control & { at?: Spot }) | undefined {
      const el = found(ref)
      if (!el) return
      let { at, over } = spotOf(el)
      if (!at) {
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
        ;({ at, over } = spotOf(el))
      }
      const kind = kindOf(el) || 'part'
      const form = ((el as HTMLInputElement).form ?? el.closest('form')) as HTMLFormElement | null
      const { type } = el as HTMLButtonElement
      const search = !!form && searches(form)
      const url = kind === 'link' ? (el as HTMLAnchorElement).href : ''
      const shift = offset(el)
      return {
        ref: numberOf(el),
        kind,
        name: nameOf(el),
        submits: !!form && !search && kind === 'button' && ['submit', 'image'].includes(type),
        search,
        writes: kind === 'field',
        secret: secret(el),
        disabled: disabled(el),
        ...(url && /^https?:/.test(url) && { href: url }),
        ...(over && { covered: nameOf(over) || over.localName }),
        ...(at && { at: { x: at.x + shift.x, y: at.y + shift.y } })
      }
    }

    function change(el: Element) {
      for (const name of ['input', 'change'])
        el.dispatchEvent(new Event(name, { bubbles: true, composed: true }))
    }
    /** Puts a value where it can be put, or makes the field ready to be typed into. */
    function fill(
      ref: number,
      value: string
    ): { how: 'done' | 'type' | 'press' | 'file' } | { trouble: string } {
      const el = found(ref)
      if (!el) return { trouble: 'gone' }
      if (disabled(el) || (el as HTMLInputElement).readOnly) return { trouble: 'It cannot be changed now.' }
      const kind = kindOf(el)
      if (kind === 'file') return { how: 'file' }
      const on = checked(el)
      if (on !== undefined) {
        const wanted = /^(?:on|true|yes|1|checked)$/i.test(value.trim())
        return { how: wanted === on ? 'done' : 'press' }
      }
      if (el.localName === 'select') {
        const list = [...(el as HTMLSelectElement).options]
        const same = (x: string) => x.trim().toLowerCase() === value.trim().toLowerCase()
        const option = list.find((x) => same(x.label) || same(x.value) || same(x.text))
        if (!option || option.disabled)
          return {
            trouble:
              'Choose one of: ' +
              list
                .map((x) => short(x.label, 40))
                .slice(0, 60)
                .join(' / ')
          }
        option.selected = true
        change(el)
        return { how: 'done' }
      }
      if (kind !== 'field') return { trouble: 'Nothing can be written there. Press it instead.' }
      ;(el as HTMLElement).focus()
      if (el.localName === 'input') {
        const input = el as HTMLInputElement
        if (['date', 'time', 'month', 'week', 'datetime-local', 'color', 'range'].includes(input.type)) {
          const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
          own?.set?.call(input, value)
          if (input.value !== value) return { trouble: `It takes a value the way ${input.type} fields do.` }
          change(el)
          return { how: 'done' }
        }
        input.select()
      } else if (el.localName === 'textarea') (el as HTMLTextAreaElement).select()
      else el.ownerDocument.getSelection()?.selectAllChildren(el)
      return { how: 'type' }
    }

    /** Shows the person where the agent is. Pages cannot reach into it, and it never takes a click. */
    function point(at?: Spot & { press?: boolean }) {
      if (!at) return void (mark && (mark.host.style.display = 'none'))
      if (!mark?.host.isConnected) {
        const host = document.createElement('div')
        const root = host.attachShadow({ mode: 'closed' })
        const part = (css: string) => {
          const el = document.createElement('div')
          el.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;' + css
          root.append(el)
          return el
        }
        const ring = part(
          'width:44px;height:44px;margin:-22px;border-radius:50%;opacity:0;border:2px solid #2f9e6b;background:rgb(47 158 107/.16);box-sizing:border-box;'
        )
        const hand = part('width:26px;height:26px;filter:drop-shadow(0 2px 4px rgb(0 0 0/.35));')
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        svg.setAttribute('viewBox', '0 0 26 26')
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        path.setAttribute('d', 'M3 2.5 21.5 11l-7.8 2.6L10.6 21.5z')
        for (const [key, value] of Object.entries({
          fill: '#2f9e6b',
          stroke: '#fff',
          'stroke-width': '2',
          'stroke-linejoin': 'round'
        }))
          path.setAttribute(key, value)
        svg.append(path)
        hand.append(svg)
        host.style.cssText =
          'all:initial;position:fixed;inset:0;margin:0;padding:0;border:0;background:none;width:auto;height:auto;overflow:visible;pointer-events:none;z-index:2147483647;'
        host.setAttribute('aria-hidden', 'true')
        host.popover = 'manual'
        ;(document.body ?? document.documentElement).append(host)
        mark = { host, hand, ring }
      }
      const { host, hand, ring } = mark
      host.style.display = 'block'
      // Above everything, also above a dialog of the page that opened later.
      if (host.matches(':popover-open')) host.hidePopover()
      host.showPopover()
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
      const to = `translate(${at.x - 3}px, ${at.y - 2}px)`
      const before = mark.at
      if (before && !calm)
        hand.animate([{ transform: `translate(${before.x - 3}px, ${before.y - 2}px)` }, { transform: to }], {
          duration: 220,
          easing: 'cubic-bezier(.2,.8,.2,1)'
        })
      hand.style.transform = to
      mark.at = { x: at.x, y: at.y }
      if (at.press)
        ring.animate(
          [
            { transform: `translate(${at.x}px, ${at.y}px) scale(.3)`, opacity: 1 },
            { transform: `translate(${at.x}px, ${at.y}px) scale(1.1)`, opacity: 0 }
          ],
          { duration: calm ? 1 : 520, delay: before && !calm ? 160 : 0, easing: 'ease-out' }
        )
    }

    return {
      read,
      control,
      fill,
      point,
      value: (ref: number) => {
        const el = found(ref)
        return el && (secret(el) ? '' : short(valueOf(el), 300))
      },
      says: (text: string) => (document.body?.innerText ?? '').toLowerCase().includes(text.toLowerCase()),
      scroll: (ref: number | undefined, by: 'up' | 'down' | 'top' | 'bottom' | 'here') => {
        const el = ref === undefined ? undefined : found(ref)
        if (ref !== undefined && !el) return false
        if (by === 'here') {
          el?.scrollIntoView({ block: 'start', behavior: 'instant' })
          return true
        }
        let box: Element | null | undefined = el
        while (box && box.scrollHeight <= box.clientHeight + 4) box = above(box)
        box ??= document.scrollingElement
        const page = (box?.clientHeight ?? 0) * 0.85
        const y = { up: -page, down: page, top: -1e7, bottom: 1e7 }[by]
        box?.scrollBy({ top: y, behavior: 'instant' })
        return true
      },
      seen: () => {
        const box = document.scrollingElement
        return box
          ? {
              top: Math.round(box.scrollTop),
              all: box.scrollHeight,
              view: box.clientHeight,
              width: innerWidth
            }
          : undefined
      },
      area: (ref: number) => {
        const el = found(ref)
        if (!el) return
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
        const box = el.getBoundingClientRect()
        const shift = offset(el)
        return { x: box.left + shift.x, y: box.top + shift.y, width: box.width, height: box.height }
      },
      element: (ref: number) => found(ref)
    }
  }
}
export type World = {
  read: (how: { from?: number; find?: string; room?: number }) => Reading
  control: (ref: number | 'focus') => (Control & { at?: Spot }) | undefined
  fill: (ref: number, value: string) => { how: 'done' | 'type' | 'press' | 'file' } | { trouble: string }
  point: (at?: Spot & { press?: boolean }) => void
  value: (ref: number) => string | undefined
  says: (text: string) => boolean
  scroll: (ref: number | undefined, by: 'up' | 'down' | 'top' | 'bottom' | 'here') => boolean
  seen: () => { top: number; all: number; view: number; width: number } | undefined
  area: (ref: number) => { x: number; y: number; width: number; height: number } | undefined
  element: (ref: number) => Element | undefined
}

/**
 * While the agent acts, the page gets an answer to its own questions at once. The boxes of the system would
 * otherwise wait for somebody who may not be there, and nothing in the page would go on until then.
 */
export function answering(agree: boolean, words: string | null) {
  const w = window as unknown as Record<string, unknown> & {
    __shikakiAsked?: { said: string[]; back: () => void }
  }
  w.__shikakiAsked?.back()
  const said: string[] = []
  const names = ['alert', 'confirm', 'prompt', 'print'] as const
  const kept = names.map((x) => [x, Object.getOwnPropertyDescriptor(window, x)] as const)
  const put = (name: string, value: unknown) =>
    Object.defineProperty(window, name, { value, configurable: true, writable: true, enumerable: true })
  const note = (kind: string, text: unknown) => said.push(kind + ': ' + String(text ?? '').slice(0, 500))
  put('alert', (text: unknown) => void note('It said', text))
  put(
    'confirm',
    (text: unknown) => (note(agree ? 'It asked, and was told yes' : 'It asked, and was told no', text), agree)
  )
  put('prompt', (text: unknown, known?: string) => {
    note(agree ? 'It asked for words' : 'It asked for words, and got none', text)
    return agree ? (words ?? known ?? '') : null
  })
  put('print', () => void note('It wanted to print', ''))
  Object.defineProperty(window, '__shikakiAsked', {
    configurable: true,
    enumerable: false,
    value: {
      said,
      back: () => {
        for (const [name, own] of kept)
          if (own) Object.defineProperty(window, name, own)
          else delete w[name]
        delete w.__shikakiAsked
      }
    }
  })
}
export function answered() {
  const w = window as unknown as { __shikakiAsked?: { said: string[]; back: () => void } }
  const asked = w.__shikakiAsked
  asked?.back()
  return asked?.said ?? []
}
