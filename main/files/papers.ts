import { session, WebContentsView } from 'electron'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { inside } from '../../core/browser/address'
import { paperPage, paperScheme } from '../../core/looks/between'
import { inputs, type Payload } from '../../shared/ipc'
import { clampBounds } from '../browser/bounds'
import type { Lookers } from '../browser/looks'

const kinds: { [extension: string]: string } = {
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf'
}
/**
 * Scripts run, because many files only look like themselves with them. They can load styles, pictures and
 * letters from the web, and cannot fetch, open a socket, a frame, a worker or a form. The address of a picture
 * can still carry something out, so what is served here is limited to what a page is made of.
 */
const rules = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "media-src 'self' data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "webrtc 'block'"
].join('; ')
const headers = (type: string) => ({
  'content-type': type,
  'content-security-policy': rules,
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store'
})
/** Which file an address means, or nothing for those that are nobody's business. */
export function paperFile(pathname: string) {
  let name: string
  try {
    name = decodeURIComponent(pathname).replace(/^\/+/, '')
  } catch {
    return
  }
  const type = kinds[path.posix.extname(name).slice(1).toLowerCase()]
  if (!type || name.split(/[\\/]/).some((x) => !x || x.startsWith('.'))) return
  return { name, type }
}
/** The viewer for documents with pages that Chromium brings along, and what its own page is made of. */
const viewer = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/'
const viewerParts = [viewer, 'chrome://resources/']
const largestPages = 100 * 1024 * 1024
type Paper = {
  id: number
  sid: number
  file: string
  body: string
  /** It has pages, and is shown by the viewer instead of as a page of its own. */
  pages: boolean
  view: WebContentsView
  wide?: number
  placed: number
}
const most = 4
export function papers(options: {
  win: Electron.BrowserWindow
  looks: Lookers
  /** The whole path of a file in the folder of a conversation. Fails for everything outside of it. */
  inFolder: (sid: number, file: string) => Promise<string>
  events: (kind: string, value?: unknown) => void
}) {
  const { win, looks, inFolder, events } = options
  const open = new Map<number, Paper>()
  let stamp = 0
  let ready: Electron.Session | undefined
  let viewing: Electron.Session | undefined
  const none = (status: number) => new Response('', { status, headers: headers('text/plain') })
  const asked = (host: string) => open.get(Number(/^paper-(\d+)$/.exec(host)?.[1]))
  /** Nothing but the document and its viewer can be reached here, so what stands in it cannot call anywhere. */
  function pagesPlace() {
    if (viewing) return viewing
    const profile = session.fromPartition('pages')
    viewing = profile
    profile.setPermissionRequestHandler((_, __, done) => done(false))
    profile.setPermissionCheckHandler(() => false)
    profile.on('will-download', (event, item, wc) => {
      event.preventDefault()
      const paper =
        [...open.values()].find((x) => x.view.webContents === wc) ?? asked(new URL(item.getURL()).hostname)
      if (paper) events('paperSaid', { paper: paper.id, save: true })
    })
    profile.webRequest.onBeforeRequest(({ url }, done) =>
      done({
        cancel:
          !/^(?:data|blob):/.test(url) &&
          ![paperScheme + '://', ...viewerParts].some((x) => url.startsWith(x))
      })
    )
    profile.protocol.handle(paperScheme, async ({ url, method }) => {
      const paper = asked(new URL(url).hostname)
      if (!paper?.pages || method !== 'GET' || new URL(url).pathname !== address(paper).pathname)
        return none(404)
      try {
        const full = await inFolder(paper.sid, paper.file)
        if ((await stat(full)).size > largestPages) return none(413)
        return new Response(new Uint8Array(await readFile(full)), {
          headers: {
            'content-type': 'application/pdf',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff'
          }
        })
      } catch {
        return none(404)
      }
    })
    return profile
  }
  function place() {
    if (ready) return ready
    const profile = session.fromPartition('paper')
    ready = profile
    profile.setPermissionRequestHandler((_, __, done) => done(false))
    profile.setPermissionCheckHandler(() => false)
    profile.on('will-download', (event) => event.preventDefault())
    profile.webRequest.onBeforeRequest(({ url }, done) => {
      const at = URL.parse(url)
      const own = at?.protocol === paperScheme + ':' || /^(?:data|blob|devtools):/i.test(url)
      // Other devices and servers on this computer are out of reach, whatever a script asks for.
      done({ cancel: !own && !(at?.protocol === 'https:' && !inside(at.hostname)) })
    })
    profile.protocol.handle(paperScheme, async ({ url, method }) => {
      const at = new URL(url)
      const paper = asked(at.hostname)
      if (!paper || method !== 'GET') return none(404)
      if (at.pathname === address(paper).pathname)
        return new Response(paper.body, { headers: headers('text/html; charset=utf-8') })
      const wanted = paperFile(at.pathname)
      if (!wanted || !paper.file) return none(404)
      try {
        const full = await inFolder(paper.sid, wanted.name)
        // The name can lead somewhere else than it says.
        if (!paperFile('/' + encodeURIComponent(path.basename(full)))) return none(404)
        if ((await stat(full)).size > 3e7) return none(413)
        return new Response(new Uint8Array(await readFile(full)), { headers: headers(wanted.type) })
      } catch {
        return none(404)
      }
    })
    return profile
  }
  const address = ({ id, file }: Paper) => new URL(paperPage(id, file))
  function drop(paper: Paper) {
    if (open.get(paper.id) !== paper) return
    open.delete(paper.id)
    if (paper.pages) events('paperSaid', { paper: paper.id, gone: true })
    const { webContents: wc } = paper.view
    looks.end(wc)
    if (!win.isDestroyed()) win.contentView.removeChildView(paper.view)
    if (!wc.isDestroyed()) wc.close({ waitForBeforeUnload: false })
  }
  function create(
    { paper: id, sid, file, body = '' }: Omit<Payload<'openPaper'>, 'body' | 'round'> & { body?: string },
    pages = false
  ): Paper {
    const view = new WebContentsView({
      webPreferences: {
        session: pages ? pagesPlace() : place(),
        plugins: pages,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        safeDialogs: true,
        disableDialogs: true
      }
    })
    view.setVisible(false)
    const paper: Paper = { id, sid, file, body, pages, view, placed: ++stamp }
    open.set(id, paper)
    win.contentView.addChildView(view)
    const { webContents: wc } = view
    wc.setAudioMuted(true)
    /** A link in a document leads to the browser of the app, and only when a person is there to press it. */
    const follow = (url: string) => {
      if (pages && /^https?:/i.test(url) && wc.isFocused()) events('paperSaid', { paper: id, url })
    }
    wc.setWindowOpenHandler(({ url }) => {
      follow(url)
      return { action: 'deny' }
    })
    // It stays the file it is. The app itself loads it, which does not ask here.
    for (const name of ['will-navigate', 'will-frame-navigate', 'will-redirect'] as const)
      wc.on(name as 'will-frame-navigate', (event) => {
        // The viewer consists of frames of its own.
        if (pages && !event.isMainFrame && [viewer, address(paper).href].some((x) => event.url.startsWith(x)))
          return
        event.preventDefault()
        if (name === 'will-navigate') follow(event.url)
      })
    wc.on('render-process-gone', () => drop(paper))
    wc.on('did-finish-load', () => resize(paper))
    for (const old of [...open.values()].sort((a, b) => a.placed - b.placed))
      if (open.size > most && old !== paper) drop(old)
    return paper
  }
  function resize({ view, wide, pages }: Paper) {
    if (pages) return
    const { webContents: wc } = view
    if (wc.isDestroyed() || !wc.getURL()) return
    const { width, height } = view.getBounds()
    if (!width || !height) return
    if (!wide || wide === width) return wc.disableDeviceEmulation()
    const scale = width / wide
    const size = { width: wide, height: Math.round(height / scale) }
    wc.enableDeviceEmulation({
      screenPosition: 'desktop',
      screenSize: size,
      viewSize: size,
      viewPosition: { x: 0, y: 0 },
      deviceScaleFactor: 0,
      scale
    })
  }
  const shotOf = async ({ view }: Paper) => {
    const image = await view.webContents.capturePage(undefined, { stayHidden: true })
    return image.isEmpty() ? '' : 'data:image/jpeg;base64,' + image.toJPEG(80).toString('base64')
  }
  win.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) for (const paper of open.values()) drop(paper)
  })
  win.on('closed', () => {
    for (const paper of open.values()) drop(paper)
  })
  return {
    look: (id: number) => open.get(id)?.view.webContents,
    actions: {
      openPaper: [
        inputs.openPaper,
        async (p: Payload<'openPaper'>) => {
          const known = open.get(p.paper)
          if (known && (known.sid !== p.sid || known.file !== p.file || known.pages)) throw Error('Paper')
          const paper = known ?? create(p)
          paper.body = p.body
          const { webContents: wc } = paper.view
          const spot = known && (await wc.executeJavaScript('[scrollX, scrollY]').catch(() => undefined))
          // Whatever was still being done there belongs to what it showed until now.
          if (known) await looks.settle(wc)
          looks.end(wc, false)
          await wc.loadURL(address(paper).href)
          if (open.get(p.paper) !== paper) return false
          if (Array.isArray(spot) && spot.every(Number.isFinite))
            await wc.executeJavaScript(`scrollTo(${spot.join()})`).catch(() => undefined)
          return looks.begin(wc, { sid: p.sid, paper: p.paper, round: p.round }, undefined, p.file)
        }
      ] as const,
      openPages: [
        inputs.openPages,
        async (p: Payload<'openPages'>) => {
          const full = await inFolder(p.sid, p.file)
          if ((await stat(full)).size > largestPages) throw Error('Too large')
          const known = open.get(p.paper)
          if (known && (known.sid !== p.sid || known.file !== p.file || !known.pages)) throw Error('Paper')
          const paper = known ?? create(p, true)
          await paper.view.webContents.loadURL(address(paper).href)
          return open.get(p.paper) === paper
        }
      ] as const,
      placePaper: [
        inputs.placePaper,
        ({ paper: id, spot }: Payload<'placePaper'>) => {
          const paper = open.get(id)
          if (!paper || win.isDestroyed()) return
          const [width, height] = win.getContentSize()
          const at = spot && clampBounds(spot, { width, height }, win.webContents.getZoomFactor())
          if (!at) return paper.view.setVisible(false)
          paper.wide = spot.wide
          paper.placed = ++stamp
          paper.view.setBounds(at)
          resize(paper)
          paper.view.setVisible(true)
        }
      ] as const,
      freezePaper: [
        inputs.freezePaper,
        (p: Payload<'freezePaper'>) => {
          const paper = open.get(p.paper)
          return paper ? shotOf(paper) : ''
        }
      ] as const,
      closePaper: [
        inputs.closePaper,
        (p: Payload<'closePaper'>) => {
          const paper = open.get(p.paper)
          if (paper) drop(paper)
        }
      ] as const
    }
  }
}
