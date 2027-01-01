import * as fs from 'node:fs'
import * as path from 'node:path'
import { inputs, type FileResult, type Payload } from '../../shared/ipc'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
export function windowsName(file: string) {
  return file
    .split(/[\\/]/)
    .every(
      (x) =>
        x === '.' ||
        (!/[ .]$/.test(x) &&
          !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(x) &&
          !/[<>:"|?*\x00-\x1f]/.test(x))
    )
}
function decode(data: Buffer) {
  return new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/\r\n/g, '\n')
}
/** A text the way the file was written: with its mark at the beginning and its ends of lines. */
export function asWritten(bytes: Buffer, body: string) {
  const bom = bytes.subarray(0, 3).equals(Buffer.from([239, 187, 191])) ? '\ufeff' : ''
  return bom + (bytes.includes('\r\n') ? body.replace(/\r?\n/g, '\r\n') : body)
}
export function inside(root: string, file: string) {
  if (
    !file ||
    (process.platform === 'win32' && !windowsName(file)) ||
    file.includes('\0') ||
    file.split(/[\\/]/).some((x) => x === '..' || x.toLowerCase() === '.git') ||
    path.isAbsolute(file) ||
    file.includes(':')
  )
    throw Error('Path')
  const full = fs.realpathSync(path.resolve(root, file))
  const rel = path.relative(fs.realpathSync(root), full)
  if (rel.startsWith('..') || path.isAbsolute(rel) || rel.toLowerCase().split(path.sep).includes('.git'))
    throw Error('Path')
  return full
}
export async function readFile(root: string, file: string) {
  const full = inside(root, file),
    stat = await fs.promises.stat(full)
  if (!stat.isFile() || stat.size > 2e6) throw Error('2 MB')
  const data = await fs.promises.readFile(full)
  if (data.includes(0)) throw Error('Binary')
  return decode(data)
}

export async function retryLock<T>(operation: () => Promise<T>, windows = process.platform === 'win32') {
  for (let i = 0; ; i++) {
    try {
      return await operation()
    } catch (error) {
      if (
        !windows ||
        i >= 3 ||
        !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code || '')
      )
        throw error
      await delay(50 * (i + 1))
    }
  }
}
const saving = new Set<string>()
export async function saveFile(root: string, { file, original, body }: Payload<'save'>) {
  const full = inside(root, file),
    key = process.platform === 'win32' ? full.toLowerCase() : full
  if (saving.has(key)) throw Error('Busy')
  saving.add(key)
  try {
    return await retryLock(async () => {
      const stat = fs.lstatSync(full)
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 2e6) throw Error('File changed')
      await fs.promises.access(full, fs.constants.W_OK)
      const bytes = await fs.promises.readFile(full)
      if (decode(bytes) !== original || bytes.includes(0)) throw Error('File changed')
      const text = asWritten(bytes, body)
      if (Buffer.byteLength(text) > 2e6) throw Error('2 MB')
      const temp = path.join(path.dirname(full), '.' + randomUUID() + '.tmp')
      const handle = await fs.promises.open(temp, 'wx', 0o600)
      try {
        try {
          await handle.writeFile(text)
          await handle.chmod(stat.mode & 0o777)
          await handle.sync()
        } finally {
          await handle.close()
        }
        if (
          inside(root, file) !== full ||
          fs.lstatSync(full).ino !== stat.ino ||
          !fs.readFileSync(full).equals(bytes)
        )
          throw Error('File changed')
        fs.renameSync(temp, full)
        return true
      } finally {
        await fs.promises.rm(temp, { force: true })
      }
    })
  } finally {
    saving.delete(key)
  }
}
const signs: Record<string, (x: Buffer) => boolean> = {
  png: (x) => x.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  jpeg: (x) => x[0] === 0xff && x[1] === 0xd8 && x[2] === 0xff,
  gif: (x) => x.toString('latin1', 0, 4) === 'GIF8',
  webp: (x) => x.toString('latin1', 0, 4) === 'RIFF' && x.toString('latin1', 8, 12) === 'WEBP'
}
/** Puts a picture into the folder `images` next to a file, and tells where in the project it is. */
export async function keepPicture(root: string, { file, data }: Payload<'keepPicture'>, now = new Date()) {
  const base = fs.realpathSync(root)
  const beside = path.dirname(inside(root, file))
  const [, kind, body] = /^data:image\/(\w+);base64,(.+)$/.exec(data)!
  const bytes = Buffer.from(body, 'base64')
  if (!signs[kind]?.(bytes)) throw Error('Image')
  if (bytes.length > 8e6) throw Error('8 MB')
  const folder = path.join(beside, 'images')
  await fs.promises.mkdir(folder, { recursive: true })
  // The folder may have been there before, and lead somewhere else.
  if (inside(root, path.relative(base, folder)) !== folder) throw Error('Path')
  const two = (n: number) => String(n).padStart(2, '0')
  const stem = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(two).join('')
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join('')
  for (let i = 1; i < 200; i++) {
    const name = `${stem}-${time}${i > 1 ? '-' + i : ''}.${kind === 'jpeg' ? 'jpg' : kind}`
    try {
      await fs.promises.writeFile(path.join(folder, name), bytes, { flag: 'wx', mode: 0o644 })
      return path.relative(base, path.join(folder, name)).split(path.sep).join('/')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw Error('Busy')
}
type Edit = { file: string; data: Buffer; mode: number; created: boolean }
export function journal(root: (sid: number) => string, trash: (path: string) => Promise<void>) {
  const stacks = new Map<number, { undo: Edit[]; redo: Edit[] }>()
  const active = new Set<string>()
  function get(sid: number) {
    if (!stacks.has(sid)) stacks.set(sid, { undo: [], redo: [] })
    return stacks.get(sid)!
  }
  async function apply(
    sid: number,
    direction: 'undo' | 'redo' | 'read' | 'new',
    edit?: Edit
  ): Promise<FileResult> {
    const state = get(sid),
      report = () => ({ undo: state.undo.at(-1)?.file || '', redo: state.redo.at(-1)?.file || '' })
    if (direction === 'read') return report()
    const source = direction === 'new' ? [] : state[direction]
    const item = edit || source.at(-1)
    if (!item) throw Error('History')
    const { file, mode, data } = item,
      dir = fs.realpathSync(root(sid)),
      created = direction === 'undo' ? !item.created : item.created
    if (active.has(dir)) throw Error('Busy')
    active.add(dir)
    try {
      const full = path.resolve(dir, file)
      if (created) {
        if (process.platform === 'win32' && !windowsName(file)) throw Error('Path')
        if (inside(dir, path.dirname(file)) !== path.dirname(full)) throw Error('Path')
        await fs.promises.writeFile(full, data, { mode, flag: 'wx' })
      } else {
        if (inside(dir, file) !== full) throw Error('Path')
        const stat = fs.lstatSync(full)
        if (
          !stat.isFile() ||
          stat.nlink !== 1 ||
          stat.size !== data.length ||
          !fs.readFileSync(full).equals(data)
        )
          throw Error('File changed')
        await trash(full)
      }
      source.pop()
      if (direction === 'new') state.redo.length = 0
      const target = direction === 'undo' ? state.redo : state.undo
      target.push(item)
      if (target.length > 10) target.shift()
      return { ...report(), file, created }
    } finally {
      active.delete(dir)
    }
  }
  return {
    fullPath: [inputs.fullPath, (p: Payload<'fullPath'>) => inside(root(p.sid), p.file)] as const,
    newNote: [
      inputs.newNote,
      (p: Payload<'newNote'>) =>
        apply(p.sid, 'new', { file: p.file, data: Buffer.alloc(0), created: true, mode: 0o644 })
    ] as const,
    trash: [
      inputs.trash,
      async (p: Payload<'trash'>) => {
        const dir = root(p.sid),
          full = inside(dir, p.file)
        if ((await readFile(dir, p.file)) !== p.original) throw Error('File changed')
        const data = await fs.promises.readFile(full)
        if (decode(data) !== p.original) throw Error('File changed')
        return apply(p.sid, 'new', {
          file: p.file,
          data,
          mode: fs.statSync(full).mode & 0o777,
          created: false
        })
      }
    ] as const,
    fileHistory: [inputs.fileHistory, (p: Payload<'fileHistory'>) => apply(p.sid, p.direction)] as const
  }
}
