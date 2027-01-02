import { promisify } from 'node:util'
import { crc32, deflateRawSync, gunzip, inflateRawSync } from 'node:zlib'
import { limits } from '../../core/skills/paths'

/** What lies in an archive. Links are told, and never followed or made. */
export type Packed = { path: string; kind: 'file' | 'link'; program: boolean; data: Buffer }
const most = { entries: 20000, all: limits.all + 64 * 1024 * 1024 }
const broken = () => Error('The archive cannot be read.')

/** Old programs wrote names in the letters of their own country. */
function nameOf(data: Buffer, utf8: boolean) {
  if (!utf8)
    for (const code of ['utf-8', 'shift_jis'])
      try {
        return new TextDecoder(code, { fatal: true }).decode(data)
      } catch {
        continue
      }
  return data.toString('utf8')
}
function unzip(data: Buffer) {
  const end = data.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  if (end < 0 || end + 22 > data.length) throw broken()
  const count = data.readUInt16LE(end + 10)
  if (count > most.entries) throw Error('Too many files')
  const out: Packed[] = []
  let at = data.readUInt32LE(end + 16)
  let left = most.all
  for (let i = 0; i < count; i++) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) throw broken()
    const [flags, method] = [8, 10].map((x) => data.readUInt16LE(at + x))
    const [name, extra, comment] = [28, 30, 32].map((x) => data.readUInt16LE(at + x))
    const [crc, packed, size] = [16, 20, 24].map((x) => data.readUInt32LE(at + x))
    const local = data.readUInt32LE(at + 42)
    // Only programs of Unix systems keep a mode here.
    const mode = data[at + 5] === 3 || data[at + 5] === 19 ? data.readUInt16LE(at + 40) : 0
    const path = nameOf(data.subarray(at + 46, at + 46 + name), !!(flags & 0x800))
    at += 46 + name + extra + comment
    if (flags & 1) throw Error('The archive is encrypted.')
    if (size === 0xffffffff || packed === 0xffffffff || ![0, 8].includes(method)) throw broken()
    const type = mode & 0o170000
    if (/[\\/]$/.test(path) || type === 0o040000) continue
    const link = type !== 0 && type !== 0o100000
    if (local + 30 > data.length || data.readUInt32LE(local) !== 0x04034b50) throw broken()
    const from = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28)
    const raw = data.subarray(from, from + packed)
    if (raw.length !== packed) throw broken()
    if (size > limits.file || size > left) throw Error('Too large')
    // The announced size is only a promise, so what comes out is measured.
    const body = link ? Buffer.alloc(0) : method ? inflate(raw, size) : raw
    if (!link && (body.length !== size || crc32(body) !== crc)) throw broken()
    left -= body.length
    out.push({ path, kind: link ? 'link' : 'file', program: !!(mode & 0o100), data: body })
  }
  return out
}
function inflate(raw: Buffer, size: number) {
  try {
    return inflateRawSync(raw, { maxOutputLength: Math.max(1, size) })
  } catch {
    throw broken()
  }
}
function untar(data: Buffer) {
  const out: Packed[] = []
  const text = (from: number, length: number) => {
    const part = data.subarray(from, from + length)
    const end = part.indexOf(0)
    return part.toString('utf8', 0, end < 0 ? length : end)
  }
  const octal = (from: number, length: number) => {
    const word = text(from, length).trim()
    if (!/^[0-7]*$/.test(word)) throw broken()
    return parseInt(word || '0', 8)
  }
  let next: { path?: string; link?: boolean } = {}
  for (let at = 0; at + 512 <= data.length;) {
    const head = data.subarray(at, at + 512)
    if (head.every((x) => !x)) break
    const sum = head.reduce((total, x, i) => total + (i >= 148 && i < 156 ? 32 : x), 0)
    if (octal(at + 148, 8) !== sum) throw broken()
    const size = octal(at + 124, 12)
    const type = String.fromCharCode(head[156] || 48)
    const from = at + 512
    if (from + size > data.length) throw broken()
    const body = data.subarray(from, from + size)
    const prefix = text(at + 257, 5) === 'ustar' && head[263] === 48 ? text(at + 345, 155) : ''
    const path = next.path ?? (prefix ? prefix + '/' : '') + text(at, 100)
    at = from + Math.ceil(size / 512) * 512
    if (type === 'L') {
      next.path = body.toString('utf8').replace(/\0[\s\S]*$/, '')
      continue
    }
    if (type === 'x') {
      next.path = paxPath(body) ?? next.path
      continue
    }
    // What holds for the whole archive says nothing about a file.
    if (type === 'g' || type === 'K') continue
    next = {}
    if (type === '5' || (type === '0' && path.endsWith('/'))) continue
    if (out.length >= most.entries) throw Error('Too many files')
    const plain = type === '0' || type === '7'
    if (plain && size > limits.file) throw Error('Too large')
    out.push({
      path,
      kind: plain ? 'file' : 'link',
      program: !!(octal(from - 512 + 100, 8) & 0o100),
      data: plain ? body : Buffer.alloc(0)
    })
  }
  return out
}
function paxPath(body: Buffer) {
  let path: string | undefined
  for (let at = 0; at < body.length;) {
    const space = body.indexOf(32, at)
    const length = Number(body.toString('latin1', at, space))
    if (space < 0 || !Number.isInteger(length) || length < 4 || at + length > body.length) throw broken()
    const line = body.toString('utf8', space + 1, at + length - 1)
    if (line.startsWith('path=')) path = line.slice(5)
    if (line.startsWith('size=') && Number(line.slice(5)) > limits.file) throw Error('Too large')
    at += length
  }
  return path
}
/** Reads a zip, tar or tar.gz, told apart by how it begins and not by its name. */
export async function unpackArchive(data: Buffer): Promise<Packed[]> {
  if (data.subarray(0, 2).toString('latin1') === 'PK') return unzip(data)
  if (data[0] === 0x1f && data[1] === 0x8b) {
    const plain = await promisify(gunzip)(data, { maxOutputLength: most.all }).catch((e: unknown) => {
      throw (e as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? Error('Too large') : broken()
    })
    return untar(plain)
  }
  if (data.length >= 512 && data.toString('latin1', 257, 262) === 'ustar') return untar(data)
  throw broken()
}
/** A zip that keeps which files are programs. */
export function zipOf(files: { path: string; data: Buffer; program: boolean }[], when = new Date()) {
  const stamp =
    (Math.max(0, when.getFullYear() - 1980) << 25) |
    ((when.getMonth() + 1) << 21) |
    (when.getDate() << 16) |
    (when.getHours() << 11) |
    (when.getMinutes() << 5) |
    (when.getSeconds() >> 1)
  const parts: Buffer[] = []
  const list: Buffer[] = []
  let at = 0
  for (const x of files) {
    const name = Buffer.from(x.path)
    const small = deflateRawSync(x.data)
    const method = small.length < x.data.length ? 8 : 0
    const body = method ? small : x.data
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(0x800, 6)
    head.writeUInt16LE(method, 8)
    head.writeUInt32LE(stamp >>> 0, 10)
    head.writeUInt32LE(crc32(x.data), 14)
    head.writeUInt32LE(body.length, 18)
    head.writeUInt32LE(x.data.length, 22)
    head.writeUInt16LE(name.length, 26)
    const row = Buffer.alloc(46)
    row.writeUInt32LE(0x02014b50, 0)
    row.writeUInt16LE(0x0314, 4)
    head.copy(row, 6, 4, 30)
    row.writeUInt32LE(((x.program ? 0o100755 : 0o100644) << 16) >>> 0, 38)
    row.writeUInt32LE(at, 42)
    parts.push(head, name, body)
    list.push(row, name)
    at += 30 + name.length + body.length
  }
  const directory = Buffer.concat(list)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, directory, end])
}
