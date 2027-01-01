import { inflateRawSync } from 'node:zlib'

const most = { entries: 10000, file: 60 * 1024 * 1024, all: 150 * 1024 * 1024 }
/** Reads single files out of a ZIP archive, such as the documents of office programs. */
export function archive(data: Buffer) {
  // The directory stands at the end, before a comment of up to 64 KB.
  const end = data.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  if (end < 0 || end + 22 > data.length) throw Error('Archive')
  const count = data.readUInt16LE(end + 10)
  if (count > most.entries) throw Error('Archive')
  const entries = new Map<string, { at: number; packed: number; size: number; method: number }>()
  let at = data.readUInt32LE(end + 16)
  for (let i = 0; i < count; i++) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) throw Error('Archive')
    const [name, extra, comment] = [28, 30, 32].map((x) => data.readUInt16LE(at + x))
    entries.set(data.toString('utf8', at + 46, at + 46 + name), {
      method: data.readUInt16LE(at + 10),
      packed: data.readUInt32LE(at + 20),
      size: data.readUInt32LE(at + 24),
      at: data.readUInt32LE(at + 42)
    })
    at += 46 + name + extra + comment
  }
  let used = 0
  return {
    names: [...entries.keys()],
    text(name: string) {
      const x = entries.get(name)
      if (!x) return ''
      if (x.at + 30 > data.length || data.readUInt32LE(x.at) !== 0x04034b50) throw Error('Archive')
      const from = x.at + 30 + data.readUInt16LE(x.at + 26) + data.readUInt16LE(x.at + 28)
      const packed = data.subarray(from, from + x.packed)
      if (x.method !== 0 && x.method !== 8) throw Error('Archive')
      const body = x.method ? inflateRawSync(packed, { maxOutputLength: most.file }) : packed
      used += body.length
      if (used > most.all) throw Error('Archive')
      return body.toString('utf8')
    }
  }
}
