import { validMapping } from './fields'
import { z } from 'zod'
const google = ['https://accounts.google.com/o/oauth2/v2/auth', 'https://oauth2.googleapis.com/token']
const graph = 'https://login.microsoftonline.com/organizations/oauth2/v2.0/'
const scope = 'https://www.googleapis.com/auth/'
export const sources = [
  'slack',
  'issues',
  'gmail',
  'calendar',
  'drive',
  'github',
  'office',
  'notion',
  'chatwork',
  'mail',
  'webhook',
  'custom'
] as const
export type Service = (typeof sources)[number]
type Adapter = { name: string; base: string; oauth: string[]; read: string; write: string; target: string }
export const catalog: Record<Service, Adapter> = {
  slack: {
    name: 'Slack',
    base: 'https://slack.com/api',
    oauth: ['https://slack.com/oauth/v2/authorize', 'https://slack.com/api/oauth.v2.access'],
    read: 'channels:history',
    write: 'chat:write',
    target: 'Channel ID'
  },
  issues: {
    name: 'Backlog',
    base: '',
    oauth: ['/OAuth2AccessRequest.action', '/api/v2/oauth2/token'],
    read: '',
    write: '',
    target: 'SPACE-1'
  },
  gmail: {
    name: 'Gmail',
    base: 'https://gmail.googleapis.com/gmail/v1/users/me',
    oauth: google,
    read: scope + 'gmail.readonly',
    write: scope + 'gmail.send',
    target: 'INBOX'
  },
  calendar: {
    name: 'Google Calendar',
    base: 'https://www.googleapis.com/calendar/v3',
    oauth: google,
    read: scope + 'calendar.events.readonly',
    write: scope + 'calendar.events',
    target: 'primary'
  },
  drive: {
    name: 'Google Drive',
    base: 'https://www.googleapis.com/drive/v3',
    oauth: google,
    read: scope + 'drive.readonly',
    write: scope + 'drive.file',
    target: 'File ID'
  },
  github: {
    name: 'GitHub',
    base: 'https://api.github.com',
    oauth: ['https://github.com/login/oauth/authorize', 'https://github.com/login/oauth/access_token'],
    read: '',
    write: '',
    target: 'owner/repository/1'
  },
  office: {
    name: 'Microsoft 365',
    base: 'https://graph.microsoft.com/v1.0/me',
    oauth: [graph + 'authorize', graph + 'token'],
    read: 'offline_access Mail.Read',
    write: 'Mail.Send',
    target: 'inbox'
  },
  notion: {
    name: 'Notion',
    base: 'https://api.notion.com/v1',
    oauth: ['https://api.notion.com/v1/oauth/authorize', 'https://api.notion.com/v1/oauth/token'],
    read: '',
    write: '',
    target: 'Page ID'
  },
  chatwork: {
    name: 'Chatwork',
    base: 'https://api.chatwork.com/v2',
    oauth: ['https://www.chatwork.com/packages/oauth2/login.php', 'https://oauth.chatwork.com/token'],
    read: 'rooms.messages:read',
    write: 'rooms.messages:write',
    target: 'Room ID'
  },
  mail: { name: 'IMAP / SMTP', base: '', oauth: [], read: 'IMAP', write: 'SMTP', target: 'INBOX' },
  webhook: { name: 'Webhook', base: '', oauth: [], read: 'GET', write: 'POST', target: 'Topic' },
  custom: { name: 'OAuth 2.0', base: '', oauth: [], read: '', write: '', target: 'Resource' }
}
const text = z.string().trim().max(512)
export const connection = z.strictObject({
  name: text.min(1),
  service: z.enum(sources),
  target: text.min(1),
  base: text.default(''),
  allowWrite: z.boolean().default(false),
  clientId: text.default(''),
  authorize: text.default(''),
  tokenUrl: text.default(''),
  scope: text.default(''),
  writeScope: text.default(''),
  account: text.default(''),
  smtp: text.default(''),
  mapping: z.string().max(2000).refine(validMapping).default(''),
  days: z.number().int().min(1).max(365).default(30)
})
export type Connection = z.output<typeof connection>
export const channel = z.strictObject({
  id: z.string().max(1000),
  sender: z.string(),
  subject: z.string(),
  body: z.string().max(24000),
  at: z.number(),
  estimatedTime: z.boolean().optional(),
  unread: z.boolean(),
  link: z.string(),
  recipient: z.string()
})
export type Letter = z.output<typeof channel>
export const port = 48137
export const callback = 'http://127.0.0.1:' + port + '/callback'
export const desktopCallback = (service: Service) =>
  service === 'slack' ? callback.replace('127.0.0.1', 'localhost') : callback
export const appQuery = z.strictObject({ service: z.enum(sources) })
export const publicApplication = z
  .strictObject({
    clientId: text.min(1),
    callback: z.string().url().startsWith('https://'),
    base: z.string().url().startsWith('https://'),
    read: text,
    manual: z.boolean().optional(),
    write: text
  })
  .nullable()
export type PublicApplication = z.output<typeof publicApplication>
export const credentials = z.strictObject({
  key: z.string().max(16000).default(''),
  secret: z.string().max(4000).default('')
})
export type Grant = z.output<typeof credentials> & { refresh?: string; expires?: number; scope?: string }
export function registration(value: Connection) {
  const preset = catalog[value.service]
  return {
    base: preset.base || value.base.replace(/\/$/, ''),
    authorize: value.service === 'issues' ? value.base + preset.oauth[0] : preset.oauth[0] || value.authorize,
    token: value.service === 'issues' ? value.base + preset.oauth[1] : preset.oauth[1] || value.tokenUrl,
    scope: [preset.read || value.scope, value.allowWrite ? preset.write || value.writeScope : '']
      .filter(Boolean)
      .join(' ')
  }
}

export const accountsSchema = z
  .array(
    z.object({
      id: z.string().uuid(),
      config: connection,
      scope: z.string(),
      next: z.number(),
      revision: z.string().uuid().optional(),
      /** Whether the name is to be taken, or was taken, from what the service calls the account. */
      naming: z.enum(['wanted', 'found']).optional(),
      organization: z.string()
    })
  )
  .default([])
export type Account = z.output<typeof accountsSchema>[number]
/** What the browser shows at the end, in the language of the window. */
const landing = z.strictObject({
  lang: z.string().regex(/^[A-Za-z-]{2,10}$/),
  agreed: z.string().max(300),
  refused: z.string().max(300),
  back: z.string().max(300)
})
export type Landing = z.output<typeof landing>
export const connector = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('ticket'), ticket: z.string().regex(/^\d{24}$/) }),
  z.strictObject({ action: z.literal('list') }),
  z.strictObject({
    action: z.literal('save'),
    manual: z.boolean().optional(),
    config: connection,
    credentials,
    organization: z.boolean(),
    /** Sign in with the registration kept on this computer instead of one that is sent along. */
    registered: z.boolean().optional(),
    /** Nobody chose the name, so the one of the account may take its place. */
    autoName: z.boolean().optional(),
    landing: landing.optional(),
    id: z.string().uuid().optional()
  }),
  z.strictObject({ action: z.literal('rename'), id: z.string().uuid(), name: connection.shape.name }),
  z.strictObject({ action: z.literal('remove'), id: z.string().uuid() })
])

const selection = connection.pick({ target: true, mapping: true, days: true })
export const presetRequest = z.strictObject({
  service: z.enum(sources),
  unit: z.string().uuid().or(z.literal('')).optional(),
  value: selection.nullable().optional()
})
export const presetResult = z.strictObject({ source: text, value: selection }).nullable()
export type Preset = z.output<typeof presetResult>
