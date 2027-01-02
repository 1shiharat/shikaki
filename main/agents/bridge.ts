import { randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { release } from '../../shared/identity'
import type { AgentTools } from '../../shared/model'
import { executable } from '../system/launch'

/**
 * Agents that speak ACP take tools only from a server they start themselves. That server is the app, which
 * already runs, so what they start merely carries lines between them and a door only this person can open.
 * The app cannot be that program: packaged, it refuses to run as Node, and that stays so. See docs/SECURITY.md.
 */
const carry = [
  "const s=require('node:net').connect(process.env.SHIKAKI_DOOR,()=>s.write(process.env.SHIKAKI_WORD+'\\n'));",
  "process.stdin.pipe(s).pipe(process.stdout);s.on('error',()=>process.exit(1));s.on('close',()=>process.exit())"
].join('')
const pipe = '/usr/bin/nc'
function carrier(): { command: string; args: string[] } | undefined {
  // Every Mac has both of these, whether or not Node was ever installed.
  if (process.platform === 'darwin' && fs.existsSync(pipe))
    return {
      command: '/bin/sh',
      args: ['-c', `{ printf '%s\\n' "$SHIKAKI_WORD"; exec /bin/cat; } | exec ${pipe} -U "$SHIKAKI_DOOR"`]
    }
  const node = executable('node', true)
  return node && !/\.(cmd|bat|ps1)$/i.test(node) ? { command: node, args: ['-e', carry] } : undefined
}
/** Whether an agent can be handed the tools on this computer. */
export const bridged = () => !!carrier()

const longest = 1 << 20
const versions = ['2024-11-05', '2025-03-26', '2025-06-18']
type Message = { id?: number | string; method?: string; params?: Record<string, unknown> }

/** Opens a door to the tools of one answer. It closes with the answer, and its word is good for nothing else. */
export async function bridge(tools: AgentTools) {
  const way = carrier()
  if (!way) throw Error('No bridge')
  const word = randomBytes(32).toString('hex')
  // Nobody else can look into the folder, so nobody else can reach what stands in it.
  const dir = process.platform === 'win32' ? '' : fs.mkdtempSync(path.join(shortest(), 'shikaki-'))
  const door = dir ? path.join(dir, 'door') : '\\\\.\\pipe\\shikaki-' + randomBytes(16).toString('hex')
  const guests = new Set<net.Socket>()
  let open = true
  let reached = false

  async function answer({ method, params }: Message) {
    if (method === 'initialize') {
      const wanted = String(params?.protocolVersion)
      return {
        protocolVersion: versions.includes(wanted) ? wanted : versions.at(-1),
        capabilities: { tools: {} },
        serverInfo: { name: 'shikaki', version: release }
      }
    }
    if (method === 'ping') return {}
    if (method === 'tools/list')
      return {
        tools: tools.list.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
      }
    if (method !== 'tools/call') return
    try {
      if (!open) throw Error('The answer is over.')
      // What it may do is decided in there, each time anew.
      const said = await tools.call(String(params?.name), params?.arguments ?? {})
      const { text, image } = typeof said === 'string' ? { text: said } : said
      return {
        content: [
          { type: 'text', text },
          ...(image ? [{ type: 'image', data: image.data, mimeType: image.mime }] : [])
        ]
      }
    } catch (e) {
      return { content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true }
    }
  }
  const server = net.createServer((guest) => {
    if (!open) return void guest.destroy()
    guests.add(guest)
    let known = false
    let pending = ''
    const hurry = setTimeout(() => guest.destroy(), 5000)
    guest.on('error', () => guest.destroy())
    guest.on('close', () => {
      clearTimeout(hurry)
      guests.delete(guest)
    })
    function enter(line: string) {
      const said = Buffer.from(line.trim())
      known = said.length === word.length && timingSafeEqual(said, Buffer.from(word))
      clearTimeout(hurry)
      if (!known) guest.destroy()
    }
    async function read(line: string) {
      if (!line.trim()) return
      let message: Message
      try {
        message = JSON.parse(line)
      } catch {
        return void guest.destroy()
      }
      if (message?.method === 'notifications/initialized') reached = true
      if (message?.id === undefined || !message.method) return
      const result = await answer(message)
      if (guest.destroyed) return
      const reply = result ? { result } : { error: { code: -32601, message: 'Unsupported' } }
      guest.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...reply }) + '\n')
    }
    guest.setEncoding('utf8')
    guest.on('data', (part: string) => {
      const lines = (pending + part).split('\n')
      pending = lines.pop()!
      if (pending.length > (known ? longest : 200)) return void guest.destroy()
      for (const line of lines) {
        if (guest.destroyed) return
        if (known) void read(line)
        else enter(line)
      }
    })
  })
  function close() {
    open = false
    server.close()
    for (const guest of guests) guest.destroy()
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
  try {
    await new Promise<void>((ok, no) => {
      server.once('error', no)
      server.listen(door, () => ok())
    })
  } catch (e) {
    close()
    throw e
  }
  return {
    server: {
      name: 'shikaki',
      ...way,
      env: [
        { name: 'SHIKAKI_DOOR', value: door },
        { name: 'SHIKAKI_WORD', value: word }
      ]
    },
    /** Whether the agent ever came for the tools. */
    reached: () => reached,
    close
  }
}
/** The name of a socket may only be about a hundred characters long. */
const shortest = () => (Buffer.byteLength(tmpdir()) > 70 ? '/tmp' : tmpdir())
