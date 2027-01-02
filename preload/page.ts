import type { FromSignIn, ToSignIn } from '../shared/signing'
import { ipcRenderer } from 'electron'

/*
 * Watches the fields for signing in, in a world of its own that the page cannot reach. It has to stand alone,
 * because a page that is shut in its sandbox loads no other files. Only what the person really did counts.
 * An event that says it is trusted is not enough for that: a page that moves the cursor or presses its own
 * button causes trusted ones as well. So the browser is also asked whether the person did something just now.
 */
const send = (message: FromSignIn) => ipcRenderer.send('signing', message)
const shown = (el: Element) => {
  const { width, height } = el.getBoundingClientRect()
  return width > 8 && height > 8 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
}
const hint = (el: Element) => (el.getAttribute('autocomplete') ?? '').toLowerCase()
const isInput = (el: unknown): el is HTMLInputElement => el instanceof HTMLInputElement
/** Fields that were for a password once, as many pages can show what was typed. */
const secret = new WeakSet<HTMLInputElement>()
function isPassword(el: unknown): el is HTMLInputElement {
  if (!isInput(el) || /one-time-code|cc-/.test(hint(el))) return false
  if (el.type === 'password') secret.add(el)
  return secret.has(el)
}
const isName = (el: unknown): el is HTMLInputElement =>
  isInput(el) &&
  !secret.has(el) &&
  ['text', 'email', 'tel', ''].includes(el.type) &&
  !/one-time-code|cc-/.test(hint(el))
