import { defaults, readPaths } from '../../shared/integrations/fields'
import { registration, channel, type Letter, type Connection } from '../../shared/integrations/catalog'
import { isGoogle } from '../../shared/integrations/google'
import { Trouble } from '../../shared/integrations/problems'
import { endpoint } from '../agents/api'
import { ImapFlow } from 'imapflow'
import { createTransport } from 'nodemailer'

function field(input: unknown, path: string): unknown {
  let value = input
  for (const name of path.split('.').filter(Boolean)) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, name)) return undefined
    value = (value as Record<string, unknown>)[name]
  }
  return value
}
const get = (value: unknown, path: string) => String(field(value, path) ?? '')
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
function url(c: Connection, write = false) {
  const target = encodeURIComponent(c.target)
  const base = registration(c).base
  const route = {
    slack: write ? '/chat.postMessage' : '/conversations.history?limit=15&channel=' + target,
    issues: '/api/v2/issues/' + target + '/comments',
    gmail: write ? '/messages/send' : '/messages?maxResults=10&labelIds=' + target,
    drive: '/files/' + target + '/comments?fields=comments(id,author,content,createdTime),id,content',
    calendar: '/calendars/' + target + '/events',
    github:
      '/repos/' +
      c.target.split('/').map(encodeURIComponent).slice(0, 2).join('/') +
      '/issues/' +
      encodeURIComponent(c.target.split('/')[2] || '') +
      '/comments',
    office: write ? '/sendMail' : '/mailFolders/' + target + '/messages',
    notion: write ? '/comments' : '/comments?block_id=' + target,
    chatwork: '/rooms/' + target + '/messages',
    mail: '',
    custom: '',
    webhook: ''
  }
  if (c.target.split('/').some((x) => x === '..' || x === '.')) throw Error('Target')
  return endpoint(base + route[c.service])
}

