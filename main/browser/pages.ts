import type { Events } from '../../shared/model'
import { inputs, type Payload } from '../../shared/ipc'
import { app, dialog, session, systemPreferences, WebContentsView } from 'electron'
import { randomInt } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { lstat, readdir, writeFile } from 'node:fs/promises'
import { startsProgram } from '../files/programs'
import path from 'node:path'
import { local, openable, siteName } from '../../core/browser/address'
import { siteOf } from '../../core/browser/logins'
import { isPhone, type Frame } from '../../shared/frames'
import type { PageAt, PageState, PageWork, Power, Renewed } from '../../shared/browser'
import type { NoteMode } from '../../shared/notes'
import { agentPages, unused, type Used } from './agent'
import { pageAsks } from './asks'
import { MAX_VIEWS, clampBounds, isAbortError, pickEviction } from './bounds'
import { downloads } from './downloads'
import { crosses, harmless, mayLoad, plainAgent, powersOf, profileFor } from './profile'
import { noteDesk, shoot } from './notes'
import { SCROLL_START, WORDS, WORLD_ID, WRITTEN } from './scripts'
import { sites as siteMemory } from './sites'
import type { Library } from './library'
import type { Lookers } from './looks'
import { signing, type SigningPage } from './signing'
import { troubles, type Troubles } from './trouble'
import type { Vault } from './vault'

export type ViewState = {
  view: WebContentsView
  /** Kept here, because the view forgets it once the page has closed itself. */
  wc: Electron.WebContents
  /** The screen the page believes it is on. Without one it fills the area. */
  screen?: Frame
  /** Zoomed width of the spot on the window, from which the scale follows. */
  spot: number
  /** It was given a size since the last navigation. */
  scaled?: boolean
  phone: boolean
  /** The page came here because another frame did, and must not be followed back. */
  following: boolean
  scrollToken: number
  error?: string
  loadGen: number
  failedGen: number
  /** When the person last pressed something in it. */
  touched: number
  /** They have typed in it since it loaded. */
  typed?: boolean
  /** Where it was going when it asked to stay. */
  going?: string
  /** The door where a name and a password did not fit. */
  refused?: string
  /** What was given there, to be kept once it has opened. */
  door?: { site: string; realm: string; user: string; password: string }
  /** How it was sent where it goes now, and the last address that was written down. */
  how?: 'typed' | 'back'
  noted?: string
  /** A key that the page may want for itself, and when it was pressed. */
  chord?: { key: string; at: number }
}
/** The same page once or several times. The first frame owns the address, the history and the search. */
export type Site = PageAt & {
  profile: string
  frames: ViewState[]
  visible: boolean
  linked: boolean
  lastPlaced: number
  /** Where it was put last, for a page that has to take the place of this one. */
  placed?: Payload<'placeBrowser'>
  /** The person changes how it looks. Until then nothing else may touch it. */
  looking?: boolean
  lookedAt?: string
  /** The person writes notes on it. Until then an agent leaves it alone. */
  noting?: NoteMode
  icon?: string
  /** How often its questions were put away without an answer. */
  sentAway?: number
  /** The frame that fills the window, such as a film. */
  full?: ViewState
  /** The agent opened it. */
  agent: boolean
  hand?: 'works' | 'held'
  used: Used
  /** Nothing about it is written down, and agents do not know of it. */
  secret: boolean
  trouble: Troubles
  /** The page that opened it. */
  from?: number
  /** Pages of the person can keep and fill in passwords. */
  signs?: SigningPage
}
type Asleep = {
  profile: string
  agent: boolean
  secret: boolean
  /** The person closed its tab, so the agent must not bring it back. */
  closed?: boolean
  url: string
  title: string
  entries: Electron.NavigationEntry[]
  index: number
}

// A generic phone, so that servers that send phones their own page do so here as well.
const PHONE_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const zooms = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
/** How long after a click a page may open another one. */
const GESTURE = 5000
const KEPT = 40

type ScrollSpot = { path: number[] | null; x: number; y: number }
function asScroll(value: unknown): ScrollSpot | undefined {
  const at = value as ScrollSpot | null
  const part = (n: unknown) => typeof n === 'number' && n >= -1 && n <= 2
  if (!at || typeof at !== 'object' || !part(at.x) || !part(at.y)) return
  if (at.path !== null && !(Array.isArray(at.path) && at.path.length < 64 && at.path.every(Number.isInteger)))
    return
  return { path: at.path, x: at.x, y: at.y }
}
const keyOf = ({ sid, page }: PageAt) => sid + ':' + page
const hostOf = (url: string) => (openable(url) ? new URL(url).host : '')
/** Windows names none while the one that was chosen is away, as on a drive that was taken out. */
function downloadFolder() {
  try {
    return app.getPath('downloads')
  } catch {
    const own = path.join(app.getPath('home'), 'Downloads')
    mkdirSync(own, { recursive: true })
    return own
  }
}
const primary = (input: Electron.Input) => (process.platform === 'darwin' ? input.meta : input.control)

