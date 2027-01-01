const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const tls = require('node:tls') as typeof import('node:tls')
const { identity } = require('../dist/main/network/lan') as typeof import('../main/network/lan')
const { collect, postReply } =
  require('../dist/main/integrations/transport') as typeof import('../main/integrations/transport')
const { connection } =
  require('../dist/shared/integrations/catalog') as typeof import('../shared/integrations/catalog')

test(
  'IMAP reads without marking seen and SMTP sends a single approved reply over TLS',
  { timeout: 20000 },
  async (t) => {
    const host = '127.0.0.1'
    const credentials = identity(host)
    const original = tls.getCACertificates()
    tls.setDefaultCACertificates([credentials.cert])
    t.after(() => tls.setDefaultCACertificates(original))
    let examined = false
    let delivered = 0
    const listener = async (greeting: string, receive: (line: string) => string) => {
      const server = tls.createServer(credentials, (socket) => {
        socket.setEncoding('utf8')
        const send = (line: string) => {
          if (line) socket.write(line + '\r\n')
        }
        send(greeting)
        let input = ''
        socket.on('data', (chunk) => {
          input += chunk
          const lines = input.split('\r\n')
          input = lines.pop()!
          for (const line of lines) send(receive(line))
        })
      })
      await new Promise<void>((ok) => server.listen(0, host, ok))
      t.after(() => {
        server.close()
      })
      return host + ':' + (server.address() as import('node:net').AddressInfo).port
    }
    const base = await listener('* OK Local test server', (line) => {
      const [tag, command] = line.split(' ')
      const reply = (lines: string) => lines + '\r\n' + tag + ' OK done'
      switch (command?.toUpperCase()) {
        case 'CAPABILITY':
          return reply('* CAPABILITY IMAP4rev1')
        case 'LIST':
        case 'LSUB':
          return reply('* LIST (\\HasNoChildren) "/" "INBOX"')
        case 'EXAMINE':
          examined = true
          return reply('* FLAGS (\\Seen)\r\n* 1 EXISTS\r\n* OK [UIDVALIDITY 11] ready')
        case 'FETCH':
          return reply(
            '* 1 FETCH (UID 9 FLAGS () ENVELOPE (NIL "Question" (("Sky" NIL "sky" "example.invalid")) NIL NIL NIL NIL NIL NIL "<9@example.invalid>") BODY[TEXT]<0> {5}\r\nTest?)'
          )
        default:
          return tag + ' OK done'
      }
    })
    let body = false
    let recipient = false
    const smtp = await listener('220 local', (line) => {
      if (body) {
        if (line !== '.') return ''
        delivered++
        body = false
        return '250 accepted'
      }
      if (line.startsWith('EHLO')) return '250-Local\r\n250 AUTH PLAIN'
      if (line.startsWith('AUTH PLAIN')) return '235 authenticated'
      if (line.startsWith('RCPT TO:')) recipient = line.includes('<sky@example.invalid>')
      if (line === 'DATA') {
        body = true
        return '354 continue'
      }
      if (line === 'QUIT') return '221 closing'
      return '250 OK'
    })
    const profile = connection.parse({
      service: 'mail',
      name: 'Local',
      target: 'INBOX',
      account: 'river@example.invalid',
      base,
      smtp
    })
    const key = crypto.randomUUID()
    const [letter] = await collect(profile, key)
    assert.ok(examined)
    assert.equal(letter.id, '11:9')
    assert.equal(letter.unread, true)
    assert.equal(letter.body, 'Test?')
    assert.equal(letter.sender, 'sky@example.invalid')
    const [mapped] = await collect(
      { ...profile, mapping: JSON.stringify(['', 'id', 'subject', 'subject', 'body', 'at']) },
      key
    )
    assert.equal(mapped.sender, 'Question')
    assert.equal(mapped.recipient, 'sky@example.invalid')
    const reply = (allowWrite: boolean) =>
      postReply({ ...profile, allowWrite }, key, letter.recipient, 'Test', crypto.randomUUID())
    await assert.rejects(reply(false))
    await reply(true)
    assert.ok(recipient)
    assert.equal(delivered, 1)
  }
)
