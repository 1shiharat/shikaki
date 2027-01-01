import fs from 'node:fs'
import path from 'node:path'
import { dialog, shell, type BrowserWindow } from 'electron'
import { inputs, type Payload } from '../../shared/ipc'
import { asWritten } from './documents'
import { startsProgram } from './programs'

/** What is done with a file outside of this app: show where it is, open it there, keep a copy of it. */
export function outward(win: BrowserWindow, inFolder: (sid: number, file: string) => Promise<string>) {
  async function saveCopy({ sid, file, name, body }: Payload<'saveCopy'>) {
    const source = file ? await inFolder(sid, file) : ''
    const root = await inFolder(sid, '.')
    const { filePath, canceled } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(source ? path.dirname(source) : root, path.basename(name || source))
    })
    if (canceled || !filePath) return {}
    const real = fs.existsSync(filePath) ? fs.realpathSync(filePath) : filePath
    // A copy onto itself is nothing but saving, which looks first whether somebody else has changed it.
    if (source && (real === source || sameFile(real, source))) return { same: true }
    if (body === undefined) await fs.promises.copyFile(source, filePath)
    else
      await fs.promises.writeFile(
        filePath,
        source ? asWritten(await fs.promises.readFile(source), body) : body
      )
    const inner = path.relative(root, fs.realpathSync(filePath))
    const within = inner && !inner.startsWith('..') && !path.isAbsolute(inner)
    return { file: within ? inner.split(path.sep).join('/') : undefined, name: path.basename(filePath) }
  }
  return {
    showFile: [
      inputs.showFile,
      async (p: Payload<'showFile'>) => shell.showItemInFolder(await inFolder(p.sid, p.file))
    ] as const,
    openOutside: [
      inputs.openOutside,
      async (p: Payload<'openOutside'>) => {
        const full = await inFolder(p.sid, p.file)
        const stat = await fs.promises.stat(full)
        if (!p.sure && startsProgram(full, stat.isFile() ? stat.mode : 0)) return 'program' as const
        const trouble = await shell.openPath(full)
        if (trouble) throw Error(trouble)
        return 'opened' as const
      }
    ] as const,
    saveCopy: [inputs.saveCopy, saveCopy] as const
  }
}
function sameFile(a: string, b: string) {
  const [x, y] = [a, b].map((file) => fs.statSync(file, { throwIfNoEntry: false }))
  return !!x && !!y && x.ino === y.ino && x.dev === y.dev
}