export class Throttled extends Error {
  constructor(readonly delay: number) {
    super('429')
  }
}
class TooOld extends Error {}
async function bounded(response: Response) {
  const reader = response.body?.getReader()
  const data: Uint8Array[] = []
  let size = 0
  while (reader) {
    const part = await reader.read()
    if (part.done) break
    if ((size += part.value.length) > 4e6) {
      await reader.cancel()
      throw Error('Too large')
    }
    data.push(part.value)
  }
  const text = Buffer.concat(data).toString()
  const result: unknown =
    text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : {}
  return result
}
/** What Google says in a refusal stays here. Only the kinds the person can repair get a name. */
async function refused(response: Response) {
  if (response.status === 401) return new Trouble('expired')
  const answer = await bounded(response).catch(() => undefined)
  // Gone here means only that the time asked for lies too far back.
  if (response.status === 410) return new TooOld()
  const reasons = [...array(field(answer, 'error.errors')), ...array(field(answer, 'error.details'))].map(
    (x) => get(x, 'reason')
  )
  const named = (...names: string[]) => reasons.some((x) => names.includes(x))
  if (named('accessNotConfigured', 'SERVICE_DISABLED')) return new Trouble('disabled')
  if (named('insufficientPermissions', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT')) return new Trouble('scope')
  if (named('rateLimitExceeded', 'userRateLimitExceeded')) return new Throttled(60000)
  return Error('HTTP ' + response.status)
}
async function http(c: Connection, key: string, location: string, body?: object) {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (key) headers.Authorization = 'Bearer ' + key
  if (c.service === 'notion') headers['Notion-Version'] = '2022-06-28'
  const form = c.service === 'issues' || c.service === 'chatwork'
  if (body) headers['Content-Type'] = form ? 'application/x-www-form-urlencoded' : 'application/json'
  const response = await fetch(endpoint(location), {
    headers,
    method: body ? 'POST' : 'GET',
    body: !body
      ? undefined
      : form
        ? new URLSearchParams(body as Record<string, string>)
        : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
    redirect: 'error'
  })
  if (response.status === 429)
    throw new Throttled(Math.max(60, Number(response.headers.get('retry-after')) || 0) * 1000)
  if (!response.ok) throw isGoogle(c.service) ? await refused(response) : Error('HTTP ' + response.status)
  const result = await bounded(response)
  if (field(result, 'ok') === false) throw Error('Service')
  return result
}

function mailboxAddress(address: string, defaultPort: number) {
  const parts = /^([A-Za-z0-9.-]+)(?::([0-9]{1,5}))?$/.exec(address)
  if (!parts) throw Error('Host')
  const port = Number(parts[2] || defaultPort)
  if (port < 1 || port > 65535) throw Error('Port')
  return { host: parts[1], port }
}
async function mail(c: Connection, key: string): Promise<Letter[]> {
  const client = new ImapFlow({
    ...mailboxAddress(c.base, 993),
    secure: true,
    auth: { user: c.account, pass: key },
    logger: false,
    connectionTimeout: 10000,
    socketTimeout: 15000
  })
  try {
    await client.connect()
    const box = await client.mailboxOpen(c.target, { readOnly: true })
    const out: Letter[] = []
    if (!box.exists) return []
    for await (const msg of client.fetch(Math.max(1, box.exists - 24) + ':*', {
      uid: true,
      envelope: true,
      flags: true,
      bodyParts: [{ key: 'TEXT', maxLength: 12000 }]
    })) {
      const sender = msg.envelope?.from?.[0]?.address || ''
      if (msg.envelope?.date && +msg.envelope.date < Date.now() - c.days * 86400000) continue
      out.push({
        id: String(box.uidValidity) + ':' + msg.uid,
        subject: msg.envelope?.subject || '',
        body: msg.bodyParts?.get('text')?.toString() || '',
        sender,
        recipient: sender,
        link: '',
        at: new Date(msg.envelope?.date ?? 0).getTime() || Date.now(),
        estimatedTime: !msg.envelope?.date || !+msg.envelope.date,
        unread: !msg.flags?.has('\\Seen')
      })
    }
    return out
  } finally {
    client.close()
  }
}
/** What the person sees the account as at Google, or nothing when it does not say. */
export async function titleOf(c: Connection, key: string) {
  const base = registration(c).base
  const ways: Partial<Record<Connection['service'], [address: string, name: string]>> = {
    gmail: [base + '/profile', 'emailAddress'],
    calendar: [url(c) + '?maxResults=1&fields=summary', 'summary'],
    drive: [base + '/files/' + encodeURIComponent(c.target) + '?fields=name', 'name']
  }
  const way = ways[c.service]
  if (!way) return ''
  const answer = await http(c, key, way[0]).catch(() => undefined)
  return get(answer, way[1]).trim().slice(0, 200)
}
const atOnce = 100
/**
 * What changed in a calendar, the latest of it. Google lists the oldest change first, so all pages are needed.
 * With too many of them, or when Google does not look back that far, another span is tried.
 */
async function changes(c: Connection, key: string, source: string, root: string) {
  let tooOld = false
  for (const days of [c.days, 0, c.days / 4, c.days / 30]) {
    if (!days && !tooOld) continue
    const query = new URLSearchParams({ orderBy: 'updated', maxResults: '250' })
    if (days) query.set('updatedMin', new Date(Date.now() - days * 86400000).toISOString())
    try {
      let latest: unknown[] = []
      for (let page = 0; page < 10; page++) {
        const answer = await http(c, key, source + '?' + query)
        // Since a given time, removed events are always listed, without what they were.
        const rows = array(field(answer, root)).filter((x) => get(x, 'status') !== 'cancelled')
        latest = [...latest, ...rows].slice(-atOnce)
        const next = get(answer, 'nextPageToken')
        if (!next) return latest
        query.set('pageToken', next)
      }
    } catch (error) {
      if (!(error instanceof TooOld)) throw error
      tooOld = true
    }
  }
  throw Error('Too large')
}
function timeOf(raw: string) {
  return Number(raw) * (Number(raw) > 1e12 ? 1 : 1000) || Date.parse(raw)
}
export async function collect(c: Connection, key: string): Promise<Letter[]> {
  const [root, id, sender, subject, body, date] = readPaths(c.service, c.mapping)
  if (c.service === 'mail') {
    const items = await mail(c, key)
    if (!c.mapping) return items
    return items
      .map((row) =>
        channel.parse({
          ...row,
          id: get(row, id),
          subject: get(row, subject),
          sender: get(row, sender),
          body: get(row, body),
          at: timeOf(get(row, date)) || row.at
        })
      )
      .filter((row) => row.id)
  }
  const source = url(c)
  const list =
    c.service === 'calendar' && date === defaults.calendar[5]
      ? await changes(c, key, source, root)
      : array(field(await http(c, key, source), root)).slice(0, atOnce)
  const out: Letter[] = []
  for (let row of list) {
    if (c.service === 'gmail') {
      row = await http(
        c,
        key,
        registration(c).base + '/messages/' + encodeURIComponent(get(row, 'id')) + '?format=metadata'
      )
      const headers = array(field(row, 'payload.headers'))
      const header = (name: string) =>
        get(
          headers.find((x) => get(x, 'name').toLowerCase() === name),
          'value'
        )
      row = { ...(row as object), from: header('from'), subject: header('subject') }
    }
    const rawTime = get(row, date)
    const at = timeOf(rawTime) || Date.now()
    if (at < Date.now() - c.days * 86400000) continue
    const from = get(row, sender)
    const link = get(row, 'html_url') || get(row, 'htmlLink') || get(row, 'webLink') || get(row, 'link')
    // A display mapping must never redirect a reply.
    const mailbox = get(row, c.service === 'gmail' ? 'from' : 'from.emailAddress.address')
    const recipient =
      c.service === 'gmail' || c.service === 'office'
        ? mailbox
            .trim()
            .match(/^(?:[^<>]*<([^<>\s@,;]+@[^<>\s@,;]+)>|([^<>\s@,;]+@[^<>\s@,;]+))$/)
            ?.slice(1)
            .find(Boolean) || ''
        : c.target
    const value = channel.parse({
      id: get(row, id),
      subject: get(row, subject) || c.target,
      sender: from,
      recipient,
      body: get(row, body).slice(0, 24000),
      at,
      estimatedTime: !timeOf(rawTime),
      link: link.startsWith('https://') ? link : source,
      unread:
        c.service === 'gmail'
          ? array(field(row, 'labelIds')).includes('UNREAD')
          : !(field(row, 'isRead') ?? false)
    })
    if (value.id) out.push(value)
  }
  return out
}

export async function postReply(c: Connection, key: string, to: string, text: string, receipt: string) {
  if (!c.allowWrite || !text.trim() || !to || /[\r\n]/.test(to)) throw Error('Denied')
  if (['gmail', 'office', 'mail'].includes(c.service)) {
    if (!/^[^@\s<>,;]+@[^@\s<>,;]+$/.test(to)) throw Error('Recipient')
  } else if (to !== c.target) throw Error('Target')
  if (c.service === 'mail') {
    const smtp = createTransport({
      ...mailboxAddress(c.smtp, 465),
      secure: true,
      auth: { user: c.account, pass: key },
      disableFileAccess: true,
      disableUrlAccess: true,
      connectionTimeout: 10000
    })
    try {
      await smtp.sendMail({
        to,
        from: c.account,
        text,
        subject: 'Re:',
        messageId: receipt + '@example.invalid'
      })
    } finally {
      smtp.close()
    }
    return
  }
  const now = Date.now()
  const payload = {
    slack: { text, channel: to, client_msg_id: receipt },
    issues: { content: text },
    gmail: {
      raw: Buffer.from(
        'To: ' + to + '\r\nSubject: Re:\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n' + text
      ).toString('base64url')
    },
    calendar: {
      summary: text,
      start: { dateTime: new Date(now).toISOString() },
      end: { dateTime: new Date(now + 3600000).toISOString() }
    },
    drive: { content: text },
    github: { body: text },
    office: {
      message: {
        subject: 'Re:',
        body: { contentType: 'Text', content: text },
        toRecipients: [{ emailAddress: { address: to } }]
      }
    },
    notion: { parent: { page_id: to }, rich_text: [{ text: { content: text } }] },
    chatwork: { body: text },
    webhook: { id: receipt, to, text },
    custom: { id: receipt, to, text }
  }
  await http(c, key, url(c, true), payload[c.service])
}
