import { parentPort, workerData } from 'node:worker_threads'
import { readDocument } from './read'

/** Documents come from anywhere. In a thread of its own, one that hangs or breaks the reader ends only that. */
const { name, data, type } = workerData as { name: string; data: Uint8Array; type: string }
readDocument(name, Buffer.from(data), type).then(
  (value) => parentPort!.postMessage({ value }),
  (e: unknown) => parentPort!.postMessage({ error: e instanceof Error ? e.message : 'Unreadable' })
)