export function pages(options: {
  win: Electron.BrowserWindow
  events: Events
  /** Where the app keeps its data. */
  home: string
  /** Opens an address in the program the person uses for it. */
  launch: (url: string) => Promise<unknown>
  reveal: (file: string) => void
  /** Answers with an error in words, or nothing. */
  start: (file: string) => Promise<string>
  /** Where the person has been. What an agent opens is not written there. */
  books: Library
  vault: Vault
  looks: Lookers
}) {
  const { win, events, home, books, vault, looks } = options
  const open = new Map<string, Site>()
  const asleep = new Map<string, Asleep>()
  const asks = pageAsks(events)
  const keys = signing(win, vault, asks, events, () => recount())
  const memory = siteMemory(path.join(home, 'sites.json'))
  const notes = noteDesk({
    win,
    file: path.join(home, 'notes.json'),
    events,
    changed: (site) => emitState(site, site.frames[0]),
    pressed: (site, event, input) => pressed(site, event, input),
    visit: (site, url) => void load(site, url)
  })
  const saved = downloads({
    folder: downloadFolder,
    store: path.join(home, 'downloads.json'),
    changed: (list) => events('downloads', list)
  })
  const secured = new WeakSet<Electron.Session>()
  /** Permissions given for as long as the page stays. */
  const passing = new Map<string, Set<string>>()
  /** Addresses the person or the app itself chose to fetch, outside of any page. */
  const chosen = new Set<string>()
  const icons = new Map<string, string>()
  let bound = new Set<string>()
  let stamp = 0
  /** All secret pages share one place in memory. The next ones get another, so that nothing is carried over. */
  let round = 0
  const secretPlace = () => 'secret-' + round
  const secretZooms = new Map<string, number>()
  const parts = path.join(app.getPath('userData'), 'Partitions')

  const everyone = () => [...open.values()]
  const ownerOf = (wc: Electron.WebContents | null | undefined) => {
    if (!wc) return
    for (const site of open.values()) {
      const entry = site.frames.find((f) => f.wc === wc)
      if (entry) return { site, entry }
    }
  }

  // ── What pages may do ────────────────────────────────────────────────────────────────

  /** What was allowed for good tells a site who comes back, so a secret page asks anew. A refusal still counts. */
  function ruled(site: Site | undefined, at: string, power: Power) {
    const verdict = memory.verdict(at, power)
    return site?.secret && verdict === 'allow' ? undefined : verdict
  }
  async function permit(wc: Electron.WebContents | null, origin: string, wanted: Power[]) {
    const owner = ownerOf(wc)
    const at = new URL(origin).origin
    if (!owner || !openable(at)) return false
    const { site } = owner
    const given = passing.get(keyOf(site))
    // A page that was sent away three times has had its answer until its tab is opened again.
    if ((site.sentAway ?? 0) >= 3) return false
    const known = (power: Power) => ruled(site, at, power) ?? (given?.has(at + power) ? 'allow' : undefined)
    if (wanted.some((x) => known(x) === 'block')) return false
    const missing = wanted.filter((x) => !known(x))
    if (missing.length) {
      let answer = await asks.ask(site, {
        kind: 'power',
        origin: at,
        powers: missing,
        ...(site.secret && { brief: true })
      })
      // Whatever the window sends, nothing about a secret page is decided for good.
      const choice = site.secret ? { always: 'once', never: 'dismiss' }[answer?.choice as string] : undefined
      if (answer && choice) answer = { choice: choice as 'once' | 'dismiss' }
      if (!answer || !['once', 'always'].includes(answer.choice)) {
        if (answer?.choice === 'never') for (const x of missing) memory.decide(at, x, 'block')
        if (answer?.choice === 'dismiss') site.sentAway = (site.sentAway ?? 0) + 1
        return false
      }
      if (answer.choice === 'always') for (const x of missing) memory.decide(at, x, 'allow')
      else passing.set(keyOf(site), new Set([...(given ?? []), ...missing.map((x) => at + x)]))
    }
    // The system has a say of its own about the camera and the microphone.
    if (process.platform === 'darwin')
      for (const kind of ['camera', 'microphone'] as const)
        if (wanted.includes(kind) && !(await systemPreferences.askForMediaAccess(kind))) return false
    return true
  }
  function secure(profile: Electron.Session) {
    if (secured.has(profile)) return
    secured.add(profile)
    // Belongs to the place rather than to a page, because a small window that a page opens gets it only so.
    if (profile.isPersistent() && profile !== session.fromPartition('persist:agent'))
      profile.registerPreloadScript({
        type: 'frame',
        filePath: path.join(__dirname, '../../preload/page.js')
      })
    profile.registerPreloadScript({
      type: 'frame',
      filePath: path.join(__dirname, '../../preload/chords.js')
    })
    profile.setUserAgent(plainAgent(profile.getUserAgent()))
    profile.setPermissionRequestHandler((wc, permission, done, details) => {
      if (harmless.has(permission)) return done(true)
      const wanted = powersOf(permission, 'mediaTypes' in details ? details.mediaTypes : undefined)
      if (!wanted?.length) return done(false)
      permit(wc, details.requestingUrl, wanted).then(done, () => done(false))
    })
    profile.setPermissionCheckHandler((wc, permission, origin, details) => {
      if (harmless.has(permission)) return true
      const media = 'mediaType' in details && details.mediaType ? [details.mediaType] : []
      const wanted = powersOf(permission, media)
      if (!wanted?.length || !openable(origin)) return false
      const owner = ownerOf(wc)
      const given = owner && passing.get(keyOf(owner.site))
      const at = new URL(origin).origin
      return wanted.every((x) => ruled(owner?.site, at, x) === 'allow' || !!given?.has(at + x))
    })
    // The system shows its own choice of windows, so that a page never sees a list of them.
    profile.setDisplayMediaRequestHandler((_, done) => done({}), { useSystemPicker: true })
    profile.webRequest.onBeforeRequest((d, done) => {
      if (!d.frame && chosen.delete(d.url)) return done({})
      const frame = d.frame
      const from =
        d.resourceType === 'subFrame'
          ? [frame?.parent?.url, frame?.top?.url]
          : [frame?.url, frame?.top?.url, frame ? undefined : d.referrer]
      done({ cancel: !mayLoad(d.url) || crosses(d.url, d.resourceType, from) })
    })
    profile.on('will-download', (_, item, wc) => {
      const owner = ownerOf(wc)
      // What an agent fetches waits until the person wants to keep it.
      const held = !!owner && (owner.site.agent || (!!owner.site.hand && agents.drives(owner.site)))
      saved.take(item, held, !profile.isPersistent())
      if (held) owner.site.used.files.push(item.getFilename())
      // A tab that was only opened for the file has nothing to show.
      if (owner && !wc.getURL() && !wc.navigationHistory.length()) vanish(owner.site)
    })
  }
  const signIn = (
    event: Electron.Event,
    wc: Electron.WebContents | null,
    details: Electron.AuthenticationResponseDetails,
    info: Electron.AuthInfo,
    done: (user?: string, password?: string) => void
  ) => {
    const owner = ownerOf(wc)
    if (!owner) return
    event.preventDefault()
    const host = info.host + ([80, 443].includes(info.port) ? '' : ':' + info.port)
    const { site, entry } = owner
    // Only the page itself may ask. A picture from somewhere else could pretend to be its door.
    if (!info.isProxy && ![entry.going, entry.wc.getURL()].some((x) => hostOf(x ?? '') === host))
      return done()
    const realm = info.realm.slice(0, 200)
    // Whoever answers now is the one that may be told, wherever the page says it is going.
    const origin = siteOf(details.url)
    const answering = origin ? new URL(origin) : undefined
    const right =
      answering?.hostname === info.host &&
      (Number(answering.port) || (answering.protocol === 'https:' ? 443 : 80)) === info.port
    // What an agent meets is answered by the person, and stays out of what they keep.
    const door =
      site.agent || site.secret || info.isProxy || !right
        ? { known: [], keep: false }
        : keys.door(origin, realm)
    entry.door = undefined
    void asks
      .ask(site, { kind: 'login', host, realm, again: entry.refused === host, ...door })
      .then((answer) => {
        const typed = answer?.choice === 'login' ? answer : undefined
        const known = answer?.choice === 'known' && door.known.some((x) => x.id === answer.login)
        const given = typed ?? (known && answer?.choice === 'known' ? vault.open(answer.login) : undefined)
        entry.refused = given ? host : undefined
        if (!given) return done()
        if (typed?.keep && door.keep)
          entry.door = { site: origin, realm, user: typed.user, password: typed.password }
        done(given.user, given.password)
      })
      .catch(() => done())
  }
  /** Certificates made for development have nobody to vouch for them. Elsewhere that stays an error. */
  const vouch = (
    event: Electron.Event,
    wc: Electron.WebContents,
    url: string,
    _: string,
    __: Electron.Certificate,
    done: (trusted: boolean) => void
  ) => {
    if (!ownerOf(wc) || !local(url)) return
    event.preventDefault()
    done(true)
  }
  app.on('login', signIn)
  app.on('certificate-error', vouch)

  // ── Pages ────────────────────────────────────────────────────────────────────────────

  /** One that has just closed itself is only waiting to be cleared away. */
  function liveSite(at: PageAt): Site | undefined {
    const site = open.get(keyOf(at))
    return site?.frames[0].wc.isDestroyed() ? undefined : site
  }
  const contentsOf = (site: Site) => site.frames.map((f) => f.wc).filter((wc) => !wc.isDestroyed())
  function safeUrl(wc: Electron.WebContents, fallback = '') {
    const current = wc.getURL()
    return openable(current) ? current : openable(fallback) ? fallback : ''
  }
  function stateOf(site: Site, entry: ViewState, fallback?: string, loading?: boolean): PageState {
    const wc = entry.wc
    const h = wc.navigationHistory
    return {
      sid: site.sid,
      page: site.page,
      frame: site.frames.indexOf(entry),
      url: safeUrl(wc, fallback),
      title: wc.getTitle(),
      loading: loading ?? wc.isLoading(),
      back: h.canGoBack(),
      forward: h.canGoForward(),
      zoom: zoomOf(site, hostOf(wc.getURL())),
      audible: wc.isCurrentlyAudible(),
      muted: wc.isAudioMuted(),
      ...(site.icon && { icon: site.icon }),
      ...(site.agent && { agent: true }),
      ...(site.hand && { hand: site.hand }),
      ...(site.noting && { noting: site.noting }),
      ...(site.signs && { keys: keys.known(siteOf(wc.getURL())).length }),
      ...(site.secret && { secret: true }),
      ...(site.trouble.count() && { errors: site.trouble.count() }),
      ...(entry.error && { error: entry.error })
    }
  }
  function emitState(site: Site, entry: ViewState, opts: { loading?: boolean; fallback?: string } = {}) {
    if (entry.wc.isDestroyed() || !site.frames.includes(entry)) return
    events('browserState', stateOf(site, entry, opts.fallback, opts.loading))
  }

  async function captureImage(wc: Electron.WebContents, quality: number, maxWidth?: number) {
    if (wc.isDestroyed()) return null
    try {
      const image = await wc.capturePage(undefined, { stayHidden: true })
      if (image.isEmpty()) return null
      const size = image.getSize()
      const output = maxWidth && size.width > maxWidth ? image.resize({ width: maxWidth }) : image
      return 'data:image/jpeg;base64,' + output.toJPEG(quality).toString('base64')
    } catch {
      return null
    }
  }
  async function capture(site: Site, frame: number) {
    const entry = site.frames[frame]
    const wc = entry?.wc
    if (!wc || !safeUrl(wc)) throw Error('Preview')
    const src = await captureImage(wc, 85, 1200)
    if (!src) throw Error('Capture')
    events('capture', { sid: site.sid, page: site.page, src, url: wc.getURL(), screen: entry.screen })
  }

  /** Puts everything back the way the page had it. */
  function stopLooks(site: Site, tell = true) {
    if (!site.looking) return
    site.looking = false
    looks.end(site.frames[0].wc, tell)
  }

  function hideSite(site: Site) {
    site.visible = false
    notes.hide(site)
    if (site.full) leaveFull(site)
    for (const { view, wc } of site.frames) if (!wc.isDestroyed()) view.setVisible(false)
  }
  function hideAll() {
    for (const site of open.values()) {
      notes.end(site, false)
      stopLooks(site, false)
      hideSite(site)
    }
  }

  function discard({ view, wc }: ViewState) {
    if (!wc.isDestroyed()) view.setVisible(false)
    if (!win.isDestroyed()) win.contentView.removeChildView(view)
    if (!wc.isDestroyed()) wc.close({ waitForBeforeUnload: false })
  }
  function destroySite(site: Site) {
    if (open.get(keyOf(site)) !== site) return
    open.delete(keyOf(site))
    notes.end(site, false)
    stopLooks(site)
    site.used.stop?.abort()
    asks.drop(site)
    passing.delete(keyOf(site))
    site.visible = false
    for (const entry of site.frames) discard(entry)
  }
  /** It closed itself, so its tab goes as well. */
  function vanish(site: Site) {
    if (open.get(keyOf(site)) !== site) return
    if (site.signs) keys.closed(site.signs)
    destroySite(site)
    if (site.secret) endSecret()
    events('pageClosed', { sid: site.sid, page: site.page })
  }
  /** With the last secret page goes everything they shared. */
  function endSecret() {
    if (everyone().some((x) => x.secret) || [...asleep.values()].some((x) => x.secret)) return
    const profile = session.fromPartition(secretPlace())
    notes.forget((x) => x.secret)
    round++
    secretZooms.clear()
    saved.forgetSecret()
    void Promise.all([
      profile.clearStorageData(),
      profile.clearAuthCache(),
      profile.clearCache(),
      profile.closeAllConnections()
    ]).catch(() => undefined)
  }
  /** The window begins anew and no longer knows of them. */
  function dropSecret() {
    const before = asleep.size
    for (const [key, kept] of asleep) if (kept.secret) asleep.delete(key)
    const mine = everyone().filter((x) => x.secret)
    for (const site of mine) destroySite(site)
    if (mine.length || asleep.size < before) endSecret()
  }
  function remember(site: Site, closed = false) {
    const wc = site.frames[0].wc
    const url = wc.isDestroyed() ? '' : safeUrl(wc)
    if (!url) return
    const h = wc.navigationHistory
    const key = keyOf(site)
    asleep.delete(key)
    asleep.set(key, {
      profile: site.profile,
      agent: site.agent,
      secret: site.secret,
      closed,
      url,
      title: wc.getTitle(),
      entries: h.getAllEntries(),
      index: h.getActiveIndex()
    })
    for (const old of asleep.keys()) if (asleep.size > KEPT) asleep.delete(old)
  }

  /** Every navigation forgets the size, so it is set again once the new page is there. */
  function resize(entry: ViewState) {
    const { wc, screen, spot } = entry
    if (wc.isDestroyed() || !wc.getURL() || (!screen && !entry.scaled)) return
    entry.scaled = !!screen
    if (!screen) return wc.disableDeviceEmulation()
    wc.enableDeviceEmulation({
      screenPosition: isPhone(screen) ? 'mobile' : 'desktop',
      screenSize: screen,
      viewSize: screen,
      viewPosition: { x: 0, y: 0 },
      deviceScaleFactor: 0,
      scale: spot / screen.width
    })
  }
  /** Sizes side by side are shown as they are. Otherwise a site keeps the size the person chose for it. */
  const zoomOf = (site: Site, host: string) =>
    (site.secret ? secretZooms.get(host) : undefined) ?? memory.zoom(host)
  function enlarge(site: Site, entry: ViewState) {
    const wc = entry.wc
    const factor = entry.screen ? 1 : zoomOf(site, hostOf(wc.getURL()))
    if (Math.abs(wc.getZoomFactor() - factor) > 0.001) wc.setZoomFactor(factor)
  }

  /** Loads a page because another frame went there. */
  function follow(entry: ViewState, url: string) {
    entry.following = true
    const loadGen = ++entry.loadGen
    void entry.wc
      .loadURL(url)
      .catch(() => undefined)
      // Pages often correct their own address right after they start.
      .finally(() =>
        setTimeout(() => {
          if (entry.loadGen === loadGen) entry.following = false
        }, 300)
      )
  }
  function lead(site: Site, from: ViewState) {
    const url = safeUrl(from.wc)
    if (!url || from.following) return
    for (const entry of site.frames)
      if (entry !== from && !entry.wc.isDestroyed() && entry.wc.getURL() !== url) follow(entry, url)
  }

  async function shareScroll(site: Site, entry: ViewState) {
    const token = ++entry.scrollToken
    const wc = entry.wc
    const on = () => entry.scrollToken === token && site.linked && site.frames.length > 1 && !wc.isDestroyed()
    if (!on()) return
    const ask = (code: string) =>
      wc.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code }]) as Promise<unknown>
    try {
      await ask(SCROLL_START)
      while (on()) {
        const at = asScroll(await ask('window.__shikakiScroll.next()'))
        if (!on() || !at) continue
        const code = `window.__shikakiScroll && window.__shikakiScroll.to(${JSON.stringify(at)})`
        for (const other of contentsOf(site))
          if (other !== wc)
            void other.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code }]).catch(() => undefined)
      }
    } catch {
      // The page went away. The next one starts again.
      entry.scrollToken++
    }
  }

  function makeRoom(keep: Site) {
    while (everyone().reduce((n, x) => n + x.frames.length, 0) >= MAX_VIEWS) {
      const found = pickEviction(
        everyone()
          .filter((x) => x !== keep)
          .map((site) => ({
            site,
            visible: site.visible,
            busy:
              !!site.hand ||
              !!site.looking ||
              !!site.noting ||
              site.frames.some((x) => x.typed) ||
              contentsOf(site).some((wc) => wc.isCurrentlyAudible() || wc.isDevToolsOpened()),
            lastPlaced: site.lastPlaced
          }))
      )
      if (!found) return
      remember(found.site)
      destroySite(found.site)
    }
  }
  function createSite(
    at: PageAt,
    profile: string,
    { agent = false, secret = false }: { agent?: boolean; secret?: boolean } = {},
    adopted?: Electron.WebContents
  ): Site {
    const site: Site = {
      sid: at.sid,
      page: at.page,
      profile,
      frames: [],
      visible: false,
      linked: false,
      lastPlaced: ++stamp,
      agent,
      secret,
      trouble: troubles(() => emitState(site, site.frames[0])),
      used: unused()
    }
    addFrame(site, adopted)
    open.set(keyOf(site), site)
    return site
  }
  const webPreferences = (partition: string) => ({
    partition,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    // A page that loads itself again must not take the keys from what the person is typing beside it.
    focusOnNavigation: false,
    // Only so the keys of the app are heard from inside of a frame. Nothing else runs there.
    nodeIntegrationInSubFrames: true,
    // The reader for PDF is a plugin of the browser itself.
    plugins: true,
    safeDialogs: true
  })
  /** A page wants another one. It gets the real thing, or signing in through a second window would fail. */
  function another(site: Site, entry: ViewState, details: Electron.HandlerDetails) {
    const { url, disposition } = details
    const wanted = url === '' || url === 'about:blank' || openable(url)
    if (!wanted || Date.now() - entry.touched > GESTURE) return { action: 'deny' as const }
    return {
      action: 'allow' as const,
      outlivesOpener: true,
      overrideBrowserWindowOptions: { webPreferences: webPreferences(site.profile) },
      createWindow: (made: Electron.BrowserWindowConstructorOptions) => {
        // The page that was opened by the other one comes along, although the types do not tell.
        const created = made as { webContents?: Electron.WebContents }
        const page = freshPage(site.sid)
        const next = createSite({ sid: site.sid, page }, site.profile, site, created.webContents)
        next.from = site.page
        const wc = next.frames[0].wc
        if (!created.webContents && openable(url)) void wc.loadURL(url).catch(() => undefined)
        events('pageOpened', {
          sid: site.sid,
          page,
          url: openable(url) ? url : '',
          from: site.page,
          front: disposition !== 'background-tab',
          ...(site.agent && { agent: true }),
          ...(site.secret && { secret: true })
        })
        if (site.hand) site.used.opened.push(page)
        return wc
      }
    }
  }
  function freshPage(sid: number) {
    for (;;) {
      const page = randomInt(1, 2 ** 31 - 1)
      if (!open.has(keyOf({ sid, page })) && !asleep.has(keyOf({ sid, page }))) return page
    }
  }
  function leave(site: Site, entry: ViewState, url: string) {
    if (/^(?:mailto|tel|sms|facetime):/i.test(url) && Date.now() - entry.touched < GESTURE)
      void asks
        .ask(site, { kind: 'app', url: url.slice(0, 2000) })
        .then((answer) => answer?.choice === 'once' && options.launch(url).catch(() => undefined))
  }
  function leaveFull(site: Site) {
    const entry = site.full
    site.full = undefined
    if (!entry || entry.wc.isDestroyed()) return
    void entry.wc
      .executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: 'document.exitFullscreen?.()' }])
      .catch(() => undefined)
    events('pageFull', { sid: site.sid, page: site.page, on: false })
  }
  async function dress(site: Site, wc: Electron.WebContents, urls: string[]) {
    const url = urls.find((x) => mayLoad(x) && !crosses(x, 'image', [wc.getURL()]))
    if (!url) return
    if (!url.startsWith('data:')) chosen.add(url)
    const icon = url.startsWith('data:image/') ? url : await iconOf(wc.session, url).catch(() => undefined)
    if (!icon || icon.length > 200000 || wc.isDestroyed() || icon === site.icon) return
    site.icon = icon
    if (!site.secret) icons.set(hostOf(wc.getURL()), icon)
    if (!site.agent && !site.secret) books.keepIcon(siteName(wc.getURL()), icon)
    if (icons.size > 200) for (const old of icons.keys()) if (icons.size > 200) icons.delete(old)
    emitState(site, site.frames[0])
  }
  async function iconOf(profile: Electron.Session, url: string) {
    const reply = await profile.fetch(url, { signal: AbortSignal.timeout(8000) })
    const type = reply.headers.get('content-type')?.split(';')[0] ?? ''
    if (!reply.ok || !/^image\/[\w.+-]+$/.test(type)) return
    const data = Buffer.from(await reply.arrayBuffer())
    return data.length < 100000 ? `data:${type};base64,${data.toString('base64')}` : undefined
  }
  /** Writes down where the person went. Coming back after a pause or a restart is no visit. */
  function note(site: Site, entry: ViewState, status = 200) {
    const { how } = entry
    entry.how = undefined
    const url = safeUrl(entry.wc)
    const page = url.split('#')[0]
    if (site.agent || site.secret || entry !== site.frames[0] || !url || status >= 400) return
    if (entry.noted === page && how !== 'typed') return
    entry.noted = page
    if (how !== 'back') books.visited(url, entry.wc.getTitle(), how === 'typed')
  }
  function addFrame(site: Site, adopted?: Electron.WebContents): ViewState {
    makeRoom(site)
    const { sid, page } = site
    secure(adopted?.session ?? session.fromPartition(site.profile))
    const view = new WebContentsView(
      adopted ? { webContents: adopted } : { webPreferences: webPreferences(site.profile) }
    )
    view.setVisible(false)
    view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
    if (!win.isDestroyed()) win.contentView.addChildView(view)

    const wc = view.webContents
    const entry: ViewState = {
      view,
      wc,
      spot: 0,
      phone: false,
      following: false,
      scrollToken: 0,
      loadGen: 0,
      failedGen: 0,
      touched: 0
    }
    site.frames.push(entry)
    const first = () => entry === site.frames[0]
    if (first() && !site.agent && !site.secret) {
      site.signs = {
        sid,
        page,
        wc,
        view,
        scaled: () => !!entry.screen,
        visible: () => site.visible,
        driven: () => site.hand === 'works',
        get from() {
          return site.from
        }
      }
      keys.attach(site.signs)
    }

    wc.setWindowOpenHandler((details) => another(site, entry, details))
    const stay = (details: { url: string; preventDefault: () => void; isMainFrame?: boolean }) => {
      if (details.isMainFrame !== false) entry.going = details.url
      if (openable(details.url) || details.url === 'about:blank') return
      if (details.isMainFrame === false && carriedFrame(details.url)) return
      details.preventDefault()
      leave(site, entry, details.url)
    }
    wc.on('will-navigate', stay)
    wc.on('will-redirect', stay)
    wc.on('will-frame-navigate', stay)
    wc.on('before-input-event', (event, input) => {
      // The keys of the agent do not come this way, so this is the person.
      if (first() && input.type === 'keyDown' && !/^(?:Shift|Control|Alt|Meta)$/.test(input.key))
        agents.take(site, 'person')
      const writes = primary(input)
        ? input.key.toLowerCase() === 'v'
        : input.key.length === 1 || /^(?:Process|Backspace|Delete)$/.test(input.key)
      if (input.type === 'keyDown' && writes) entry.typed = true
      if (wanted(site, entry, input)) return
      pressed(site, event, input)
    })
    wc.ipc.on('chord', (_, key: unknown) => {
      if (entry.chord?.key === key) strike(site, entry)
    })
    wc.on('before-mouse-event', (_, input) => {
      if (first() && input.type === 'mouseDown' && !site.used.driver?.driving) agents.take(site, 'person')
    })
    wc.on('console-message', ({ level, message, sourceId, lineNumber }) => {
      if (!first()) return
      if (level === 'error') site.trouble.add(message, sourceId, lineNumber)
      // Of these lines agents only get those of pages they may see.
      if (!agents.sees(site)) return
      const { logs } = site.used
      logs.push(
        `${level}: ${message.slice(0, 1000)}${sourceId ? ` (${sourceId.slice(-120)}:${lineNumber})` : ''}`
      )
      logs.splice(0, logs.length - 60)
    })
    // Whoever touches a frame leads from there, even while it is still settling.
    wc.on('input-event', (_, input) => {
      if (input.type !== 'mouseDown' && input.type !== 'rawKeyDown') return
      entry.following = false
      entry.touched = Date.now()
    })
    wc.on('found-in-page', (_, info) => {
      if (info.finalUpdate && first())
        events('matches', { sid, page, index: info.activeMatchOrdinal, count: info.matches })
    })
    wc.on('did-start-loading', () => {
      entry.error = undefined
      emitState(site, entry, { loading: true })
    })
    wc.on('did-stop-loading', () => emitState(site, entry, { loading: false }))
    wc.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument) return
      if (first()) stopLooks(site)
      if (first()) asks.leave(site, siteOf(details.url))
    })
    wc.on('did-navigate', (_, __, status) => {
      note(site, entry, status)
      if (first() && site.signs) keys.landed(site.signs, status)
      const { door } = entry
      entry.door = undefined
      if (door && status < 400 && siteOf(wc.getURL()) === door.site)
        try {
          keys.opened(door.site, door.realm, door.user, door.password)
        } catch (e) {
          events('loginsChanged', { failed: e instanceof Error ? e.message : String(e) })
        }
      entry.error = undefined
      entry.refused = undefined
      entry.typed = false
      if (first()) {
        site.used.logs = []
        site.trouble.clear()
      }
      // What was allowed once ends with the visit.
      const given = passing.get(keyOf(site))
      if (first() && given && openable(wc.getURL())) {
        const { origin } = new URL(wc.getURL())
        passing.set(keyOf(site), new Set([...given].filter((x) => x.startsWith(origin))))
      }
      // Going back does not announce the mark of a site again.
      if (first()) site.icon = icons.get(hostOf(wc.getURL()))
      resize(entry)
      enlarge(site, entry)
      notes.moved(site, entry)
      emitState(site, entry)
      lead(site, entry)
    })
    wc.on('dom-ready', () => void shareScroll(site, entry))
    wc.on('did-navigate-in-page', (_, __, isMainFrame) => {
      if (!isMainFrame) return
      note(site, entry)
      entry.error = undefined
      notes.moved(site, entry, true)
      // Another page of an app that draws itself is another page.
      const place = safeUrl(wc).split(/[?#]/)[0]
      if (first() && place !== site.lookedAt) stopLooks(site)
      emitState(site, entry)
      lead(site, entry)
    })
    wc.on('page-title-updated', () => {
      if (first() && !site.agent && !site.secret) books.titled(safeUrl(wc), wc.getTitle())
      emitState(site, entry)
    })
    wc.on('page-favicon-updated', (_, urls) => {
      if (first()) void dress(site, wc, urls)
    })
    wc.on('audio-state-changed', () => emitState(site, entry))
    wc.on('did-fail-load', (_, errorCode, errorDescription, validatedURL, isMainFrame) => {
      // A file that is saved instead of shown ends the navigation as well.
      if (!isMainFrame || errorCode === -3) return
      entry.error = errorDescription || String(errorCode)
      entry.failedGen = entry.loadGen
      emitState(site, entry, { fallback: validatedURL })
    })
    wc.on('render-process-gone', (_, details) => {
      if (details.reason === 'clean-exit') return
      entry.error = 'crashed'
      emitState(site, entry)
    })
    wc.on('will-prevent-unload', () => {
      const { going } = entry
      void asks.ask(site, { kind: 'leave' }).then((answer) => {
        if (answer?.choice !== 'once' || wc.isDestroyed()) return
        wc.once('will-prevent-unload', (e) => e.preventDefault())
        if (going && openable(going)) void wc.loadURL(going).catch(() => undefined)
        else wc.reload()
      })
    })
    wc.on('context-menu', (_, p) => {
      if (site.hand && agents.drives(site)) return
      const zoom = win.webContents.getZoomFactor()
      const { x, y } = view.getBounds()
      // The menu is part of the window, which has to have the focus to be used with the keyboard.
      win.webContents.focus()
      events('pageMenu', {
        sid,
        page,
        x: Math.round((x + p.x) / zoom),
        y: Math.round((y + p.y) / zoom),
        link: openable(p.linkURL) ? p.linkURL : '',
        image: p.mediaType === 'image' && openable(p.srcURL) ? p.srcURL : '',
        selection: p.selectionText.slice(0, 2000),
        editable: p.isEditable
      })
    })
    wc.on('enter-html-full-screen', () => {
      if (!site.visible || win.isDestroyed()) return
      site.full = entry
      const [width, height] = win.getContentSize()
      view.setBorderRadius(0)
      view.setBounds({ x: 0, y: 0, width, height })
      win.contentView.addChildView(view)
      events('pageFull', { sid, page, on: true })
    })
    wc.on('leave-html-full-screen', () => {
      if (site.full !== entry) return
      site.full = undefined
      events('pageFull', { sid, page, on: false })
    })
    wc.once('destroyed', () => {
      const at = site.frames.indexOf(entry)
      if (open.get(keyOf(site)) !== site || at < 0) return
      if (at === 0) return setImmediate(() => vanish(site))
      site.frames.splice(at, 1)
      if (!win.isDestroyed()) win.contentView.removeChildView(view)
    })
    return entry
  }
  const carriedFrame = (url: string) => /^(?:data|blob|about):/i.test(url)

  /** Writing notes has keys that many pages use as well, so the page gets them first. */
  function wanted(site: Site, entry: ViewState, input: Electron.Input) {
    const key = input.key.toLowerCase()
    if (!primary(input) || !input.shift || input.alt || !['e', 'd'].includes(key)) return false
    if (input.type !== 'keyDown' || input.isAutoRepeat) return true
    const chord = { key, at: Date.now() }
    entry.chord = chord
    void isPaper(entry.wc).then((paper) => paper && entry.chord === chord && strike(site, entry))
    return true
  }
  /** The viewer for documents takes every key and tells nobody. Only the page knows that it is one. */
  const isPaper = (wc: Electron.WebContents) =>
    wc.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: 'document.contentType' }]).then(
      (type: unknown) => type === 'application/pdf',
      () => false
    )
  /** One press counts once, whoever tells of it. */
  function strike(site: Site, entry: ViewState) {
    const { chord } = entry
    entry.chord = undefined
    if (chord && Date.now() - chord.at < 2000) toggleNotes(site, chord.key)
  }
  function toggleNotes(site: Site, key: string) {
    const mode = key === 'd' ? 'still' : 'notes'
    if (notes.modeOf(site) === mode) notes.end(site)
    else void writeOn(site, mode)
  }
  async function writeOn(site: Site, mode: NoteMode) {
    // An agent at work would act on something else than the person sees.
    if (site.hand === 'works' || !safeUrl(site.frames[0].wc)) return false
    // Only one thing lies over a page.
    if (site.looking || looks.has({ sid: site.sid, page: site.page })) return false
    return notes.begin(site, mode)
  }
  function pressed(site: Site, event: Electron.Event, input: Electron.Input) {
    const key = input.key.toLowerCase()
    const between = input.control && key === 'tab'
    if ((!primary(input) && !between) || input.type !== 'keyDown') return
    const tell = (app: boolean) => {
      event.preventDefault()
      if (input.isAutoRepeat && !app) return
      // The window has to have the focus before one of its fields can.
      win.webContents.focus()
      events('pageKey', {
        sid: site.sid,
        page: site.page,
        key: app ? input.key : key,
        shift: input.shift,
        app
      })
    }
    // These would take the page away together with everything that was changed in it.
    if (site.looking && ['r', '[', ']'].includes(key)) return event.preventDefault()
    const act = (work: () => void) => {
      event.preventDefault()
      work()
    }
    if (input.alt) return key === 'i' || input.code === 'KeyI' ? act(() => toggleTools(site)) : undefined
    if (key === 'r') return act(() => !input.isAutoRepeat && reload(site, input.shift))
    if (key === 'p' && !input.shift) return act(() => print(site))
    if (['=', '+', '-', '0'].includes(key))
      return act(() => magnify(site, key === '0' ? 0 : key === '-' ? -1 : 1))
    if (key === '[' || key === ']') return act(() => walk(site, key === '[' ? -1 : 1))
    const past = process.platform === 'darwin' ? 'y' : 'h'
    if (['l', 'f', 't', 'w', 'd', past].includes(key) || ('abn'.includes(key) && input.shift))
      return tell(false)
    if (between || bound.has(key)) tell(true)
  }
  function walk(site: Site, by: 1 | -1) {
    if (site.signs) keys.forget(site.signs)
    const h = site.frames[0].wc.navigationHistory
    if (by < 0 ? h.canGoBack() : h.canGoForward()) {
      site.frames[0].going = undefined
      h.goToOffset(by)
    }
  }
  function toggleTools(site: Site) {
    const wc = site.frames[0].wc
    if (wc.isDevToolsOpened()) wc.closeDevTools()
    else wc.openDevTools({ mode: 'detach' })
  }
  function print(site: Site) {
    site.frames[0].wc.print({ silent: false, printBackground: true })
  }
  async function savePdf(site: Site) {
    const wc = site.frames[0].wc
    const data = await wc.printToPDF({ printBackground: true })
    const name = (wc.getTitle() || hostOf(wc.getURL()))
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
      .slice(0, 80)
    const { filePath, canceled } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(downloadFolder(), (name.trim() || 'page') + '.pdf'),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (!canceled && filePath) await writeFile(filePath, data)
  }
  function magnify(site: Site, by: number) {
    const [first] = site.frames
    const host = hostOf(first.wc.getURL())
    if (!host || first.screen) return
    const now = zoomOf(site, host)
    const next = !by ? 1 : by > 0 ? zooms.find((x) => x > now + 0.01) : zooms.findLast((x) => x < now - 0.01)
    if (!next) return
    if (site.secret) secretZooms.set(host, next)
    else memory.setZoom(host, next)
    // The same site is shown at one size everywhere.
    for (const other of everyone().filter((x) => x.secret === site.secret))
      for (const entry of other.frames)
        if (hostOf(entry.wc.getURL()) === host) {
          enlarge(other, entry)
          emitState(other, entry)
        }
  }
  function reload(site: Site, fresh?: boolean) {
    for (const { wc } of site.frames) {
      if (wc.isDestroyed()) continue
      if (fresh) wc.reloadIgnoringCache()
      else wc.reload()
    }
  }
  /** Phones and computers introduce themselves differently, which a page only hears when it loads. */
  function introduce(entry: ViewState) {
    const phone = !!entry.screen && isPhone(entry.screen)
    if (phone === entry.phone) return
    entry.phone = phone
    const wc = entry.wc
    wc.setUserAgent(phone ? PHONE_AGENT : wc.session.getUserAgent())
    if (safeUrl(wc)) wc.reload()
  }

  async function load(site: Site, url: string) {
    const [entry] = site.frames
    const wc = entry.wc
    const loadGen = ++entry.loadGen
    entry.error = undefined
    entry.going = url
    try {
      await wc.loadURL(url)
    } catch (err) {
      const mine = !wc.isDestroyed() && entry.loadGen === loadGen && entry.failedGen !== loadGen
      if (!mine || isAbortError(err)) return
      entry.error = err instanceof Error ? err.message : String(err)
      emitState(site, entry, { loading: false, fallback: url })
    }
  }
  /** Opens an address the person or an agent chose, and brings back what was let go. */
  async function visit(
    at: PageAt,
    url: string,
    from: { agent?: boolean; secret?: boolean; how?: ViewState['how'] } = {}
  ) {
    const key = keyOf(at)
    let site = liveSite(at)
    const kept = asleep.get(key)
    asleep.delete(key)
    const agent = site?.agent ?? kept?.agent ?? !!from.agent
    // A page keeps being what it was opened as, whatever is said later.
    const secret = site?.secret ?? kept?.secret ?? !!from.secret
    if (!site && kept?.url === url) {
      site = createSite(at, kept.profile, kept)
      const { entries, index } = kept
      site.frames[0].how = 'back'
      return site.frames[0].wc.navigationHistory.restore({ entries, index }).catch(() => load(site!, url))
    }
    const profile = secret ? secretPlace() : profileFor(url, at.sid, agent)
    if (site && site.profile !== profile) {
      // Its sign-ins stay where they belong, so the page begins anew in the other place.
      const { placed, visible } = site
      destroySite(site)
      site = createSite(at, profile, { agent, secret })
      if (placed && visible) place(site, placed)
    }
    site ??= createSite(at, profile, { agent, secret })
    site.frames[0].how = from.how
    if (site.signs) keys.forget(site.signs)
    await load(site, url)
  }

  function place(site: Site, p: Payload<'placeBrowser'>) {
    const spotOf = () => JSON.stringify([site.visible, site.frames[0].view.getBounds()])
    const before = spotOf()
    if (p.frames === null) {
      keys.closeList()
      return hideSite(site)
    }
    site.placed = p
    if (site.used.driver?.sized) void site.used.driver.size(false).catch(() => undefined)
    const url = safeUrl(site.frames[0].wc)
    for (const extra of site.frames.splice(p.frames.length)) discard(extra)
    while (site.frames.length < p.frames.length) addFrame(site)

    const [width, height] = win.getContentSize()
    const zoom = win.webContents.getZoomFactor()
    let shown = false
    p.frames.forEach((at, i) => {
      const entry = site.frames[i]
      const { view } = entry
      const rect = clampBounds(at, { width, height }, zoom)
      entry.screen = at.screen
      entry.spot = at.width * zoom
      introduce(entry)
      if (rect) shown = true
      if (site.full === entry) return
      if (rect) {
        view.setBounds(rect)
        view.setBorderRadius(at.screen ? 8 : 0)
      }
      resize(entry)
      enlarge(site, entry)
      view.setVisible(!!rect)
      if (i && url && !entry.wc.getURL() && !entry.following) follow(entry, url)
    })
    if (!shown) return hideSite(site)
    // Two pages of one conversation can stand side by side. Those of another one cannot be seen.
    for (const other of open.values()) if (other.sid !== site.sid && other.visible) hideSite(other)
    site.visible = true
    site.lastPlaced = ++stamp
    notes.place(site)
    // The window puts its pages into place more often than they move.
    if (spotOf() !== before) keys.closeList()

    const linked = p.linked !== false && p.frames.length > 1
    if (linked !== site.linked) {
      site.linked = linked
      for (const entry of site.frames) if (safeUrl(entry.wc)) void shareScroll(site, entry)
    }
  }

  win.webContents.on('did-start-navigation', (details) => {
    if (!details.isMainFrame || details.isSameDocument) return
    dropSecret()
    hideAll()
  })
  win.on('resize', () => {
    const full = everyone().find((x) => x.full)?.full
    if (!full) return
    const [width, height] = win.getContentSize()
    full.view.setBounds({ x: 0, y: 0, width, height })
  })
  win.on('closed', () => {
    app.off('login', signIn)
    app.off('certificate-error', vouch)
    for (const site of everyone()) destroySite(site)
    void memory.flush().catch(() => undefined)
    void saved.close().catch(() => undefined)
  })
  /** Also those of conversations nobody opened since the app started. */
  async function everyProfile() {
    const kept = await readdir(parts).catch(() => [])
    return [
      ...new Set([
        'persist:web',
        'persist:agent',
        ...kept.filter((x) => /^local-\d+$/.test(x)).map((x) => 'persist:' + x),
        ...everyone().map((x) => x.profile),
        ...[...asleep.values()].map((x) => x.profile)
      ])
    ]
  }
  const agents = agentPages({
    of: (sid) => everyone().filter((x) => x.sid === sid && !x.secret && !x.frames[0].wc.isDestroyed()),
    find: async (sid, page) => {
      const at = { sid, page }
      const kept = asleep.get(keyOf(at))
      if (!liveSite(at) && kept && !kept.closed && !kept.secret && kept.profile !== 'persist:web')
        if (kept.profile === 'persist:agent' || local(kept.url)) await visit(at, kept.url)
      const site = liveSite(at)
      return site?.secret ? undefined : site
    },
    create: (sid, url) => {
      const page = freshPage(sid)
      const site = createSite({ sid, page }, profileFor(url, sid, true), { agent: true })
      events('pageOpened', { sid, page, url, from: 0, front: true, agent: true })
      return site
    },
    visit: async (site, url) => {
      await visit(site, url)
      return liveSite(site)
    },
    walk,
    reload,
    close: vanish,
    changed: (site) => emitState(site, site.frames[0])
  })
  /** The key beside the address follows what is kept. */
  const recount = () => everyone().forEach((x) => emitState(x, x.frames[0]))
  const needed = (at: PageAt) => {
    const site = liveSite(at)
    if (!site) throw Error('Preview')
    return site
  }

  const actions = {
    browse: [
      inputs.browse,
      (p: Payload<'browse'>) => {
        const site = liveSite(p)
        if (site) {
          const [entry] = site.frames
          const entries = entry.wc.navigationHistory.getAllEntries()
          return {
            state: stateOf(site, entry, entry.going),
            entries: entries
              .map((x) => x.url)
              .filter(openable)
              .reverse(),
            asks: asks.of(p)
          }
        }
        const kept = asleep.get(keyOf(p))
        const { sid, page } = p
        const state: PageState = {
          sid,
          page,
          frame: 0,
          url: kept?.url ?? '',
          title: kept?.title ?? '',
          loading: false,
          back: false,
          forward: false,
          zoom: 1,
          audible: false,
          muted: false,
          ...(kept && { asleep: true }),
          ...(kept?.agent && { agent: true }),
          ...(kept?.secret && { secret: true })
        }
        return { state, entries: [], asks: [] }
      }
    ] as const,
    findPage: [
      inputs.findPage,
      (p: Payload<'findPage'>) => {
        for (const wc of contentsOf(needed(p)))
          if (p.query) wc.findInPage(p.query, { forward: p.forward, findNext: !p.next })
          else wc.stopFindInPage('clearSelection')
      }
    ] as const,
    navigate: [
      inputs.navigate,
      (p: Payload<'navigate'>) => {
        const site = needed(p)
        if (['back', 'forward', 'reload', 'refreshAll', 'stop'].includes(p.action))
          agents.take(site, 'person')
        switch (p.action) {
          case 'back':
          case 'forward':
            return walk(site, p.action === 'back' ? -1 : 1)
          case 'reload':
          case 'refreshAll':
            return reload(site, p.action === 'refreshAll')
          case 'stop':
            return contentsOf(site).forEach((wc) => wc.stop())
          case 'capture':
            return capture(site, p.frame ?? 0)
          case 'zoomIn':
          case 'zoomOut':
          case 'zoomReset':
            return magnify(site, p.action === 'zoomIn' ? 1 : p.action === 'zoomOut' ? -1 : 0)
          case 'print':
            return print(site)
          case 'savePdf':
            return savePdf(site)
          case 'devtools':
            return toggleTools(site)
          case 'mute': {
            const muted = !site.frames[0].wc.isAudioMuted()
            for (const wc of contentsOf(site)) wc.setAudioMuted(muted)
            return emitState(site, site.frames[0])
          }
        }
      }
    ] as const,
    preview: [
      inputs.preview,
      async (p: Payload<'preview'>) => {
        const site = liveSite(p)
        if (site) agents.take(site, 'person')
        const done = visit(p, p.url, p)
        if (p.focus && win.isFocused()) liveSite(p)?.frames[0].wc.focus()
        await done
        return true
      }
    ] as const,
    placeBrowser: [
      inputs.placeBrowser,
      (p: Payload<'placeBrowser'>) => {
        const site = liveSite(p)
        if (site && !win.isDestroyed()) place(site, p)
      }
    ] as const,
    freezeBrowser: [
      inputs.freezeBrowser,
      async (p: Payload<'freezeBrowser'>) => {
        const site = liveSite(p)
        if (!site) return []
        return Promise.all(
          site.frames.map(async (f) => {
            if (p.plain || !site.noting) return (await captureImage(f.wc, 80)) ?? ''
            const page = await shoot(f.wc)
            if (!page) return ''
            const both = await notes.over(site, f, page)
            return 'data:image/jpeg;base64,' + both.toJPEG(80).toString('base64')
          })
        )
      }
    ] as const,
    closeBrowser: [
      inputs.closeBrowser,
      (p: Payload<'closeBrowser'>) => {
        const site = liveSite(p)
        if (site?.secret || asleep.get(keyOf(p))?.secret) {
          asleep.delete(keyOf(p))
          if (site) destroySite(site)
          return endSecret()
        }
        if (!site) return
        // Its tab can be opened again.
        remember(site, true)
        destroySite(site)
      }
    ] as const,
    renewPage: [
      inputs.renewPage,
      async (p: Payload<'renewPage'>): Promise<Renewed> => {
        const site = liveSite(p)
        if (!site) return 'done'
        if (site.hand) return 'used'
        if (site.looking || site.noting) return 'written'
        for (const { wc, typed } of site.frames) {
          if (!typed || wc.isDestroyed()) continue
          const written = await wc
            .executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: WRITTEN }])
            .catch(() => true)
          if (written) return 'written'
        }
        // The page may have been taken or left while it was asked.
        if (site.hand) return 'used'
        if (liveSite(p) === site) reload(site)
        return 'done'
      }
    ] as const,
    pageErrors: [inputs.pageErrors, (p: Payload<'pageErrors'>) => liveSite(p)?.trouble.list() ?? []] as const,
    pageWords: [
      inputs.pageWords,
      async (p: Payload<'pageWords'>) => {
        const { wc } = needed(p).frames[0]
        const text: unknown = await wc.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code: WORDS }])
        if (typeof text !== 'string' || !text) throw Error('Empty')
        return { title: wc.getTitle().slice(0, 200), url: safeUrl(wc), text }
      }
    ] as const,
    notePage: [
      inputs.notePage,
      (p: Payload<'notePage'>) => {
        const site = liveSite(p)
        if (!site) return false
        if (p.mode) return writeOn(site, p.mode)
        notes.end(site)
        return false
      }
    ] as const,
    takeNotes: [inputs.takeNotes, (p: Payload<'takeNotes'>) => notes.take(p.sid, p.token, p.room)] as const,
    tookNotes: [inputs.tookNotes, (p: Payload<'tookNotes'>) => notes.took(p.sid, p.token, p)] as const,
    lookPage: [
      inputs.lookPage,
      async (p: Payload<'lookPage'>) => {
        const site = liveSite(p)
        if (!p.on) {
          if (site) stopLooks(site)
          return false
        }
        if (!site || site.frames.length > 1 || !safeUrl(site.frames[0].wc)) return false
        // An agent at work would act on something that is not there.
        if (site.hand === 'works') return false
        notes.end(site)
        const [{ wc }] = site.frames
        site.looking = true
        site.lookedAt = safeUrl(wc).split(/[?#]/)[0]
        const began = await looks
          .begin(wc, { sid: p.sid, page: p.page }, () => {
            site.looking = false
          })
          .catch(() => false)
        if (!began) site.looking = false
        else if (site.visible && !wc.isDestroyed()) wc.focus()
        return began
      }
    ] as const,
    pageAct: [
      inputs.pageAct,
      (p: Payload<'pageAct'>) => {
        const site = needed(p)
        const zoom = win.webContents.getZoomFactor()
        const spot = { x: Math.round(p.x * zoom), y: Math.round(p.y * zoom) }
        // The menu belongs to the frame that lies under it.
        const entry =
          site.frames.find(({ view }) => {
            const { x, y, width, height } = view.getBounds()
            return spot.x >= x && spot.y >= y && spot.x < x + width && spot.y < y + height
          }) ?? site.frames[0]
        const wc = entry.wc
        const { x, y } = entry.view.getBounds()
        const at = [spot.x - x, spot.y - y] as const
        if (p.act === 'save') {
          if (!p.url) return
          chosen.add(p.url)
          wc.downloadURL(p.url)
        } else if (p.act === 'copyImage') wc.copyImageAt(...at)
        else if (p.act === 'inspect') wc.inspectElement(...at)
        else {
          if (p.act !== 'copy') wc.focus()
          if (p.act === 'paste') entry.typed = true
          wc[p.act]()
        }
      }
    ] as const,
    answerPage: [
      inputs.answerPage,
      (p: Payload<'answerPage'>) => {
        asks.answer(p.id, p.answer)
      }
    ] as const,
    fillLogin: [
      inputs.fillLogin,
      (p: Payload<'fillLogin'>) => {
        const site = needed(p)
        agents.take(site, 'person')
        return site.signs ? keys.fill(site.signs, p.id) : false
      }
    ] as const,
    handPage: [
      inputs.handPage,
      (p: Payload<'handPage'>) => {
        const site = needed(p)
        if (p.take) agents.take(site, 'person')
        else if (site.hand === 'held') agents.take(site, 'end')
      }
    ] as const,
    pageKeys: [
      inputs.pageKeys,
      (p: Payload<'pageKeys'>) => {
        bound = new Set(p.keys)
      }
    ] as const,
    downloads: [inputs.downloads, () => saved.list()] as const,
    download: [
      inputs.download,
      async ({ id, action, sure }: Payload<'download'>) => {
        if (action === 'clear') return saved.clear()
        const found = saved.list().find((x) => x.id === id)
        if (action === 'resume' && found?.state === 'failed') {
          const profile = session.fromPartition(found.secret ? secretPlace() : 'persist:web')
          secure(profile)
          saved.act(id, 'forget')
          chosen.add(found.url)
          return profile.downloadURL(found.url)
        }
        if (action !== 'open' && action !== 'reveal') return saved.act(id, action)
        if (found?.state !== 'done') throw Error('Missing')
        if (action === 'reveal') return options.reveal(found.file)
        const stat = await lstat(found.file)
        if (!sure && startsProgram(found.file, stat.isFile() ? stat.mode : 0)) return 'program' as const
        const trouble = await options.start(found.file)
        if (trouble) throw Error(trouble)
      }
    ] as const,
    sites: [inputs.sites, () => memory.known()] as const,
    site: [
      inputs.site,
      (p: Payload<'site'>) => {
        if (p.power) memory.decide(p.origin, p.power, p.verdict)
        else memory.forget(p.origin)
      }
    ] as const,
    clearBrowser: [
      inputs.clearBrowser,
      async ({ what, origin }: Payload<'clearBrowser'>) => {
        const profiles = (await everyProfile()).map((x) => session.fromPartition(x))
        if (what.includes('signIns')) {
          await Promise.all(profiles.map((x) => x.clearStorageData(origin ? { origin } : {})))
          notes.forget((x) => !origin || x.origin === origin)
          // Names and passwords given at a door are kept apart from everything else.
          await Promise.all(profiles.map((x) => x.clearAuthCache()))
          for (const site of open.values())
            if (!origin || safeUrl(site.frames[0].wc).startsWith(origin + '/')) reload(site)
        }
        if (what.includes('agent')) {
          const profile = session.fromPartition('persist:agent')
          await profile.clearStorageData()
          await profile.clearAuthCache()
          notes.forget((x) => x.profile === 'persist:agent')
          for (const site of open.values()) if (site.profile === 'persist:agent') reload(site)
        }
        if (what.includes('cache')) await Promise.all(profiles.map((x) => x.clearCache()))
        if (what.includes('sites')) memory.forget(origin)
        if (what.includes('downloads')) saved.clear()
        if (what.includes('history')) books.clear()
        if (what.includes('logins')) {
          vault.clear()
          recount()
        }
      }
    ] as const
  }
  return {
    actions,
    recount,
    wcOf: (at: PageAt) => liveSite(at)?.frames[0].wc,
    agent: agents.work as (work: PageWork, signal: AbortSignal) => Promise<unknown>
  }
}
