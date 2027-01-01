/** Runs in a world of its own inside the pages, where their scripts cannot reach it. */
export const WORLD_ID = 999

export const INSPECT_START = `(() => {
  const g = window
  if (typeof g.__shikakiInspectStop === 'function') g.__shikakiInspectStop('replaced')
  let done = false
  let resolvePick = () => {}
  g.__shikakiInspectPromise = new Promise((resolve) => {
    resolvePick = resolve
  })
  const root = document.documentElement
  const prevCursor = root ? root.style.cursor : ''
  if (root) root.style.cursor = 'crosshair'
  const box = document.createElement('div')
  box.style.cssText =
    'position:fixed;pointer-events:none;border:2px solid #2f9e6b;background:rgba(47,158,107,0.14);z-index:2147483647;box-sizing:border-box;margin:0;padding:0;display:none;left:0;top:0;width:0;height:0;'
  const label = document.createElement('div')
  label.style.cssText =
    'position:absolute;left:-2px;top:-22px;background:#2f9e6b;color:#ffffff;font:11px/16px ui-monospace,SFMono-Regular,Menlo,monospace;padding:2px 6px;border-radius:3px;white-space:nowrap;max-width:360px;overflow:hidden;text-overflow:ellipsis;pointer-events:none;box-sizing:border-box;margin:0;'
  box.appendChild(label)
  if (root) root.appendChild(box)

  function selectorFor(el) {
    const parts = []
    for (let n = el; n && parts.length < 6; n = n.parentElement) {
      const id = n.id ? '#' + CSS.escape(n.id) : ''
      const cls = id
        ? ''
        : Array.from(n.classList)
            .slice(0, 2)
            .map((c) => '.' + CSS.escape(c))
            .join('')
      parts.unshift(n.tagName.toLowerCase() + id + cls)
      if (n.id) break
    }
    return parts.join(' > ')
  }

  let hovered = null
  function highlight(el) {
    if (!el || el === box || el === label || !(el instanceof Element)) {
      box.style.display = 'none'
      hovered = null
      return
    }
    hovered = el
    const r = el.getBoundingClientRect()
    if (r.width <= 0 && r.height <= 0) {
      box.style.display = 'none'
      return
    }
    box.style.display = 'block'
    box.style.left = r.left + 'px'
    box.style.top = r.top + 'px'
    box.style.width = r.width + 'px'
    box.style.height = r.height + 'px'
    label.textContent = selectorFor(el)
    label.style.top = r.top < 24 ? '2px' : '-22px'
  }

  function targetAt(e) {
    if (e.target instanceof Element && e.target !== box && e.target !== label) return e.target
    const fromPoint =
      typeof e.clientX === 'number' && typeof e.clientY === 'number'
        ? document.elementFromPoint(e.clientX, e.clientY)
        : null
    return fromPoint && fromPoint !== box && fromPoint !== label ? fromPoint : null
  }

  function onMove(e) {
    highlight(targetAt(e))
  }

  function onScroll() {
    if (hovered) highlight(hovered)
  }

  function blockMouse(e) {
    if (!e.isTrusted) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }

  function cleanup() {
    window.removeEventListener('mousemove', onMove, true)
    window.removeEventListener('pointermove', onMove, true)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', onScroll, true)
    window.removeEventListener('mousedown', blockMouse, true)
    window.removeEventListener('mouseup', blockMouse, true)
    window.removeEventListener('pointerdown', blockMouse, true)
    window.removeEventListener('pointerup', blockMouse, true)
    window.removeEventListener('auxclick', blockMouse, true)
    window.removeEventListener('contextmenu', blockMouse, true)
    window.removeEventListener('click', onClick, true)
    window.removeEventListener('keydown', onKey, true)
    if (root) root.style.cursor = prevCursor
    box.style.display = 'none'
    void box.offsetWidth
    box.remove()
    delete g.__shikakiInspectStop
  }

  function finish(result, waitPaint) {
    if (done) return
    done = true
    cleanup()
    if (waitPaint) {
      let settled = false
      const send = () => {
        if (settled) return
        settled = true
        resolvePick(result)
      }
      requestAnimationFrame(() => requestAnimationFrame(send))
      setTimeout(send, 80)
    } else {
      resolvePick(result)
    }
  }

  function onClick(e) {
    if (!e.isTrusted) return
    e.preventDefault()
    e.stopImmediatePropagation()
    const el = targetAt(e)
    if (!el) return finish({ kind: 'cancel' }, false)
    const sel = selectorFor(el)
    const text = (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 240)
    finish({ kind: 'pick', value: text ? sel + ' ' + text : sel }, true)
  }

  function onKey(e) {
    if (!e.isTrusted || e.key !== 'Escape') return
    e.preventDefault()
    e.stopImmediatePropagation()
    finish({ kind: 'cancel' }, false)
  }

  g.__shikakiInspectStop = (reason) => finish({ kind: reason || 'cancel' }, false)
  window.addEventListener('mousemove', onMove, true)
  window.addEventListener('pointermove', onMove, true)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', onScroll, true)
  window.addEventListener('mousedown', blockMouse, true)
  window.addEventListener('mouseup', blockMouse, true)
  window.addEventListener('pointerdown', blockMouse, true)
  window.addEventListener('pointerup', blockMouse, true)
  window.addEventListener('auxclick', blockMouse, true)
  window.addEventListener('contextmenu', blockMouse, true)
  window.addEventListener('click', onClick, true)
  window.addEventListener('keydown', onKey, true)
  return true
})()`

export const INSPECT_STOP = `(() => {
  if (typeof window.__shikakiInspectStop === 'function') window.__shikakiInspectStop('disabled')
  return true
})()`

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
