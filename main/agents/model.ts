import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { stat, mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
export const specification = {
  url: 'https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF/resolve/ebb2015119c907b064c512bf053e945850b5875f/qwen2.5-coder-0.5b-instruct-q4_k_m.gguf',
  size: 491400064,
  sha256: '1d9614638d18024d0fbb36575a15f1302a3adf044df10345688ec4f6e1c4ff32'
}
type Model = typeof specification
const checked = new Map<string, string>()
const pending = new Set<string>()
export async function verified(file: string, spec: Model) {
  const metadata = await stat(file)
  if (!metadata.isFile() || metadata.size !== spec.size) return false
  const stamp = [metadata.ino, metadata.mtimeMs, metadata.ctimeMs, spec.sha256].join(':')
  if (checked.get(file) === stamp) return true
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(file)) hash.update(bytes)
  if (hash.digest('hex') !== spec.sha256) return false
  checked.set(file, stamp)
  return true
}
async function download(spec: Model) {
  const response = await fetch(spec.url, { signal: AbortSignal.timeout(1800000), credentials: 'omit' })
  if (!response.ok || !response.body || !response.url.startsWith('https://')) throw Error('Download')
  return Readable.fromWeb(response.body as import('node:stream/web').ReadableStream)
}
export async function install(file: string, spec: Model, source?: string) {
  if (pending.has(file)) throw Error('Busy')
  pending.add(file)
  const tmp = file + '.' + randomUUID() + '.part'
  try {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 })
    if (source && (!(await stat(source)).isFile() || (await stat(source)).size !== spec.size))
      throw Error('Model size')
    const input = source ? createReadStream(source) : await download(spec)
    await pipeline(
      input,
      async function* (parts) {
        let size = 0
        for await (const part of parts) {
          size += part.length
          if (size > spec.size) throw Error('Model size')
          yield part
        }
      },
      createWriteStream(tmp, { flags: 'wx', mode: 0o600 })
    )
    if (!(await verified(tmp, spec))) throw Error('Model SHA-256')
    await rename(tmp, file)
  } finally {
    pending.delete(file)
    checked.delete(tmp)
    await rm(tmp, { force: true })
  }
}
