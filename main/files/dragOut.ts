import fs from 'node:fs'
import { app, nativeImage, type BrowserWindow } from 'electron'
import type { Download } from '../../shared/browser'
import { inputs, type Payload } from '../../shared/ipc'

/** Hands files to whatever the person lets go of them over. The window only names them, and never by a path. */
export const dragOut = (
  win: BrowserWindow,
  from: { inFolder: (sid: number, file: string) => Promise<string>; downloads: () => Download[] }
) =>
  [
    inputs.dragOut,
    async (p: Payload<'dragOut'>) => {
      const paths =
        'download' in p
          ? from.downloads().flatMap((x) => (x.id === p.download && x.state === 'done' ? x.file : []))
          : await Promise.all(p.files.map((file) => from.inFolder(p.sid, file).catch(() => '')))
      const files = paths.filter((x) => x && fs.statSync(x, { throwIfNoEntry: false })?.isFile())
      if (!files.length) throw Error('Missing')
      const own = await app.getFileIcon(files[0]).catch(() => undefined)
      // The system refuses to begin without a picture.
      const icon =
        own && !own.isEmpty()
          ? own
          : nativeImage.createFromBitmap(Buffer.alloc(32 * 32 * 4, 0x90), { width: 32, height: 32 })
      if (!win.isDestroyed()) win.webContents.startDrag({ file: files[0], files, icon })
    }
  ] as const
