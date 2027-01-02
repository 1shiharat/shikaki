import type Electron from 'electron'
import { execFileSync } from 'node:child_process'
import { lstatSync, readdirSync, readFileSync, unlinkSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import type { Download, DownloadAction } from '../../shared/browser'

/** What this file does itself. Opening and showing a file belongs to the system. */
type Act = Exclude<DownloadAction, 'open' | 'reveal' | 'clear'>

const MAX_ITEMS = 200
const MAX_NAME_BYTES = 200
const THROTTLE_MS = 200

const reservedWindows = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i
const finishedState = z.enum(['done', 'failed', 'cancelled'])

const storedDownload = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  url: z.string(),
  file: z.string().min(1),
  size: z.number().int().nonnegative(),
  got: z.number().int().nonnegative(),
  state: finishedState,
  began: z.number().finite(),
  ended: z.number().finite().optional()
})

const storedList = z.array(storedDownload)

type ActiveDownload = {
  item: Electron.DownloadItem
  dir: string
  owned: boolean
  /** It came whole before it could be stopped, and still waits for the person. */
  whole?: boolean
  onUpdated: (event: Electron.Event, state: 'progressing' | 'interrupted') => void
  onDone: (event: Electron.Event, state: 'completed' | 'cancelled' | 'interrupted') => void
}

let tempSeq = 0

function isFinished(state: Download['state']): boolean {
  return state === 'done' || state === 'failed' || state === 'cancelled'
}

function normalizeKey(name: string): string {
  return name.normalize('NFC').toLowerCase()
}

function truncateUtf8(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return ''
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  let out = ''
  let bytes = 0
  for (const ch of text) {
    const len = Buffer.byteLength(ch, 'utf8')
    if (bytes + len > maxBytes) break
    out += ch
    bytes += len
  }
  return out
}

function neutralizeReserved(name: string): string {
  const firstDot = name.indexOf('.')
  const head = (firstDot === -1 ? name : name.slice(0, firstDot)).trimEnd()
  if (!reservedWindows.test(head)) return name
  const tail = firstDot === -1 ? '' : name.slice(firstDot).replace(/[.\s]+$/, '')
  return 'download' + tail
}

function fitNameBytes(name: string, maxBytes: number, suffix = ''): string {
  const suffixBytes = Buffer.byteLength(suffix, 'utf8')
  const dot = name.lastIndexOf('.')
  const hasExt = dot > 0 && dot < name.length - 1
  if (hasExt) {
    const stem = name.slice(0, dot)
    const ext = name.slice(dot)
    const extBytes = Buffer.byteLength(ext, 'utf8')
    if (extBytes + suffixBytes < maxBytes) {
      const budget = maxBytes - extBytes - suffixBytes
      const cut = truncateUtf8(stem, budget).replace(/[.\s]+$/, '')
      const safeStem = cut || (Buffer.byteLength('download', 'utf8') <= budget ? 'download' : '')
      if (safeStem) return neutralizeReserved(safeStem + suffix + ext)
    }
  }
  const cut = truncateUtf8(name, maxBytes - suffixBytes).replace(/[.\s]+$/, '') || 'download'
  return neutralizeReserved(cut + suffix)
}

function sanitizeFilename(raw: string): string {
  // Strip C0/C1 controls and Unicode bidirectional control characters before inspecting segments.
  const withoutControls = raw.replace(
    /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    ''
  )
  const base = withoutControls.split(/[/\\]/).filter(Boolean).pop() ?? ''
  let clean = base
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '')
  clean = neutralizeReserved(clean)
  if (!clean) clean = 'download'
  return fitNameBytes(clean, MAX_NAME_BYTES)
}

