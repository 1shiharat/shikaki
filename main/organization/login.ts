import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { loginReply, type LoginReply, type LoginCommand } from '../../shared/organization/login'
import { native } from '../platform'
import { consentReceiver } from '../integrations/receipt'

type Rpc = (action: string, body: object) => Promise<Record<string, unknown>>
type Session = { device: string; org: string; self: string }
const handshake = z.object({
  start: z.string().regex(/^[a-f0-9]{64}$/),
  returnKey: z.string().regex(/^[a-f0-9]{48}$/)
})
const joined = z.object({ org: z.string().uuid(), self: z.string().uuid() })

export function gatewayAddress(value: string) {
  const address = new URL(value)
  if (address.protocol !== 'https:' || address.username || address.password || address.search || address.hash)
    throw Error('HTTPS')
  return address.href.replace(/\/$/, '')
}

// Only the worker knows the device key, the PKCE-style receipt verifier and the next key.
export function browserLogin(launch: (url: string) => Promise<unknown> = (url) => native('authorize', url)) {
  const receiver = consentReceiver()
  return {
    cancel: receiver.cancel,
    async start(
      command: LoginCommand,
      base: string,
      who: object,
      rpc: Rpc,
      save: (session: Session) => Promise<void>
    ): Promise<LoginReply> {
      if (command.action === 'discover') {
        const result = await rpc('loginInfo', who)
        return loginReply.parse({ status: 'info', method: result.method })
      }
      if (
        command.action === 'admin' ||
        command.action === 'approve' ||
        command.action === 'reject' ||
        command.action === 'drop' ||
        command.action === 'restore' ||
        command.action === 'transfer' ||
        command.action === 'suspend'
      ) {
        if (command.action === 'suspend') await rpc('revoke', { ...who, id: command.id })
        const update = {
          restore: 'loginRestore',
          transfer: 'loginTransfer',
          approve: 'loginApprove',
          reject: 'loginReject',
          drop: 'loginDrop',
          admin: 'loginAdmin',
          suspend: 'loginAdmin'
        }
        const result = await rpc(update[command.action], {
          ...who,
          ...('confirmed' in command ? { confirmed: command.confirmed } : {}),
          ...('id' in command ? { id: command.id } : {})
        })
        if (command.action === 'transfer') return loginReply.parse(result)
        return loginReply.parse({ ...result, status: 'admin', callback: base + '/signed-in' })
      }
      const address = gatewayAddress(base)
      const next = crypto.randomUUID()
      let result
      if (command.action === 'enable')
        result = await rpc('loginEnable', { ...who, proof: command.proof, next })
      else {
        const verifier = randomBytes(48).toString('base64url')
        const challenge = createHash('sha256').update(verifier).digest('hex')
        const ticket = await receiver.wait(false, async (port, accept) => {
          const input = { ...who, port, challenge }
          const value =
            command.action === 'test'
              ? await rpc('loginTest', {
                  ...input,
                  settings: { ...command.settings, callback: address + '/signed-in' }
                })
              : await rpc('startLogin', input)
          const { start, returnKey } = handshake.parse(value)
          accept(returnKey)
          await launch(address + '/signin?state=' + start)
        })
        result = await rpc('exchangeLogin', { ticket, verifier, next })
      }
      const reply = loginReply.parse(result)
      if (reply.status === 'joined') await save({ ...joined.parse(result), device: next })
      return reply
    }
  }
}
