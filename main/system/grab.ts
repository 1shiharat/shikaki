import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { app, clipboard, desktopCapturer, nativeImage, shell, systemPreferences } from 'electron'
import type { Grabbed } from '../../shared/presence'

const largest = 2000
/** Small enough to be sent along, and still sharp enough to be read. */
export function fitPicture(image: Electron.NativeImage) {
  const { width, height } = image.getSize()
  const by = largest / Math.max(width, height)
  const small =
    by < 1
      ? image.resize({ width: Math.round(width * by), height: Math.round(height * by), quality: 'best' })
      : image
  const url = small.toDataURL()
  return url.length < 2600000 ? url : 'data:image/jpeg;base64,' + small.toJPEG(85).toString('base64')
}
/** Tests take their own tool, so that nobody's screen is ever photographed by them. */
const double = () => (app.isPackaged ? undefined : process.env.SHIKAKI_TEST_CAPTURE)
const rest = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

async function onMac(): Promise<Grabbed> {
  const tool = double()
  if (!tool && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
    // Asking once puts the app into the list of the system, where the person can allow it.
    await desktopCapturer
      .getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } })
      .catch(() => [])
    return { trouble: 'denied' }
  }
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'shikaki-grab-'))
  const file = path.join(dir, 'part.png')
  try {
    // The system draws the cross-hair, and lets one choose a window as well.
    const failed = await new Promise<boolean>((ok) =>
      execFile(tool ?? '/usr/sbin/screencapture', ['-i', '-x', '-t', 'png', file], (e) => ok(!!e))
    )
    if (!fs.existsSync(file)) return failed ? { trouble: 'denied' } : {}
    const image = nativeImage.createFromPath(file)
    return image.isEmpty() ? { trouble: 'missing' } : { picture: fitPicture(image) }
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true })
  }
}
async function copied() {
  for (const item of await clipboard.read().catch(() => []))
    if (item.types.includes('image/png'))
      return Buffer.from(await (await item.getType('image/png')).arrayBuffer())
}
/** Windows has a tool of its own, which leaves the picture in the clipboard. */
async function onWindows(signal: AbortSignal): Promise<Grabbed> {
  const before = await copied()
  await shell.openExternal('ms-screenclip:')
  for (let i = 0; i < 240 && !signal.aborted; i++) {
    await rest(250)
    const now = await copied()
    if (now && !before?.equals(now)) return { picture: fitPicture(nativeImage.createFromBuffer(now)) }
  }
  return {}
}
let going: AbortController | undefined
/** Lets the person choose a part of the screen. Nothing is taken without that choice. */
export async function grab(): Promise<Grabbed> {
  going?.abort()
  const mine = (going = new AbortController())
  if (process.platform === 'darwin') return onMac()
  if (process.platform === 'win32') return onWindows(mine.signal)
  return { trouble: 'missing' }
}
export const allowGrab = () =>
  shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')
