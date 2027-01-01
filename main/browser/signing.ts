import { z } from 'zod'
import type { Events } from '../../shared/model'
import type { PageAt, SavedLogin } from '../../shared/browser'
import type { FieldSpot, ToSignIn } from '../../shared/signing'
import { siteName } from '../../core/browser/address'
import { guarded, siteOf } from '../../core/browser/logins'
import type { pageAsks } from './asks'
import { choices } from './choices'
import type { Vault } from './vault'

const size = z.number().finite().min(-100000).max(100000)
/** The page itself cannot send these, but its process could if it were taken over. */
const said = z.discriminatedUnion('do', [
  z.strictObject({
    do: z.literal('entered'),
    user: z.string().max(500),
    password: z.string().min(1).max(1000),
    fresh: z.boolean()
  }),
  z.strictObject({ do: z.literal('named'), user: z.string().min(1).max(500) }),
  z.strictObject({ do: z.literal('leaving') }),
  z.strictObject({ do: z.literal('left') }),
  z.strictObject({ do: z.literal('seen'), asks: z.boolean() }),
  z.strictObject({
    do: z.literal('choose'),
    at: z.strictObject({ x: size, y: size, width: size, height: size })
  }),
  z.strictObject({ do: z.literal('away') }),
  z.strictObject({ do: z.literal('key'), key: z.enum(['up', 'down', 'take']) }),
  z.strictObject({ do: z.literal('filled'), token: z.number().int(), ok: z.boolean() })
])
/** A page of the person, as far as signing in needs it. */
export type SigningPage = PageAt & {
  wc: Electron.WebContents
  view: Electron.WebContentsView
  /** Shown in another size than its own, where no list can hang below a field. */
  scaled: () => boolean
  visible: () => boolean
  /** An agent uses it right now, and must not get at what is kept here. */
  driven: () => boolean
  /** Which page opened it. */
  from?: number
}
type Tried = { site: string; user: string; password: string; fresh: boolean; path: string; at: number }
const LATER = 60000
const keyOf = ({ sid, page }: PageAt) => sid + ':' + page
const pathOf = (url: string) => {
  try {
    return new URL(url).pathname
  } catch {
    return ''
  }
}

/**
 * Asks to keep a password once it has worked, and types it in when the person chose it. Pages of agents never
 * get here: their sign-ins are typed by the person, and nothing of them is kept or offered.
 */
