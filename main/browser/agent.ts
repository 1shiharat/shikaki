import type { NativeImage } from 'electron'
import { local, openable } from '../../core/browser/address'
import type { PageDone, PageNow, PageWork } from '../../shared/browser'
import { hand, keyOf, wait, type Hand } from './hand'
import type { Site, ViewState } from './pages'

type Work<K extends PageWork['do']> = Extract<PageWork, { do: K }>
type Picture = { data: string; width: number; height: number }
/** Each of them belongs to a process of its own, and a conversation rarely needs many. */
const MOST = 8
const LOAD = 15_000

/** What only the agent has to do with a page. */
export type Used = {
  /** The one that acts in it, while there is something to do. */
  driver?: Hand
  stop?: AbortController
  /** When it acted last, because a page answers a little later. */
  drove: number
  opened: number[]
  files: string[]
  logs: string[]
  /** The control for files the page has asked about. */
  wants?: string
}
export const unused = (): Used => ({ drove: 0, opened: [], files: [], logs: [] })
const originOf = (url: string) => (openable(url) ? new URL(url).origin : '')

/** Everything an agent does in the pages of its conversation. What it may do is decided before it comes here. */
export function agentPages(desk: {
  of: (sid: number) => Site[]
  /** Also brings back a page that was let go. */
  find: (sid: number, page: number) => Promise<Site | undefined>
  create: (sid: number, url: string) => Site
  visit: (site: Site, url: string) => Promise<Site | undefined>
  walk: (site: Site, by: 1 | -1) => void
  reload: (site: Site) => void
  close: (site: Site) => void
  changed: (site: Site) => void
}) {
  const first = (site: Site) => site.frames[0]
  const driverOf = ({ wc }: ViewState, used: Used) => (used.driver ??= hand(wc))
  const seen = (site: Site): PageNow => {
    const { wc, error, going } = first(site)
    const url = wc.getURL()
    return {
      page: site.page,
      url: openable(url) ? url : (going ?? ''),
      title: wc.getTitle(),
      loading: wc.isLoadingMainFrame(),
      own: !!site.agent,
      held: site.hand === 'held',
      ...(error && { error })
    }
  }
  /**
   * Pages of the person that lead outside stay theirs, with everything they are signed in to. A page of
   * this computer may lead there too, for example to sign in. It is shared only while it is at home.
   */
  const shared = (site: Site) => {
    if (site.secret || site.profile === 'persist:web') return false
    if (site.profile === 'persist:agent') return true
    const { wc } = first(site)
    const url = wc.isDestroyed() ? '' : wc.getURL()
    return !openable(url) || local(url)
  }

  async function begin(site: Site) {
    if (!shared(site)) throw Error(missing(site.page))
    if (site.hand === 'held' || site.looking || site.noting) throw Error('Held')
    const entry = first(site)
    const driver = driverOf(entry, site.used)
    await driver.take()
    if (!site.placed && !driver.sized) await driver.size(true)
    if (site.hand !== 'works') {
      site.hand = 'works'
      desk.changed(site)
    }
    return { entry, driver, wc: entry.wc }
  }
  /** The person or the end of the answer takes the page away, also in the middle of a step. */
  function take(site: Site, by: 'person' | 'end') {
    if (by === 'person' && site.hand !== 'works') return
    site.used.stop?.abort()
    const { driver } = site.used
    site.used.driver = undefined
    site.used.wants = undefined
    site.hand = by === 'person' ? 'held' : undefined
    if (driver) {
      const gone = first(site).wc.isDestroyed()
      void (gone ? Promise.resolve() : driver.ask('point'))
        .catch(() => undefined)
        .finally(() => driver.leave())
    }
    desk.changed(site)
  }
  async function settle({ wc }: ViewState, signal: AbortSignal) {
    await wait(150, signal)
    const until = Date.now() + LOAD
    while (!wc.isDestroyed() && wc.isLoadingMainFrame() && Date.now() < until) await wait(80, signal)
    await wait(150, signal)
  }
  function done(site: Site, more: Omit<PageDone, 'now'> = {}): PageDone {
    const { used } = site
    const opened = used.opened.splice(0)
    const files = used.files.splice(0)
    return {
      now: first(site).wc.isDestroyed()
        ? {
            page: site.page,
            url: '',
            title: '',
            loading: false,
            own: !!site.agent,
            held: false,
            error: 'closed'
          }
        : shared(site)
          ? seen(site)
          : // Its address may carry the proof of a sign-in.
            { ...seen(site), url: '', title: '', error: 'left' },
      ...(opened.length && { opened }),
      ...(files.length && { files }),
      ...more
    }
  }
  /** A step that may make the page ask something, go elsewhere or open another one. */
  async function step(
    site: Site,
    signal: AbortSignal,
    { agree, say }: { agree?: boolean; say?: string },
    act: (driver: Hand) => Promise<unknown>
  ) {
    const { driver, entry } = await begin(site)
    site.used.drove = Date.now()
    await driver.answer(!!agree, say)
    let said: string[] = []
    try {
      await act(driver)
      site.used.drove = Date.now()
      await settle(entry, signal)
    } finally {
      if (!entry.wc.isDestroyed() && site.used.driver === driver) said = await driver.answered()
    }
    if (entry.wc.isDestroyed()) return done(site, { said })
    const wants = await driver.chooser().catch(() => undefined)
    if (wants) site.used.wants = wants
    return done(site, { ...(said.length && { said }), ...(wants && { chooser: true }) })
  }
  async function spot(site: Site, ref: number, name: string) {
    const { driver, entry } = await begin(site)
    const control = await driver.ask('control', ref)
    if (!control) throw Error('The control is gone. Read the page again.')
    // The person agreed to what it was called then.
    if (control.name !== name) throw Error('The control has changed. Read the page again.')
    if (control.disabled) throw Error('The control cannot be used now.')
    if (!control.at)
      throw Error(
        control.covered ? `“${control.covered}” lies above it.` : 'The control has no place on the screen.'
      )
    const scale = entry.screen ? entry.spot / entry.screen.width : 1
    return { control, at: { x: control.at.x * scale, y: control.at.y * scale } }
  }

  const works = {
    now: async (site: Site) => seen(site),
    release: async (site: Site) => {
      if (site.hand !== 'held') return
      site.hand = undefined
      desk.changed(site)
    },
    free: async (site: Site, _: Work<'free'>, signal: AbortSignal) => {
      while (site.hand === 'held' && !first(site).wc.isDestroyed()) await wait(250, signal)
    },
    async go(site: Site, { to }: Work<'go'>, signal: AbortSignal) {
      if (to === 'close') {
        if (!site.agent) throw Error('The person opened this page, so it stays.')
        desk.close(site)
        return done(site)
      }
      return step(site, signal, {}, async () => {
        if (to === 'reload') desk.reload(site)
        else desk.walk(site, to === 'back' ? -1 : 1)
      })
    },
    async read(site: Site, { from, find, room }: Work<'read'>) {
      const { driver } = await begin(site)
      const reading = await driver.ask('read', { from, find, room })
      return { ...reading, place: await driver.ask('seen') }
    },
    async control(site: Site, { ref }: Work<'control'>) {
      const { driver } = await begin(site)
      return driver.ask('control', ref)
    },
    press: (site: Site, { ref, name, how, agree, say }: Work<'press'>, signal: AbortSignal) =>
      step(site, signal, { agree, say }, async (driver) => {
        const { control, at } = await spot(site, ref, name)
        await driver.ask('point', { ...control.at!, press: how !== 'hover' })
        await wait(280, signal)
        await driver.press(at, how, signal)
      }),
    async fill(site: Site, { ref, name, value }: Work<'fill'>, signal: AbortSignal) {
      const reply = await step(site, signal, {}, async (driver) => {
        const control = await driver.ask('control', ref)
        if (!control || control.name !== name) throw Error('The control has changed. Read the page again.')
        if (control.at) await driver.ask('point', { ...control.at, press: true })
        const filled = await driver.ask('fill', ref, value)
        if ('trouble' in filled)
          throw Error(
            filled.trouble === 'gone' ? 'The control is gone. Read the page again.' : filled.trouble
          )
        if (filled.how === 'file') throw Error('Use browser_attach for files.')
        if (filled.how === 'press') {
          const { at } = await spot(site, ref, name)
          await driver.press(at, 'click', signal)
        }
        if (filled.how !== 'type') return
        if (value) await driver.write(value)
        else await driver.key(keyOf('Backspace')!)
      })
      const { driver } = site.used
      if (!shared(site)) return reply
      return { ...reply, value: await driver?.ask('value', ref).catch(() => undefined) }
    },
    async key(site: Site, { key, agree }: Work<'key'>, signal: AbortSignal) {
      const known = keyOf(key)
      if (!known) throw Error('There is no such key. Write it like Enter, Escape, ArrowDown or Control+a.')
      return step(site, signal, { agree }, (driver) => driver.key(known))
    },
    async scroll(site: Site, { ref, to }: Work<'scroll'>, signal: AbortSignal) {
      const { driver } = await begin(site)
      if (!(await driver.ask('scroll', ref, to))) throw Error('The control is gone. Read the page again.')
      await wait(200, signal)
      return done(site)
    },
    async wait(site: Site, { text, gone, ms }: Work<'wait'>, signal: AbortSignal) {
      const { entry } = await begin(site)
      const until = Date.now() + ms
      while (Date.now() < until && !entry.wc.isDestroyed()) {
        if (!shared(site)) return done(site)
        if (text) {
          const there = await driverOf(entry, site.used)
            .ask('says', text)
            .catch(() => !!gone)
          if (there !== !!gone) return done(site, { value: 'yes' })
        }
        await wait(Math.min(250, Math.max(0, until - Date.now())), signal)
      }
      return done(site, { value: text ? 'no' : 'yes' })
    },
    async picture(site: Site, { ref, width }: Work<'picture'>, signal: AbortSignal): Promise<Picture> {
      const { driver, entry, wc } = await begin(site)
      const own = width && !entry.screen
      if (own) {
        await driver.size({ width, height: width < 600 ? 844 : 900 })
        await wait(500, signal)
      }
      try {
        const area = ref === undefined ? undefined : await driver.ask('area', ref)
        if (ref !== undefined && !area) throw Error('The control is gone. Read the page again.')
        await driver.ask('point')
        await wait(80, signal)
        const taken = await Promise.race([
          wc.capturePage(undefined, { stayHidden: true }),
          wait(6000, signal).then((): NativeImage | undefined => undefined)
        ])
        if (!taken || taken.isEmpty()) throw Error('No picture could be taken.')
        const full = taken.getSize()
        const inner = await driver.ask('seen')
        const scale = inner?.width ? full.width / inner.width : 1
        const part = area && {
          x: Math.max(0, Math.floor((area.x - 12) * scale)),
          y: Math.max(0, Math.floor((area.y - 12) * scale)),
          width: Math.ceil((area.width + 24) * scale),
          height: Math.ceil((area.height + 24) * scale)
        }
        if (part) {
          part.width = Math.min(part.width, full.width - part.x)
          part.height = Math.min(part.height, full.height - part.y)
        }
        const cut = part && part.width > 0 && part.height > 0 ? taken.crop(part) : taken
        const size = cut.getSize()
        const image = size.width > 1280 ? cut.resize({ width: 1280 }) : cut
        return { data: image.toJPEG(80).toString('base64'), ...image.getSize() }
      } finally {
        if (own && site.used.driver === driver) await driver.size(!site.placed)
      }
    },
    attach: (site: Site, { ref, files }: Work<'attach'>, signal: AbortSignal) =>
      step(site, signal, {}, async (driver) => {
        const at = ref ?? site.used.wants
        if (at === undefined) throw Error('Name the control for files.')
        site.used.wants = undefined
        await driver.attach(at, files)
      }),
    console: async (site: Site) => site.used.logs
  }

  async function open({ sid, url, page }: Work<'open'>, signal: AbortSignal) {
    if (!openable(url)) throw Error('Only addresses that begin with http:// or https:// can be opened.')
    let site = page === undefined ? undefined : await desk.find(sid, page)
    // Its own page may go on from anywhere. It begins anew in the place for agents.
    if (page !== undefined && (!site || !(shared(site) || (site.agent && !site.secret))))
      throw Error(missing(page))
    if (site?.hand === 'held') throw Error('Held')
    if (!site) {
      if (desk.of(sid).filter((x) => x.agent).length >= MOST)
        throw Error('Too many pages are open. Close one with browser_go first.')
      site = desk.create(sid, url)
    }
    const stop = () => first(site!).wc.isDestroyed() || first(site!).wc.stop()
    signal.addEventListener('abort', stop, { once: true })
    try {
      const at = await Promise.race([desk.visit(site, url), wait(LOAD, signal).then(() => undefined)])
      site = at ?? (await desk.find(sid, site.page)) ?? site
    } finally {
      signal.removeEventListener('abort', stop)
    }
    if (!shared(site)) return done(site)
    await begin(site)
    return done(site)
  }
  const missing = (page: number) => `There is no page ${page} for you. browser_pages tells which there are.`

  return {
    take,
    sees: shared,
    /** Whether what the page does now comes from the agent. */
    drives: (site: Site) => !!site.used.driver?.driving || Date.now() - site.used.drove < 800,
    async work(work: PageWork, signal: AbortSignal): Promise<unknown> {
      const { sid } = work
      if (work.do === 'pages') return desk.of(sid).filter(shared).map(seen)
      if (work.do === 'end') {
        for (const site of desk.of(sid)) if (site.hand || site.used.driver) take(site, 'end')
        return
      }
      if (work.do === 'open') return open(work, signal)
      const site = await desk.find(sid, work.page)
      const closes = site?.agent && work.do === 'go' && work.to === 'close'
      if (!site || !(shared(site) || closes)) throw Error(missing(work.page))
      if ('origin' in work && originOf(first(site).wc.getURL()) !== work.origin) throw Error('Moved')
      const stop = new AbortController()
      if (!['now', 'free', 'release'].includes(work.do)) site.used.stop = stop
      const act = works[work.do] as (site: Site, work: PageWork, signal: AbortSignal) => Promise<unknown>
      try {
        return await act(site, work, AbortSignal.any([signal, stop.signal]))
      } catch (e) {
        // Whatever failed, it failed because the person took the page.
        if (site.hand === 'held') throw Error('Held')
        if (signal.aborted) throw Error('Stopped')
        throw e
      }
    }
  }
}
