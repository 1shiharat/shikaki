import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { mkdir, mkdtemp, rename, rm, statfs, readdir } from 'node:fs/promises'
import { z } from 'zod'
import { channel, feedURL, type Channel, type UpdateAction, type UpdateState } from '../../shared/updates'
import { checkedFile, keyFor, manifest, newer, readRelease, transfer, type Release } from './feed'
import { prepareMac, type Prepared } from './install'

const options = z.object({ auto: z.boolean(), source: channel.optional(), url: feedURL.optional() }).strict()
type Options = z.infer<typeof options>
type Host = {
  home: string
  current: string
  packaged: boolean
  bundled: string
  safe: boolean
  send: (state: UpdateState) => void
  select: () => Promise<Channel | undefined>
  open: (url: string) => Promise<void>
  reveal: (file: string) => void
  close: () => void
}
export const interval = 6 * 60 * 60 * 1000
export class Updates {
  private readonly config: string
  private readonly cache: string
  private prefs: Options = { auto: false }
  // A build that names its own publisher keeps itself current until the user turns that off.
  private undecided = true
  private managed?: Channel
  private state: UpdateState
  private next?: Release
  private link?: string
  private operation?: AbortController
  private pending?: Prepared
  private clock?: NodeJS.Timeout
  private stopped = false
  private lastAttempt = 0
  private readonly rollback = process.argv.includes('--update-rollback')
  constructor(private host: Host) {
    this.config = join(host.home, 'updates.json')
    this.cache = join(host.home, 'updates')
    this.state = {
      current: host.current,
      platform: process.platform + '-' + process.arch,
      canReplace: host.packaged && process.platform === 'darwin',
      managed: false,
      url: '',
      auto: false,
      phase: 'idle'
    }
    try {
      if (existsSync(host.bundled)) {
        this.managed = channel.parse(JSON.parse(readFileSync(host.bundled, 'utf8')))
        keyFor(this.managed)
      }
      if (existsSync(this.config)) {
        this.undecided = false
        this.prefs = options.parse(JSON.parse(readFileSync(this.config, 'utf8')))
      }
      this.reset()
      if (process.argv.includes('--update-rollback'))
        this.emit({ phase: 'failed', error: 'updateInstallError' })
    } catch {
      this.prefs = { auto: false }
      this.state = { ...this.state, phase: 'failed', error: 'updateConfigError' }
    }
  }
  private get source() {
    return this.managed || this.prefs.source
  }
  private reset() {
    const source = this.source
    this.next = undefined
    this.link = undefined
    this.state = {
      current: this.state.current,
      platform: this.state.platform,
      canReplace: this.state.canReplace,
      managed: !!this.managed,
      url: source?.url || this.prefs.url || '',
      fingerprint: source ? keyFor(source).fingerprint : undefined,
      auto:
        !!source &&
        ((!!this.managed && this.undecided) ||
          (this.prefs.auto &&
            this.prefs.source?.url === source.url &&
            this.prefs.source.publicKey === source.publicKey)),
      phase: 'idle'
    }
  }
  private emit(patch: Partial<UpdateState>) {
    this.state = { ...this.state, ...patch }
    if (!this.stopped) this.host.send(this.state)
  }
  private save(prefs: Options) {
    const tmp = this.config + '.tmp'
    writeFileSync(tmp, JSON.stringify(options.parse(prefs)), { mode: 0o600 })
    renameSync(tmp, this.config)
    this.undecided = false
    this.prefs = prefs
    this.reset()
    this.emit({})
  }
  private async cleanCache() {
    if (!existsSync(this.cache)) return
    for (const entry of await readdir(this.cache, { withFileTypes: true })) {
      const partial = entry.isDirectory() && /^partial-[A-Za-z0-9]{6}$/.test(entry.name)
      const match = entry.name.match(
        /^Shikaki-(\d{1,8}\.\d{1,8}\.\d{1,8})-(darwin|linux|win32)-(arm64|x64)\.(zip|exe|AppImage)$/
      )
      if (partial || (entry.isFile() && match && !newer(match[1], this.state.current)))
        await rm(join(this.cache, entry.name), { recursive: partial, force: true })
    }
  }
  start() {
    void this.cleanCache().catch(() => undefined)
    if (this.host.safe || process.argv.includes('--update-rollback')) return
    this.clock = setInterval(() => this.tick(), 60000)
    this.clock.unref()
    this.tick()
  }
  tick() {
    if (
      !this.rollback &&
      !this.host.safe &&
      !this.stopped &&
      this.state.auto &&
      !this.operation &&
      !this.pending &&
      Date.now() - this.lastAttempt >= interval - 1000
    )
      void this.handle({ action: 'check' })
  }
  stop() {
    this.stopped = true
    clearInterval(this.clock)
    this.operation?.abort()
  }
  async cancelled() {
    const update = this.pending
    if (!update) return
    this.pending = undefined
    this.emit({ phase: 'ready' })
    await update.cancel()
  }
  /** Every way out of the app ends here. The replacement helper starts once, and waits for this process. */
  async afterClose() {
    const update = this.pending
    this.pending = undefined
    await update?.launch()
  }
  private file(r: Release) {
    const suffix =
      process.platform === 'darwin' ? '.zip' : process.platform === 'win32' ? '.exe' : '.AppImage'
    return join(this.cache, 'Shikaki-' + r.version + '-' + this.state.platform + suffix)
  }
  private async download(release: Release, signal: AbortSignal) {
    const file = this.file(release)
    await mkdir(this.cache, { recursive: true, mode: 0o700 })
    if (!(await checkedFile(file, release))) {
      const disk = await statfs(this.cache)
      if (disk.bavail * disk.bsize < release.size * 4 + 512 * 1024 ** 2) throw Error('Space')
      const work = await mkdtemp(join(this.cache, 'partial-'))
      const tmp = join(work, 'package')
      try {
        this.emit({ phase: 'downloading', bytes: 0 })
        let last = 0
        await transfer(tmp, release, signal, (bytes) => {
          if (Date.now() - last > 250) {
            last = Date.now()
            this.emit({ bytes })
          }
        })
        signal.throwIfAborted()
        await rename(tmp, file)
      } finally {
        await rm(work, { recursive: true, force: true })
      }
    }
    signal.throwIfAborted()
    this.emit({ phase: 'ready', bytes: release.size })
  }
  async handle(request: UpdateAction): Promise<UpdateState> {
    const action = request.action
    if (action === 'status' || this.stopped || this.pending) return this.state
    if (action === 'cancel' || (action === 'auto' && !request.enabled)) this.operation?.abort()
    if (action === 'cancel') return this.state
    if (this.operation && action !== 'auto') return this.state
    if (action === 'auto' && this.operation && request.enabled) return this.state
    const controller = new AbortController()
    this.operation = controller
    const signal = controller.signal
    let failure: UpdateState['error'] = 'updateConfigError'
    try {
      if (action === 'reset' && !this.managed) this.save({ auto: false })
      if (action === 'import' && !this.managed) {
        const source = await this.host.select()
        if (source) {
          keyFor(source)
          this.save({ source, auto: false })
        }
      }
      if (action === 'auto' && this.source) {
        this.save({ auto: request.enabled, source: this.source })
      }
      if (action === 'check' || (action === 'auto' && request.enabled && this.source)) {
        if (request.action === 'check' && request.url && !this.source && request.url !== this.state.url)
          this.save({ auto: false, url: request.url })
        if (!this.state.url) return this.state
        this.reset()
        this.lastAttempt = Date.now()
        this.emit({ phase: 'checking' })
        failure = 'updateNetwork'
        const raw = await manifest(this.state.url, signal, !!this.source)
        signal.throwIfAborted()
        failure = 'updateInvalid'
        const { info, release } = readRelease(
          JSON.parse(raw),
          this.state.url,
          this.source,
          this.state.platform
        )
        const available = newer(info.version, this.state.current)
        const scheduled = available && release && release.starts > Date.now()
        if (available && !scheduled) {
          this.next = release
          this.link = info.url
        }
        this.emit({
          phase: scheduled ? 'scheduled' : available ? 'available' : 'latest',
          version: info.version,
          notes: info.notes,
          checked: Date.now(),
          starts: release?.starts,
          size: release?.size
        })
        if (this.next && (this.state.auto || (await checkedFile(this.file(this.next), this.next)))) {
          signal.throwIfAborted()
          failure = 'updateNetwork'
          await this.download(this.next, signal)
        }
      } else if (action === 'open' && !this.source && this.link) {
        await this.host.open(this.link)
      } else if (this.next && (action === 'download' || action === 'install')) {
        const release = this.next
        failure = 'updateInvalid'
        if (Date.now() < release.starts || release.expires <= Date.now()) throw Error('Time')
        if (action === 'download') {
          failure = 'updateNetwork'
          await this.download(release, signal)
        } else if (this.state.phase === 'ready') {
          const file = this.file(release)
          if (!(await checkedFile(file, release))) throw Error('Integrity')
          if (!this.state.canReplace) {
            this.host.reveal(file)
            return this.state
          }
          failure = 'updateInstallError'
          this.emit({ phase: 'installing' })
          const prepared = await prepareMac(file, release, process.execPath, this.host.home)
          if (signal.aborted) {
            await prepared.cancel()
            return this.state
          }
          this.pending = prepared
          this.host.close()
        }
      }
    } catch (error) {
      if (this.operation === controller) {
        if (signal.aborted) this.emit({ phase: this.next ? 'available' : 'idle', bytes: 0 })
        else
          this.emit({
            phase: 'failed',
            error:
              error instanceof Error && error.message === 'Space'
                ? 'updateStorage'
                : error instanceof Error && ['Length', 'Integrity'].includes(error.message)
                  ? 'updateInvalid'
                  : failure
          })
      }
    } finally {
      if (this.operation === controller) this.operation = undefined
    }
    return this.state
  }
}