export function signing(
  win: Electron.BrowserWindow,
  vault: Vault,
  asks: ReturnType<typeof pageAsks>,
  events: Events,
  /** The pages tell anew how many names are kept for them. */
  recount: () => void
) {
  const list = choices(win)
  const tried = new Map<string, Tried>()
  /** The name from the step before, for sites that ask for the password on a page of its own. */
  const names = new Map<string, { user: string; at: number }>()
  const waiting = new Map<number, (ok: boolean) => void>()
  let token = 0

  const known = (site: string, realm?: string) => {
    try {
      return guarded(site) ? vault.of(site, realm) : []
    } catch {
      return []
    }
  }
  const tell = (page: SigningPage, message: ToSignIn) => {
    if (!page.wc.isDestroyed()) page.wc.mainFrame.send('signing', message)
  }
  const siteNow = (page: SigningPage) => (page.wc.isDestroyed() ? '' : siteOf(page.wc.getURL()))

  async function propose(at: PageAt, login: Tried) {
    const { site, password } = login
    let user = login.user
    const news = () => {
      try {
        return vault.news({ site, user, password })
      } catch {
        return undefined
      }
    }
    const kind = news()
    if (kind && vault.trouble()) return
    if (!kind) {
      const same = known(site).find((x) => x.user === user)
      if (same) vault.used(same.id)
      return
    }
    const answer = await asks.ask(at, { kind: 'keep', site, user, changed: kind === 'changed' })
    if (answer?.choice === 'never') vault.ask(site, true)
    if (answer?.choice !== 'keep') return
    user = answer.user
    if (!news()) return
    try {
      vault.keep({ site, user, password })
      recount()
      events('loginsChanged', { kept: siteName(site) })
    } catch (e) {
      events('loginsChanged', { failed: e instanceof Error ? e.message : String(e) })
    }
  }
  /** The site let the person in, as far as one can see from outside. */
  function worked(page: SigningPage) {
    const login = tried.get(keyOf(page))
    tried.delete(keyOf(page))
    if (login && Date.now() - login.at < LATER) void propose(page, login).catch(() => undefined)
  }
  async function fill(page: SigningPage, id: number) {
    const { site, user, password } = vault.open(id)
    // Looked at again right here, because the page may have moved on while the person chose.
    if (siteNow(page) !== site || !guarded(site)) return false
    const mine = ++token
    const done = new Promise<boolean>((resolve) => {
      waiting.set(mine, resolve)
      setTimeout(() => resolve(false), 1500)
    })
    page.wc.focus()
    tell(page, { do: 'fill', token: mine, site, user, password })
    const ok = await done
    waiting.delete(mine)
    return ok
  }
  function choose(page: SigningPage, field: FieldSpot) {
    const site = siteNow(page)
    const found = known(site)
    if (!found.length || page.scaled() || !page.visible()) return
    const zoom = page.wc.getZoomFactor()
    const box = page.view.getBounds()
    const spot = {
      x: box.x + field.x * zoom,
      y: box.y + field.y * zoom,
      width: field.width * zoom,
      height: field.height * zoom
    }
    // The page says where its field is, so what lies outside of the page is not believed.
    if (spot.y + spot.height < box.y || spot.y > box.y + box.height) return
    void list
      .show(spot, box, siteName(site), found, (login) => {
        tell(page, { do: 'list', open: false })
        void fill(page, login.id).catch(() => undefined)
      })
      .then(() => list.open && tell(page, { do: 'list', open: true }))
      .catch(() => undefined)
  }
  return {
    known,
    fill,
    closeList: list.close,
    /** The person went somewhere else without signing in. */
    forget: (page: SigningPage) => void tried.delete(keyOf(page)),
    /** What a page may be asked at its door, and what is kept for it. */
    door: (site: string, realm: string): { known: SavedLogin[]; keep: boolean } => ({
      known: known(site, realm),
      keep: guarded(site) && !vault.trouble() && !vault.off && !vault.never().includes(site)
    }),
    /** The person sent a name and a password from here. */
    attach(page: SigningPage) {
      page.wc.ipc.on('signing', (event, raw: unknown) => {
        const { senderFrame } = event
        const read = said.safeParse(raw)
        if (!read.success || !senderFrame || senderFrame !== page.wc.mainFrame) return
        const message = read.data
        const site = siteOf(senderFrame.url)
        const key = keyOf(page)
        if (message.do === 'filled') return waiting.get(message.token)?.(message.ok)
        if (page.driven()) return
        if (message.do === 'choose') return choose(page, message.at)
        if (message.do === 'key') return list.key(message.key)
        if (message.do === 'away') return void list.close()
        if (!guarded(site)) return
        if (message.do === 'named') names.set(site, { user: message.user, at: Date.now() })
        if (message.do === 'entered') {
          const before = names.get(site)
          const user = message.user || (before && Date.now() - before.at < 600000 ? before.user : '')
          const { password, fresh } = message
          tried.set(key, { site, user, password, fresh, path: pathOf(senderFrame.url), at: Date.now() })
          setTimeout(() => {
            if (Date.now() - (tried.get(key)?.at ?? Infinity) >= LATER) tried.delete(key)
          }, LATER + 1000).unref()
        }
        if (message.do === 'leaving') tried.delete(key)
        if (message.do === 'left') worked(page)
        if (message.do === 'seen') {
          const login = tried.get(key)
          if (!login) return
          const back = pathOf(senderFrame.url) === login.path
          // A page that asks again has refused. After signing up it may be the page to sign in with.
          if (message.asks && (back || !login.fresh)) return void tried.delete(key)
          worked(page)
        }
      })
    },
    landed(page: SigningPage, status: number) {
      list.close()
      const key = keyOf(page)
      if (!tried.has(key)) return
      if (status >= 400) tried.delete(key)
      else tell(page, { do: 'look' })
    },
    /** A small window for signing in often closes itself as soon as it has worked. */
    closed(page: SigningPage) {
      const login = tried.get(keyOf(page))
      tried.delete(keyOf(page))
      list.close()
      if (!login || page.from === undefined || Date.now() - login.at > 15000) return
      void propose({ sid: page.sid, page: page.from }, login).catch(() => undefined)
    },
    /** What was given at the door of a site, once it opened. */
    opened(site: string, realm: string, user: string, password: string) {
      if (!vault.news({ site, realm, user, password })) return
      vault.keep({ site, realm, user, password })
      recount()
      events('loginsChanged', { kept: siteName(site) })
    }
  }
}
