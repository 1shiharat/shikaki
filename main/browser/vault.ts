import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { guarded, type Written } from '../../core/browser/logins'
import type { SavedLogin } from '../../shared/browser'

type Kept = SavedLogin & { password: string }
type Box = { last: number; off: boolean; logins: Kept[]; never: string[] }
/** Locks and opens text with the key the system keeps for this app. */
export type Keeper = {
  ready: () => boolean
  lock: (text: string) => Buffer
  unlock: (data: Buffer) => string
}
export type Vault = ReturnType<typeof vault>
const MOST = 5000

/**
 * Names and passwords of sites, in one locked file. Whatever leaves here for the window has no password in
 * it. A file that cannot be opened is never written over, because the key may only be away for now.
 */
export function vault(file: string, keeper: Keeper) {
  let box: Box | undefined
  let gone: Kept[] = []

  function read(): Box {
    if (box) return box
    // The key is only asked for once there is something to open, as some systems ask the person about it.
    if (!existsSync(file)) return (box = { last: 0, off: false, logins: [], never: [] })
    try {
      const found = JSON.parse(keeper.unlock(readFileSync(file))) as Partial<Box>
      if (!Array.isArray(found.logins) || !Array.isArray(found.never)) throw Error()
      box = { last: found.last ?? 0, off: !!found.off, logins: found.logins, never: found.never }
      return box
    } catch {
      throw Error('Locked')
    }
  }
  /** The change counts only once it is on the disk. */
  function write(change: (next: Box) => void) {
    if (!keeper.ready()) throw Error('NoKey')
    const next = structuredClone(read())
    change(next)
    const beside = file + '.new'
    writeFileSync(beside, keeper.lock(JSON.stringify(next)), { mode: 0o600 })
    chmodSync(beside, 0o600)
    renameSync(beside, file)
    box = next
  }
  const seen = ({ id, site, user, realm, made, used }: Kept): SavedLogin => ({
    id,
    site,
    user,
    made,
    used,
    ...(realm !== undefined && { realm })
  })
  const same = (a: Pick<Kept, 'site' | 'user' | 'realm'>, b: Pick<Kept, 'site' | 'user' | 'realm'>) =>
    a.site === b.site && a.user === b.user && a.realm === b.realm
  function put(next: Box, { site, user, password, realm }: Written & { realm?: string }, at: number) {
    const old = next.logins.find((x) => same(x, { site, user, realm }))
    if (old?.password === password) return false
    if (old) Object.assign(old, { password, made: at })
    else if (next.logins.length >= MOST) throw Error('Full')
    else
      next.logins.push({
        id: ++next.last,
        site,
        user,
        password,
        made: at,
        used: 0,
        ...(realm !== undefined && { realm })
      })
    return true
  }
  const of = (site: string, realm?: string) =>
    read()
      .logins.filter((x) => x.site === site && x.realm === realm)
      .sort((a, b) => b.used - a.used || b.made - a.made)

  return {
    /** Why nothing can be kept, or nothing. */
    trouble(): 'NoKey' | 'Locked' | undefined {
      if (!keeper.ready()) return 'NoKey'
      try {
        read()
      } catch {
        return 'Locked'
      }
    },
    list: () => read().logins.map(seen),
    of: (site: string, realm?: string) => of(site, realm).map(seen),
    never: () => read().never,
    get off() {
      return read().off
    },
    /** Only for the page it belongs to, or once the person has shown who they are. */
    open(id: number): Kept {
      const found = read().logins.find((x) => x.id === id)
      if (!found) throw Error('Missing')
      return found
    },
    /** What to ask about something that was just typed, or nothing. */
    news({ site, user, password, realm }: Written & { realm?: string }): 'new' | 'changed' | undefined {
      const { off, never } = read()
      if (off || !password || !guarded(site) || never.includes(site)) return
      const old = of(site, realm).find((x) => x.user === user)
      if (old?.password === password) return
      // Without a name, a password that is known here already is no news.
      if (!user && of(site, realm).some((x) => x.password === password)) return
      return old ? 'changed' : 'new'
    },
    keep(login: Written & { realm?: string }) {
      if (!guarded(login.site) || !login.password) throw Error('Unsafe')
      write((next) => put(next, login, Date.now()))
    },
    used(id: number) {
      write((next) => {
        const found = next.logins.find((x) => x.id === id)
        if (found) found.used = Date.now()
      })
    },
    change(id: number, { user, password }: { user: string; password?: string }) {
      write((next) => {
        const found = next.logins.find((x) => x.id === id)
        if (!found) throw Error('Missing')
        if (next.logins.some((x) => x.id !== id && same(x, { ...found, user }))) throw Error('Twice')
        found.user = user
        if (password) found.password = password
      })
    },
    remove(id: number) {
      write((next) => {
        gone = next.logins.filter((x) => x.id === id)
        next.logins = next.logins.filter((x) => x.id !== id)
      })
    },
    /** Undoes the last removal. */
    back() {
      write((next) => next.logins.push(...gone.filter((x) => !next.logins.some((y) => y.id === x.id))))
      gone = []
    },
    turn(off: boolean) {
      write((next) => {
        next.off = off
      })
    },
    ask(site: string, never: boolean) {
      write((next) => {
        next.never = next.never.filter((x) => x !== site)
        if (never) next.never.push(site)
      })
    },
    /** Adds many at once. What is here already stays, because it may be newer. */
    bring(list: (Written & { realm?: string })[]) {
      let added = 0
      let same = 0
      let full = false
      write((next) => {
        const known = new Map(next.logins.map((x) => [JSON.stringify([x.site, x.user, x.realm]), x.password]))
        for (const login of list) {
          const key = JSON.stringify([login.site, login.user, login.realm])
          if (known.get(key) === login.password) same++
          if (known.has(key) || !guarded(login.site) || !login.password) continue
          if (next.logins.length >= MOST) {
            full = true
            break
          }
          known.set(key, login.password)
          put(next, login, Date.now())
          added++
        }
      })
      // Those that were left out for a reason the person should know.
      return { added, full, left: list.length - added - same }
    },
    all: () => read().logins.map(({ site, user, password }) => ({ site, user, password })),
    /** Also the way out when the file cannot be opened any more. */
    clear() {
      rmSync(file, { force: true })
      rmSync(file + '.new', { force: true })
      box = undefined
      gone = []
    }
  }
}
