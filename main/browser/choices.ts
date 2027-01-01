import { WebContentsView } from 'electron'
import type { SavedLogin } from '../../shared/browser'

const ROW = 46
const EDGE = 6
/** A click this soon was on its way to the page. */
const SETTLE = 250
type Box = { x: number; y: number; width: number; height: number }
/** The look of the window, read from the window itself so that it follows every theme. */
const LOOK = `(() => {
  const root = getComputedStyle(document.documentElement)
  const read = (x) => root.getPropertyValue(x).trim()
  const real = document.createElement('i')
  document.body.append(real)
  const colour = (x) => { real.style.color = 'var(' + x + ')'; return getComputedStyle(real).color }
  const found = { fg: colour('--fg'), sub: colour('--sub'), accent: colour('--accent'), raised: colour('--raised'),
    rule: colour('--rule'), soft: colour('--soft'), font: getComputedStyle(document.body).fontFamily,
    size: parseFloat(getComputedStyle(document.body).fontSize) }
  real.remove()
  return found
})()`
type Look = Record<'fg' | 'sub' | 'accent' | 'raised' | 'rule' | 'soft' | 'font', string> & { size: number }
const plain = (x: string) =>
  x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u202a-\u202e\u2066-\u2069]/g, '')

const drawn = (look: Look, host: string, list: SavedLogin[]) => `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
* { box-sizing: border-box; margin: 0; }
html { overflow: hidden; background: transparent; user-select: none; cursor: default; }
body { height: 100vh; padding: ${EDGE}px; border: 1px solid ${look.rule}; border-radius: 12px; background: ${look.raised};
  color: ${look.fg}; font: ${look.size}px/1.35 ${look.font.replace(/[;{}<>]/g, '')}; animation: in .12s ease-out; }
div { display: grid; grid-template-columns: 28px 1fr; align-items: center; height: ${ROW}px; padding: 0 10px; border-radius: 8px; }
div:hover, div[data-on] { background: ${look.soft}; }
svg { grid-row: span 2; width: 16px; color: ${look.accent}; }
b, small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
b { align-self: end; font-weight: 550; } small { align-self: start; font-size: .82em; color: ${look.sub}; }
@keyframes in { from { opacity: 0; transform: translateY(-3px) } }
@media (prefers-reduced-motion: reduce) { body { animation: none } }
</style>
${list
  .map(
    (x) => `<div role="option"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
 stroke-linecap="round" stroke-linejoin="round"><path d="m15.5 7.5 3 3L22 7l-3-3"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/></svg>
<b>${plain(x.user || '•••')}</b><small>${plain(host)}</small></div>`
  )
  .join('')}`

/**
 * The names to choose from, right below the field. It is a view of its own above the page: the page cannot
 * see it, move it, or lay something over it.
 */
export function choices(win: Electron.BrowserWindow) {
  let view: WebContentsView | undefined
  let now: { list: SavedLogin[]; pick: (login: SavedLogin) => void; at: number; began: number } | undefined
  let turn = 0

  function close() {
    turn++
    const was = !!now
    now = undefined
    if (view && !win.isDestroyed()) win.contentView.removeChildView(view)
    if (view && !view.webContents.isDestroyed()) view.webContents.close()
    view = undefined
    return was
  }
  function take(index: number) {
    const found = now?.list[index]
    const pick = now?.pick
    if (!found || !pick) return
    close()
    pick(found)
  }
  win.on('resize', close)
  win.on('closed', () => {
    turn++
    now = undefined
    view = undefined
  })
  return {
    close,
    get open() {
      return !!now
    },
    async show(field: Box, page: Box, host: string, all: SavedLogin[], pick: (login: SavedLogin) => void) {
      close()
      const mine = ++turn
      const list = all.slice(0, 6)
      const look = (await win.webContents.executeJavaScript(LOOK)) as Look
      if (mine !== turn || win.isDestroyed()) return
      const width = Math.round(Math.max(230, Math.min(360, field.width)))
      const height = list.length * ROW + EDGE * 2 + 2
      const [, room] = win.getContentSize()
      const below = field.y + field.height + 4
      const y = below + height <= room ? below : field.y - height - 4
      const x = Math.max(page.x + 4, Math.min(field.x, page.x + page.width - width - 4))
      view = new WebContentsView({
        webPreferences: {
          partition: 'choices',
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false
        }
      })
      const mineView = view
      const wc = view.webContents
      view.setBackgroundColor('#00000000')
      view.setBorderRadius(12)
      view.setBounds({ x: Math.round(x), y: Math.round(Math.max(4, y)), width, height })
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      wc.on('will-navigate', (e) => e.preventDefault())
      wc.on('before-mouse-event', (event, input) => {
        if (input.type !== 'mouseDown') return
        event.preventDefault()
        if (now && Date.now() - now.began >= SETTLE) take(Math.floor((input.y - EDGE) / ROW))
      })
      await wc.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(drawn(look, host, list)))
      if (mine !== turn || win.isDestroyed()) return
      now = { list, pick, at: -1, began: Date.now() }
      win.contentView.addChildView(mineView)
    },
    /** The arrows are pressed in the page, where the cursor stays. */
    key(key: 'up' | 'down' | 'take') {
      if (!now || !view) return
      if (key === 'take') return now.at < 0 ? undefined : take(now.at)
      const { length } = now.list
      now.at = (now.at + (key === 'down' ? 1 : now.at < 0 ? length : length - 1)) % length
      void view.webContents
        .executeJavaScript(
          `document.querySelectorAll('div').forEach((x, i) => x.toggleAttribute('data-on', i === ${now.at}))`
        )
        .catch(() => undefined)
    }
  }
}