/** The fields that belong together, in the order of the page. */
function around(el: HTMLInputElement) {
  const root = el.getRootNode() as Document | ShadowRoot
  return el.form
    ? [...el.form.elements].filter(isInput)
    : [...root.querySelectorAll('input')].filter((x) => !x.form)
}
function nameFor(password: HTMLInputElement, all = around(password)) {
  const said = all.find((x) => isName(x) && /\busername\b/.test(hint(x)))
  if (said) return said
  const before = all.slice(0, all.indexOf(password)).filter((x) => isName(x) && shown(x))
  return before.findLast((x) => x.type === 'email' || /email/.test(hint(x))) ?? before.at(-1)
}
/** Also inside of the parts a page is built from. */
function* everyInput(root: Document | ShadowRoot): Generator<HTMLInputElement> {
  for (const el of root.querySelectorAll('*')) {
    if (isInput(el)) yield el
    if (el.shadowRoot) yield* everyInput(el.shadowRoot)
  }
}
const asksNow = () => [...everyInput(document)].some((x) => isPassword(x) && shown(x))
/** A link that goes somewhere else is a way out, not a way in. */
function leads(el: Element) {
  const link = el.closest('a[href]')
  return !!link && !/^(?:#|javascript:|$)/i.test(link.getAttribute('href') ?? '')
}
const target = (e: Event): EventTarget | undefined => e.composedPath()[0]

/** The password field the person used last. */
let last: HTMLInputElement | undefined
let named: HTMLInputElement | undefined
let listing = false
let watching = 0

// ── What was typed ─────────────────────────────────────────────────────────────────────
function entered() {
  if (!navigator.userActivation.isActive) return
  const passwords = last?.isConnected ? around(last).filter((x) => isPassword(x) && x.value) : []
  if (!last || !passwords.length) {
    if (named?.isConnected && named.value) send({ do: 'named', user: named.value.trim().slice(0, 500) })
    return
  }
  // Changing it asks for the old one first, and often for the new one twice.
  const fresh = passwords.filter((x) => /new-password/.test(hint(x)))
  const twice = passwords.findLast((x, i) => passwords.findIndex((y) => y.value === x.value) < i)
  const chosen = fresh[0] ?? twice ?? (passwords.length > 1 ? passwords[1] : passwords[0])
  const password = chosen.value
  if (password.length > 1000) return
  send({
    do: 'entered',
    user: (nameFor(passwords[0])?.value ?? '').trim().slice(0, 500),
    password,
    fresh: !!fresh.length || passwords.length > 1
  })
  watch(last)
}
/** Pages that sign in without loading another one just take the fields away. */
function watch(field: HTMLInputElement) {
  const mine = ++watching
  const began = Date.now()
  let away = 0
  const look = () => {
    if (mine !== watching || Date.now() - began > 20000) return
    away = field.isConnected && shown(field) ? 0 : away + 1
    // Fields that come back with a complaint were only gone while the site was asked.
    if (away >= 4 && !asksNow()) return send({ do: 'left' })
    setTimeout(look, 300)
  }
  setTimeout(look, 300)
}
/** Frames inside of a page are another site, or can be. Nobody signs in there with the help of the app. */
const whole = window === window.top
const on = <K extends keyof WindowEventMap>(name: K, then: (e: WindowEventMap[K]) => void) =>
  whole && window.addEventListener(name, (e) => e.isTrusted && then(e), true)
on('submit', entered)
on('click', (e) => {
  const el = target(e)
  if (!(el instanceof Element)) return
  if (leads(el)) {
    watching++
    return send({ do: 'leaving' })
  }
  // Pressing Enter in a field clicks the button as well, and is heard there.
  if (el.closest('button,a,[role=button],input[type=submit],input[type=button],input[type=image]')) entered()
})

// ── The list of names below a field ────────────────────────────────────────────────────
/** Whether a kept name could go into it. A field for a newsletter is not one. */
function takes(el: EventTarget | undefined): el is HTMLInputElement {
  if (isPassword(el)) return !el.readOnly && !el.disabled && !/new-password/.test(hint(el))
  if (!isName(el) || el.readOnly || el.disabled) return false
  if (/\busername\b/.test(hint(el))) return true
  const password = around(el).find((x) => isPassword(x) && shown(x))
  return !!password && nameFor(password) === el
}
function choose(el: HTMLInputElement) {
  const { x, y, width, height } = el.getBoundingClientRect()
  send({ do: 'choose', at: { x, y, width, height } })
}
function away() {
  if (!listing) return
  listing = false
  send({ do: 'away' })
}
let tabbed = 0
on('pointerdown', (e) => {
  const el = target(e)
  if (takes(el)) setTimeout(() => el.isConnected && choose(el))
  else away()
})
on('focusin', (e) => {
  const el = target(e)
  if (isPassword(el)) last = el
  else if (isName(el)) named = el
  // Pages put the cursor into a field on their own. Only arriving with the keyboard asks for the list.
  if (Date.now() - tabbed < 400 && takes(el)) choose(el)
})
on('input', (e) => {
  const el = target(e)
  if (isPassword(el)) last = el
  else if (isName(el)) named = el
  away()
})
on('keydown', (e) => {
  if (e.isComposing) return
  if (e.key === 'Tab') tabbed = Date.now()
  const el = target(e)
  if (e.key === 'Enter' && !listing && isInput(el)) entered()
  if (!takes(el) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  const key = ({ ArrowDown: 'down', ArrowUp: 'up', Enter: 'take', Escape: 'away' } as const)[e.key]
  if (!key) return
  if (!listing) return key === 'down' && !el.value ? choose(el) : undefined
  e.preventDefault()
  e.stopImmediatePropagation()
  if (key === 'away') away()
  else send({ do: 'key', key })
})
on('focusout', away)
on('blur', away)
on('scroll', away)
on('resize', away)

// ── Filling them in ────────────────────────────────────────────────────────────────────
function put(el: HTMLInputElement, value: string) {
  el.focus()
  // From this world the setter is the one of the browser, also when the page has put its own in front.
  el.value = value
  for (const name of ['input', 'change']) el.dispatchEvent(new Event(name, { bubbles: true, composed: true }))
}
function fill({ user, password }: { user: string; password: string }) {
  const usable = (x: HTMLInputElement) => shown(x) && !x.readOnly && !x.disabled
  const all = [...everyInput(document)].filter(usable)
  const first = document.activeElement?.shadowRoot?.activeElement ?? document.activeElement
  const passwords = all.filter((x) => isPassword(x) && !/new-password/.test(hint(x)))
  const field = passwords.find((x) => x === first || nameFor(x) === first) ?? passwords[0]
  const name = field ? nameFor(field) : all.find((x) => takes(x))
  if (!field && !name) return false
  if (name && user && usable(name)) put(name, user)
  if (field) {
    put(field, password)
    last = field
  }
  return true
}
ipcRenderer.on('signing', (_, message: ToSignIn) => {
  if (!whole) return
  if (message.do === 'list') listing = message.open
  if (message.do === 'look') {
    // Many pages draw their form only after they have loaded.
    const answer = () => setTimeout(() => send({ do: 'seen', asks: asksNow() }), 900)
    if (document.readyState === 'complete') answer()
    else window.addEventListener('load', answer, { once: true })
  }
  if (message.do === 'fill')
    // The page may have become another one since the person chose.
    send({ do: 'filled', token: message.token, ok: location.origin === message.site && fill(message) })
})
