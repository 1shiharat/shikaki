/** Runs in a world of its own inside the pages, where their scripts cannot reach it. */
export const WORLD_ID = 999

/** Tells where people scroll to, one position at a time, and goes where another frame went. */
export const SCROLL_START = `(() => {
  if (window.__shikakiScroll) return true
  let put = null
  let moved = null
  let waiting = null
  const pathOf = (el) => {
    const path = []
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      if (!n.parentElement || path.length > 60) return null
      path.unshift(Array.prototype.indexOf.call(n.parentElement.children, n))
    }
    return path
  }
  const boxOf = (path) => {
    if (!path) return document.scrollingElement
    let el = document.documentElement
    for (const i of path) el = el && el.children[i]
    return el || null
  }
  const tell = () => {
    if (!waiting || !moved) return
    const go = waiting
    const { path } = moved
    waiting = moved = null
    const el = boxOf(path)
    if (!el) return go(null)
    const x = el.scrollWidth - el.clientWidth
    const y = el.scrollHeight - el.clientHeight
    go({ path, x: x > 0 ? el.scrollLeft / x : 0, y: y > 0 ? el.scrollTop / y : 0 })
  }
  document.addEventListener(
    'scroll',
    (e) => {
      const own = e.target === document || e.target === document.scrollingElement
      const el = own ? document.scrollingElement : e.target
      // The echo of a position that came from another frame.
      if (put && put.el === el && Math.abs(el.scrollLeft - put.x) < 2 && Math.abs(el.scrollTop - put.y) < 2)
        return
      put = null
      const path = own ? null : e.target instanceof Element ? pathOf(e.target) : undefined
      if (path === undefined || (!own && !path)) return
      moved = { path }
      tell()
    },
    { capture: true, passive: true }
  )
  window.__shikakiScroll = {
    next: () =>
      new Promise((ok) => {
        waiting = ok
        tell()
      }),
    to: (at) => {
      const el = boxOf(at.path)
      if (!el) return
      el.scrollTo({
        left: at.x * (el.scrollWidth - el.clientWidth),
        top: at.y * (el.scrollHeight - el.clientHeight),
        behavior: 'instant'
      })
      put = { el, x: el.scrollLeft, y: el.scrollTop }
    }
  }
  return true
})()`

/** Whether something the person wrote would be lost. Asked only of pages in which they have typed. */
export const WRITTEN = `[...document.querySelectorAll('input,textarea,[contenteditable]')].some((el) =>
  el.isContentEditable
    ? !!el.textContent.trim()
    : !/^(?:hidden|button|submit|reset|checkbox|radio|range|color|file|image)$/.test(el.type) && !!el.value)`
/** The words of a page the way they are read, without its navigation where it says what its text is. */
export const WORDS = `(() => {
  const main = [...document.querySelectorAll('article, main, [role=main]')].filter((x) => x.innerText?.trim())
  const chosen = main.length === 1 ? main[0] : document.querySelector('main, [role=main]')
  const text = (chosen?.innerText?.trim().length > 200 ? chosen : document.body)?.innerText ?? ''
  return text.replace(/[ \\t]+\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim().slice(0, 200000)
})()`
