import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { limits } from '../../core/knowledge/model'
import type { Reading } from './read'

type Reply = { value: Reading; error?: undefined } | { value?: undefined; error: string }
const known = ['Locked', 'Unsupported', 'Too large']
/** Reads the words of a document, whatever program it comes from. */
export function readData(name: string, data: Buffer, type = '') {
  if (data.length > limits.file) return Promise.reject(Error('Too large'))
  return new Promise<Reading>((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'reader.js'), {
      workerData: { name, data: new Uint8Array(data), type },
      resourceLimits: { maxOldGenerationSizeMb: 768 },
      stdout: true,
      stderr: true
    })
    const finish = (then: () => void) => {
      clearTimeout(timer)
      then()
      void worker.terminate()
    }
    const broken = () => finish(() => reject(Error('Unreadable')))
    const timer = setTimeout(broken, 60000)
    worker.once('message', ({ value, error }: Reply) =>
      value
        ? finish(() => resolve(value))
        : known.includes(error)
          ? finish(() => reject(Error(error)))
          : broken()
    )
    worker.once('error', broken)
    worker.once('exit', broken)
  })
}
export async function readFile(file: string) {
  const stat = await fs.promises.stat(file)
  if (!stat.isFile()) throw Error('Unsupported')
  if (stat.size > limits.file) throw Error('Too large')
  return readData(path.basename(file), await fs.promises.readFile(file))
}
