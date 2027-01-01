import { MessageChannel, parentPort, receiveMessageOnPort } from 'node:worker_threads'
let token = 0
const calls = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
parentPort?.on('message', (m) => {
  const pending = calls.get(m.response)
  if (!pending) return
  calls.delete(m.response)
  if (m.error) pending.reject(Error(m.error))
  else pending.resolve(m.value)
})
export function native(name: string, value: unknown, signal?: AbortSignal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Error('Stopped'))
    const mine = ++token
    // What waits here ends at once. Whatever goes on over there is told to end as well.
    const stop = () => {
      if (!calls.delete(mine)) return
      parentPort!.postMessage({ stop: mine })
      reject(Error('Stopped'))
    }
    const over =
      <T>(done: (value: T) => void) =>
      (value: T) => {
        signal?.removeEventListener('abort', stop)
        done(value)
      }
    calls.set(mine, { resolve: over(resolve), reject: over(reject) })
    signal?.addEventListener('abort', stop, { once: true })
    parentPort!.postMessage({ native: name, value, token: mine })
  })
}
// Only the service worker waits. Electron retains sole access to the OS keyring.
export function keyring(encrypt: boolean, value: string) {
  const { port1, port2 } = new MessageChannel(),
    flag = new SharedArrayBuffer(4)
  try {
    parentPort!.postMessage({ keyring: port2, flag, encrypt, value }, [port2])
    Atomics.wait(new Int32Array(flag), 0, 0, 30000)
    const result = receiveMessageOnPort(port1)?.message
    if (typeof result !== 'string') throw Error('OS keyring')
    return result
  } finally {
    port1.close()
  }
}