function existingNames(dir: string): string[] {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

function pickUniqueName(dir: string, base: string, activeNames: Set<string>): string {
  const taken = new Set<string>(activeNames)
  for (const entry of existingNames(dir)) taken.add(normalizeKey(entry))
  if (!taken.has(normalizeKey(base))) return base
  for (let n = 1; ; n++) {
    const candidate = fitNameBytes(base, MAX_NAME_BYTES, ` (${n})`)
    if (!taken.has(normalizeKey(candidate))) return candidate
  }
}

function removePartial(file: string): void {
  try {
    if (lstatSync(file).isFile()) unlinkSync(file)
  } catch {
    return
  }
}

/**
 * Tells macOS that a file came from elsewhere, so that the system checks a program before it starts.
 * Browsers do this themselves, and Electron leaves it to the app.
 */
export function fromOutside(file: string, platform: string = process.platform): void {
  if (platform !== 'darwin') return
  const at = Math.floor(Date.now() / 1000).toString(16)
  try {
    const mark = `0081;${at};Shikaki;`
    execFileSync('/usr/bin/xattr', ['-w', 'com.apple.quarantine', mark, file], {
      timeout: 2000,
      stdio: 'ignore'
    })
  } catch {
    // A disk of another kind may not keep it. Opening still asks when the file may start something.
    return
  }
}

function loadStore(store: string): Download[] {
  try {
    const raw = readFileSync(store, 'utf8')
    const parsed = storedList.safeParse(JSON.parse(raw))
    if (!parsed.success) return []
    return parsed.data.slice(0, MAX_ITEMS)
  } catch {
    return []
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

export function downloads(options: {
  folder: () => string
  store: string
  changed: (list: Download[]) => void
}): {
  /** Called inside `will-download`. `hold` pauses it until the person keeps it: nobody asked for it by hand. */
  /** What comes from a `secret` page is listed, but never written down. */
  take(item: Electron.DownloadItem, hold: boolean, secret?: boolean): void
  act(id: number, action: Act): void
  list(): Download[]
  running(): number
  clear(): void
  forgetSecret(): void
  close(): Promise<void>
} {
  const entries: Download[] = loadStore(options.store)
  const active = new Map<number, ActiveDownload>()
  let nextId = entries.reduce((max, e) => Math.max(max, e.id), 0) + 1
  let lastNotify = -THROTTLE_MS
  let notifyTimer: ReturnType<typeof setTimeout> | undefined
  let writing: Promise<void> | null = null
  let needWrite = false

  function snapshot(): Download[] {
    return entries.slice(0, MAX_ITEMS).map((e) => ({ ...e }))
  }

  function trimEntries(): void {
    for (let i = entries.length - 1; entries.length > MAX_ITEMS && i >= 0; i--) {
      if (isFinished(entries[i].state)) entries.splice(i, 1)
    }
  }

  function notifyNow(): void {
    if (notifyTimer) {
      clearTimeout(notifyTimer)
      notifyTimer = undefined
    }
    lastNotify = Date.now()
    options.changed(snapshot())
  }

  function notifyThrottled(): void {
    const elapsed = Date.now() - lastNotify
    if (elapsed >= THROTTLE_MS) {
      notifyNow()
      return
    }
    if (!notifyTimer) {
      notifyTimer = setTimeout(() => {
        notifyTimer = undefined
        lastNotify = Date.now()
        options.changed(snapshot())
      }, THROTTLE_MS - elapsed)
    }
  }

  function pumpWrite(): Promise<void> {
    if (writing) return writing
    writing = (async () => {
      while (needWrite) {
        needWrite = false
        const finished = entries.filter((e) => isFinished(e.state) && !e.secret).slice(0, MAX_ITEMS)
        try {
          await writeAtomic(options.store, JSON.stringify(finished))
        } catch {
          return
        }
      }
    })().finally(() => {
      writing = null
    })
    return writing
  }

  function saveStore(): void {
    needWrite = true
    void pumpWrite()
  }

  function detach(id: number): ActiveDownload | undefined {
    const record = active.get(id)
    if (!record) return undefined
    active.delete(id)
    record.item.off('updated', record.onUpdated)
    record.item.off('done', record.onDone)
    return record
  }

  function cancelEntry(entry: Download, notify: boolean): boolean {
    if (isFinished(entry.state)) return false
    const record = detach(entry.id)
    entry.state = 'cancelled'
    entry.ended = Date.now()
    if (record) {
      record.item.cancel()
      if (record.owned) removePartial(entry.file)
    }
    saveStore()
    if (notify) notifyNow()
    return true
  }

  function take(item: Electron.DownloadItem, hold: boolean, secret = false): void {
    const dir = options.folder()
    const activeInDir = new Set<string>()
    for (const [id, rec] of active) {
      if (rec.dir !== dir) continue
      const existing = entries.find((e) => e.id === id)
      if (existing) activeInDir.add(normalizeKey(existing.name))
    }
    const base = sanitizeFilename(item.getFilename())
    const name = pickUniqueName(dir, base, activeInDir)
    const file = join(dir, name)
    // Electron requires setSavePath to run synchronously inside will-download.
    item.setSavePath(file)
    if (hold) item.pause()

    const id = nextId++
    const entry: Download = {
      id,
      name,
      url: item.getURL(),
      file,
      size: Math.max(0, item.getTotalBytes() || 0),
      got: Math.max(0, item.getReceivedBytes() || 0),
      state: hold ? 'held' : 'running',
      began: Date.now(),
      ...(secret && { secret })
    }
    entries.unshift(entry)
    trimEntries()

    const onUpdated = (_event: Electron.Event, state: 'progressing' | 'interrupted'): void => {
      if (!active.has(id) || isFinished(entry.state)) return
      entry.got = Math.max(0, item.getReceivedBytes() || 0)
      entry.size = Math.max(0, item.getTotalBytes() || 0)
      const prev = entry.state

      if (state === 'interrupted') {
        if (item.canResume()) {
          if (entry.state !== 'held') entry.state = 'paused'
        } else {
          detach(id)
          entry.state = 'failed'
          entry.ended = Date.now()
          saveStore()
          notifyNow()
          return
        }
      } else if (entry.state !== 'held') {
        entry.state = item.isPaused() ? 'paused' : 'running'
      }

      if (entry.state !== prev) notifyNow()
      else notifyThrottled()
    }

    const onDone = (_event: Electron.Event, state: 'completed' | 'cancelled' | 'interrupted'): void => {
      const held = active.get(id)
      if (held && state === 'completed' && entry.state === 'held') {
        // A small file may be there before the pause counts, as seen on Windows. Nobody has agreed to it yet.
        held.whole = true
        entry.got = entry.size = Math.max(0, item.getReceivedBytes() || 0)
        fromOutside(entry.file)
        return notifyNow()
      }
      const record = detach(id)
      if (!record || isFinished(entry.state)) return
      entry.got = Math.max(0, item.getReceivedBytes() || 0)
      entry.size = Math.max(0, item.getTotalBytes() || 0)
      entry.ended = Date.now()
      if (state === 'completed') {
        fromOutside(entry.file)
        entry.state = 'done'
      } else if (state === 'cancelled') {
        entry.state = 'cancelled'
        if (record.owned) removePartial(entry.file)
      } else {
        entry.state = 'failed'
      }
      saveStore()
      notifyNow()
    }

    active.set(id, { item, dir, owned: true, onUpdated, onDone })
    item.on('updated', onUpdated)
    item.on('done', onDone)
    notifyNow()
  }

  function act(id: number, action: Act): void {
    const index = entries.findIndex((e) => e.id === id)
    if (index === -1) return
    const entry = entries[index]
    const record = active.get(id)

    switch (action) {
      case 'keep':
        if (entry.state !== 'held' || !record) return
        if (record.whole) {
          detach(id)
          entry.state = 'done'
          entry.ended = Date.now()
          saveStore()
          notifyNow()
          return
        }
        entry.state = 'running'
        record.item.resume()
        notifyNow()
        return
      case 'pause':
        if (entry.state !== 'running' || !record) return
        entry.state = 'paused'
        record.item.pause()
        notifyNow()
        return
      case 'resume':
        if (entry.state !== 'paused' || !record || !record.item.canResume()) return
        entry.state = 'running'
        record.item.resume()
        notifyNow()
        return
      case 'cancel':
        cancelEntry(entry, true)
        return
      case 'forget':
        if (!isFinished(entry.state)) return
        entries.splice(index, 1)
        saveStore()
        notifyNow()
        return
    }
  }

  function list(): Download[] {
    return snapshot()
  }

  function running(): number {
    let count = 0
    for (const entry of entries) {
      if (entry.state === 'running') count++
    }
    return count
  }

  function clear(): void {
    let removed = false
    for (let i = entries.length - 1; i >= 0; i--) {
      if (isFinished(entries[i].state)) {
        entries.splice(i, 1)
        removed = true
      }
    }
    if (!removed) return
    saveStore()
    notifyNow()
  }

  /** The files stay where they are. One that is still coming is stopped, because its page is gone. */
  function forgetSecret(): void {
    const gone = entries.filter((e) => e.secret)
    if (!gone.length) return
    for (const entry of gone) {
      cancelEntry(entry, false)
      entries.splice(entries.indexOf(entry), 1)
    }
    notifyNow()
  }

  async function close(): Promise<void> {
    if (notifyTimer) {
      clearTimeout(notifyTimer)
      notifyTimer = undefined
    }
    let cancelledAny = false
    for (const entry of entries) {
      if (cancelEntry(entry, false)) cancelledAny = true
    }
    if (cancelledAny) notifyNow()
    needWrite = true
    while (writing || needWrite) {
      if (writing) await writing
      if (needWrite) await pumpWrite()
    }
  }

  return { take, act, list, running, clear, forgetSecret, close }
}
