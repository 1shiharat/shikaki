import { createServer } from 'node:http'
import { once } from 'node:events'

type Open = (port: number | null, accept: (key: unknown) => void) => Promise<void>
export function consentReceiver() {
  let busy = false
  let pending: AbortController | undefined
  let enter: ((code: string) => void) | undefined
  async function wait(manual: boolean, open: Open) {
    if (busy) throw Error('Authorization in progress')
    busy = true
    const server = createServer()
    const controller = new AbortController()
    pending = controller
    let key = ''
    const received = new Promise<string>((resolve, reject) => {
      controller.signal.addEventListener('abort', () => reject(Error('Authorization timed out')))
      if (manual) enter = resolve
      else
        server.on('request', (request, response) => {
          const address = server.address()
          response.setHeader('Cache-Control', 'no-store')
          response.setHeader('Referrer-Policy', 'no-referrer')
          if (
            !address ||
            typeof address === 'string' ||
            request.method !== 'POST' ||
            request.headers.host !== '127.0.0.1:' + address.port ||
            !key ||
            request.url !== '/grant/' + key ||
            !request.headers['content-type']?.startsWith('application/x-www-form-urlencoded')
          ) {
            response.writeHead(403).end()
            return
          }
          let body = ''
          request.setEncoding('utf8')
          request.on('error', () => response.destroy())
          request.on('data', (part: string) => {
            if (body.length <= 72) body += part
          })
          request.on('end', () => {
            if (!key || !/^ticket=[a-f0-9]{64}$/.test(body)) {
              response.writeHead(403).end()
              return
            }
            key = ''
            response.writeHead(200, { 'Content-Type': 'text/plain' }).end('Shikaki')
            resolve(body.slice(7))
          })
        })
    })
    const timer = setTimeout(() => controller.abort(), 240000)
    try {
      let port = null
      if (!manual) {
        server.listen(0, '127.0.0.1')
        await once(server, 'listening')
        const address = server.address()
        if (!address || typeof address === 'string') throw Error('Loopback')
        port = address.port
      }
      const [ticket] = await Promise.all([
        received,
        open(port, (value) => {
          if (typeof value !== 'string' || !/^[a-f0-9]{48}$/.test(value)) throw Error('Authorization')
          key = value
        })
      ])
      return ticket
    } finally {
      pending = undefined
      busy = false
      enter = undefined
      clearTimeout(timer)
      server.close()
      server.closeAllConnections()
    }
  }
  return {
    wait,
    cancel: () => pending?.abort(),
    enter(code: string) {
      if (!enter || !/^\d{24}$/.test(code)) throw Error('Authorization')
      enter(code)
      enter = undefined
    }
  }
}
