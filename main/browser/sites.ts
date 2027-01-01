import { readFileSync, renameSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from 'zod'
import { powers, type Power, type SitePowers, type Verdict } from '../../shared/browser'

const MAX_SITES = 2000
const WRITE_WINDOW_MS = 200
const MIN_ZOOM = 0.25
const MAX_ZOOM = 5

const powerSet = new Set<string>(powers)
const verdictSchema = z.enum(['allow', 'block'])

function validOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === origin
  } catch {
    return false
  }
}

const storedPowers = z
  .object({
    camera: verdictSchema.optional(),
    microphone: verdictSchema.optional(),
    location: verdictSchema.optional(),
    notifications: verdictSchema.optional(),
    clipboard: verdictSchema.optional(),
    screen: verdictSchema.optional()
  })
  .strict()

const storedSchema = z
  .object({
    version: z.literal(1),
    sites: z.array(z.object({ origin: z.string().refine(validOrigin), powers: storedPowers }).strict()),
    zoom: z.array(
      z.object({ host: z.string().min(1), factor: z.number().finite().min(MIN_ZOOM).max(MAX_ZOOM) }).strict()
    )
  })
  .strict()

let tempSeq = 0

function isEnoent(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'ENOENT'
}

function quarantine(file: string): void {
  try {
    renameSync(file, `${file}.damaged`)
  } catch {
    return
  }
}

async function writeAtomic(file: string, content: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${++tempSeq}.tmp`
  try {
    await writeFile(tmp, content, 'utf8')
    await rename(tmp, file)
  } catch (err) {
    await rm(tmp, { force: true })
    throw err
  }
}

function normalizeHost(host: string): string {
  return host.trim().toLowerCase()
}

export function sites(file: string): {
  verdict(origin: string, power: Power): Verdict | undefined
  decide(origin: string, power: Power, verdict: Verdict | undefined): void
  zoom(host: string): number
  setZoom(host: string, factor: number): void
  known(): SitePowers[]
  forget(origin?: string): void
  flush(): Promise<void>
} {
  const perms = new Map<string, Map<Power, Verdict>>()
  const zooms = new Map<string, number>()

  let timer: ReturnType<typeof setTimeout> | undefined
  let pending = false
  let needWrite = false
  let writing: Promise<void> | null = null

  function load(): void {
    let raw: string
    try {
      raw = readFileSync(file, 'utf8')
    } catch (err) {
      if (!isEnoent(err)) quarantine(file)
      return
    }
    try {
      const parsed = storedSchema.safeParse(JSON.parse(raw))
      if (!parsed.success) {
        quarantine(file)
        return
      }
      for (const entry of parsed.data.sites.slice(-MAX_SITES)) {
        const map = new Map<Power, Verdict>()
        for (const p of powers) {
          const v = entry.powers[p]
          if (v) map.set(p, v)
        }
        if (map.size > 0) perms.set(entry.origin, map)
      }
      for (const entry of parsed.data.zoom.slice(-MAX_SITES)) {
        const host = normalizeHost(entry.host)
        if (host && entry.factor !== 1) zooms.set(host, entry.factor)
      }
    } catch {
      quarantine(file)
    }
  }

  function serialize(): string {
    const siteList: SitePowers[] = []
    for (const [origin, map] of perms) {
      if (map.size === 0) continue
      const obj: Partial<Record<Power, Verdict>> = {}
      for (const [p, v] of map) obj[p] = v
      siteList.push({ origin, powers: obj })
    }
    const zoomList: { host: string; factor: number }[] = []
    for (const [host, factor] of zooms) {
      if (factor !== 1) zoomList.push({ host, factor })
    }
    return JSON.stringify({ version: 1, sites: siteList, zoom: zoomList })
  }

  function pump(): Promise<void> {
    if (writing) return writing
    writing = (async () => {
      while (needWrite) {
        needWrite = false
        const payload = serialize()
        try {
          await writeAtomic(file, payload)
        } catch {
          return
        }
      }
    })().finally(() => {
      writing = null
    })
    return writing
  }

  function schedule(): void {
    pending = true
    if (timer) return
    timer = setTimeout(() => {
      timer = undefined
      if (!pending) return
      pending = false
      needWrite = true
      void pump()
    }, WRITE_WINDOW_MS)
  }

  function verdict(origin: string, power: Power): Verdict | undefined {
    if (!validOrigin(origin) || !powerSet.has(power)) return undefined
    return perms.get(origin)?.get(power)
  }

  function decide(origin: string, power: Power, decision: Verdict | undefined): void {
    if (!validOrigin(origin) || !powerSet.has(power)) return
    if (decision === undefined) {
      const map = perms.get(origin)
      if (!map || !map.has(power)) return
      map.delete(power)
      if (map.size === 0) perms.delete(origin)
      schedule()
      return
    }
    if (decision !== 'allow' && decision !== 'block') return
    const map = perms.get(origin) ?? new Map<Power, Verdict>()
    // Re-insert so Map iteration order tracks least-recently-decided eviction.
    perms.delete(origin)
    map.set(power, decision)
    perms.set(origin, map)
    while (perms.size > MAX_SITES) {
      const oldest = perms.keys().next().value
      if (oldest === undefined) break
      perms.delete(oldest)
    }
    schedule()
  }

  function zoom(host: string): number {
    const key = normalizeHost(host)
    if (!key) return 1
    return zooms.get(key) ?? 1
  }

  function setZoom(host: string, factor: number): void {
    const key = normalizeHost(host)
    if (!key || !Number.isFinite(factor)) return
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, factor))
    if (clamped === 1) {
      if (zooms.delete(key)) schedule()
      return
    }
    zooms.delete(key)
    zooms.set(key, clamped)
    while (zooms.size > MAX_SITES) {
      const oldest = zooms.keys().next().value
      if (oldest === undefined) break
      zooms.delete(oldest)
    }
    schedule()
  }

  function known(): SitePowers[] {
    const list: SitePowers[] = []
    for (const [origin, map] of perms) {
      if (map.size === 0) continue
      const record: Partial<Record<Power, Verdict>> = {}
      for (const [p, v] of map) record[p] = v
      list.push({ origin, powers: record })
    }
    list.sort((a, b) => (a.origin < b.origin ? -1 : a.origin > b.origin ? 1 : 0))
    return list
  }

  function forget(origin?: string): void {
    if (origin === undefined) {
      if (perms.size === 0 && zooms.size === 0) return
      perms.clear()
      zooms.clear()
      schedule()
      return
    }
    if (!validOrigin(origin)) return
    const removedPerm = perms.delete(origin)
    const removedZoom = zooms.delete(new URL(origin).host.toLowerCase())
    if (removedPerm || removedZoom) schedule()
  }

  async function flush(): Promise<void> {
    if (timer) {
      clearTimeout(timer)
      timer = undefined
    }
    if (pending) {
      pending = false
      needWrite = true
    }
    while (writing || needWrite) {
      if (writing) await writing
      if (needWrite) await pump()
    }
  }

  load()

  return { verdict, decide, zoom, setZoom, known, forget, flush }
}
