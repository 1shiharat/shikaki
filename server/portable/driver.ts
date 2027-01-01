import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export class Rejection extends Error {
  readonly name = 'GatewayRejection'
  static matches(error: unknown): error is Rejection {
    return (
      error instanceof Error &&
      error.name === 'GatewayRejection' &&
      'status' in error &&
      (error.status === 400 || error.status === 403 || error.status === 429)
    )
  }
  constructor(readonly status: 403 | 400 | 429 = 403) {
    super('Denied')
  }
}

type Response = { version: 1; identity?: string | null; rows?: unknown; spent?: number }

// Keep credentials out of argv. A hung database cannot occupy the gateway indefinitely.
export function portable(config: string) {
  let active = 0
  const waiting = new Set<() => void>()
  // Hand the released slot to the oldest waiter without spawning extra workers.
  function acquire() {
    if (active < 6) {
      active++
      return
    }
    if (waiting.size >= 24) throw Error('Busy')
    return new Promise<void>((resolve, reject) => {
      const enter = () => {
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(() => {
        waiting.delete(enter)
        reject(Error('Busy'))
      }, 2000)
      waiting.add(enter)
    })
  }
  async function request(action: string, p: Record<string, unknown>) {
    await acquire()
    try {
      const body = await new Promise<string>((accept, reject) => {
        const child = execFile(
          'php',
          ['-d', 'memory_limit=64M', resolve(__dirname, '../../../hosting/private/cli.php')],
          {
            timeout: 12000,
            maxBuffer: 8e6,
            env: { ...process.env, SHIKAKI_CONFIG: config }
          },
          (error, data) => {
            if (!error) return accept(data)
            if (error.code === 4) return reject(new Rejection(429))
            if (error.code === 3 || error.code === 5)
              return reject(new Rejection(error.code === 3 ? 403 : 400))
            reject(Error('Unavailable'))
          }
        )
        child.stdin?.on('error', reject).end(JSON.stringify({ action, p }))
      })
      const result: Response = JSON.parse(body)
      if (result.version !== 1) throw Error('Schema')
      return result
    } finally {
      const next = waiting.values().next().value
      if (next) {
        waiting.delete(next)
        next()
      } else active--
    }
  }
  return {
    request,
    limits: JSON.parse(readFileSync(config, 'utf8')).limits as import('../limits').Limits | undefined,
    async identify(device: string) {
      return (await request('quotaIdentity', { device })).identity ?? null
    },
    async migrate() {
      await request(process.env.SHIKAKI_BOOTSTRAP ? 'migrate' : 'check', {
        bootstrap: process.env.SHIKAKI_BOOTSTRAP
      })
    }
  }
}
