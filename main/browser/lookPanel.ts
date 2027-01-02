import { WebContentsView } from 'electron'
import path from 'node:path'
import type { LookCommand } from '../../core/looks/edits'
import type { LookAt } from '../../shared/browser'
import type { Events } from '../../shared/model'
import { panelAsk, panelParts, type PanelAsk, type PanelNews, type PanelPart } from '../../shared/looks'
import { clampBounds, type Rect } from './bounds'

const html = path.join(__dirname, '../../panel.html')
export type PanelHelp = {
  act: (command: LookCommand) => Promise<void>
  /** What is changed now is in the conversation. */
  attached: () => void
  events: Events
  /** Pictures of the project, for something else to show. */
  files: (sid: number, q: string) => Promise<unknown>
  image: (sid: number, file: string) => Promise<unknown>
}
/**
 * The panel lies over the page as a view of its own. Drawn into the page, its fields would be within reach of
 * the scripts there: they see every key, and what has the cursor. It is only as large as what is seen of it,
 * so that everything beside it still reaches the page.
 */
export function lookPanel(
  win: Electron.BrowserWindow,
  /** The page below it. */
  wc: Electron.WebContents,
  at: LookAt,
  paper: string | undefined,
  help: PanelHelp
) {
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, '../../preload/looks.js')
    }
  })
  const views = new Map<PanelPart, WebContentsView>([['panel', view]])
  const spots = new Map<PanelPart, Rect>()
  const own = view.webContents
  let shown = false
  let gone = false
  let held: PanelNews = { paper }
  /** Nothing can wait in its fields before it is there. */
  let ready = false
  const waiting = new Set<() => void>()
  const settled = () => {
    for (const x of waiting) x()
    waiting.clear()
  }
  let page: WebContentsView | undefined
  /** The view of the page. A file gets its place only after its panel was made. */
  function below() {
    if (page || win.isDestroyed() || wc.isDestroyed()) return page
    page = (win.contentView.children as WebContentsView[]).find((x) => x.webContents === wc)
    page?.on('bounds-changed', resized)
    return page
  }
  const zoom = () => win.webContents.getZoomFactor()
  const tell = (news: PanelNews) => {
    held = { ...held, ...news, left: undefined, settle: undefined }
    if (!own.isDestroyed()) own.send('looks', news)
  }
  const size = () => {
    const bounds = wc.isDestroyed() ? undefined : below()?.getBounds()
    return bounds && { width: Math.floor(bounds.width / zoom()), height: Math.floor(bounds.height / zoom()) }
  }
  const resized = () => {
    tell({ page: size() })
    place()
  }
  function place() {
    if (gone || win.isDestroyed()) return
    const page = wc.isDestroyed() ? undefined : below()
    const bounds = page?.getBounds()
    const { children } = win.contentView
    for (const part of panelParts) {
      const one = views.get(part)
      if (!one || one.webContents?.isDestroyed()) continue
      const spot = spots.get(part)
      const rect = bounds && spot && clampBounds(spot, bounds, zoom())
      if (!page || !bounds || !rect || !shown || !page.getVisible()) {
        one.setVisible(false)
        continue
      }
      // It is as large as the app around it.
      if (one.webContents.getZoomFactor() !== zoom()) one.webContents.setZoomFactor(zoom())
      one.setBounds({ ...rect, x: bounds.x + rect.x, y: bounds.y + rect.y })
      // Whatever was put in front of the page since then belongs below it.
      if (children.indexOf(one) < children.indexOf(page)) win.contentView.addChildView(one)
      one.setVisible(true)
    }
  }
  function tame(contents: Electron.WebContents) {
    contents.on('will-navigate', (event) => event.preventDefault())
    // The keys of the app work here as well, except for those that belong to fields.
    contents.on('before-input-event', (event, { type, key, control, meta, alt, shift }) => {
      const main = process.platform === 'darwin' ? meta && !control : control && !meta
      if (type !== 'keyDown' || !main || alt || key.length > 1 || /^[acvxyzs]$/i.test(key)) return
      event.preventDefault()
      win.webContents.focus()
      const app = at.page === undefined || !/^[tw]$/i.test(key)
      help.events('pageKey', { sid: at.sid, page: at.page ?? 0, key: key.toLowerCase(), shift, app })
    })
  }
  tame(own)
  own.setWindowOpenHandler(({ url, frameName }) => {
    const part = panelParts.find((x) => frameName.startsWith(x + '-'))
    if (url !== 'about:blank' || !part) return { action: 'deny' }
    return {
      action: 'allow',
      createWindow: (
        options: Electron.BrowserWindowConstructorOptions & { webContents?: Electron.WebContents }
      ) => {
        const child = new WebContentsView({ webContents: options.webContents })
        child.setBackgroundColor('#00000000')
        child.setVisible(false)
        views.set(part, child)
        win.contentView.addChildView(child)
        tame(child.webContents)
        child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
        child.webContents.once('destroyed', () => {
          if (views.get(part) !== child) return
          views.delete(part)
          spots.delete(part)
          if (!win.isDestroyed()) win.contentView.removeChildView(child)
        })
        return child.webContents
      }
    }
  })
  async function answer(ask: PanelAsk) {
    switch (ask.ask) {
      case 'ready':
        ready = true
        return tell({ ...held, page: size() })
      case 'look':
        return help.act(ask.command)
      case 'place': {
        const before = spots.get(ask.part)
        if (ask.spot) spots.set(ask.part, ask.spot)
        else spots.delete(ask.part)
        place()
        if (!before && ask.spot && ask.front && shown) views.get(ask.part)?.webContents.focus()
        return
      }
      case 'page':
        return wc.isDestroyed() ? undefined : wc.focus()
      case 'files':
        return help.files(at.sid, ask.q)
      case 'image':
        return help.image(at.sid, ask.file)
      case 'attach':
        help.events('looksSaid', { ...at, say: 'attach', text: ask.text })
        return help.attached()
      case 'settled':
        return settled()
      case 'leave':
      case 'save':
        return help.events('looksSaid', { ...at, say: ask.ask })
    }
  }
  own.ipc.handle('looks', (event, value: unknown) => {
    if (event.senderFrame !== own.mainFrame) throw Error('Sender')
    return answer(panelAsk.parse(value))
  })
  const left = () => tell({ left: true })
  wc.on('focus', left)
  own.on('render-process-gone', () => {
    ready = false
    settled()
  })
  own.once('destroyed', settled)
  view.setBackgroundColor('#00000000')
  view.setVisible(false)
  win.contentView.addChildView(view)
  void own.loadFile(html).catch(() => undefined)
  return {
    at,
    tell,
    /** A page that is hidden takes along what lies over it. */
    show(on: boolean) {
      if (on !== shown) {
        shown = on
        if (on) tell({ page: size() })
      } else if (on && !held.page) tell({ page: size() })
      place()
    },
    focus: () => own.focus(),
    /** Waits until whatever was typed in its fields has reached the page. */
    settle() {
      if (gone || !ready || own.isDestroyed()) return Promise.resolve()
      return new Promise<void>((ok) => {
        waiting.add(ok)
        tell({ settle: true })
      })
    },
    /** What it looks like, for the time something of the app has to lie over the page. */
    async pictures() {
      const list = panelParts.flatMap((part) => {
        const one = views.get(part)
        const spot = spots.get(part)
        return one && spot && !one.webContents?.isDestroyed() ? [{ one, spot }] : []
      })
      return Promise.all(
        list.map(async ({ one, spot }) => {
          const image = await one.webContents
            .capturePage(undefined, { stayHidden: true })
            .catch(() => undefined)
          return { ...spot, src: image && !image.isEmpty() ? image.toDataURL() : '' }
        })
      )
    },
    drop() {
      if (gone) return
      gone = true
      settled()
      page?.off('bounds-changed', resized)
      if (!wc.isDestroyed()) wc.off('focus', left)
      for (const one of [...views.values()].reverse()) {
        if (!win.isDestroyed()) win.contentView.removeChildView(one)
        if (one.webContents && !one.webContents.isDestroyed())
          one.webContents.close({ waitForBeforeUnload: false })
      }
      views.clear()
    }
  }
}
export type LookPanel = ReturnType<typeof lookPanel>
