import { z } from 'zod'
import type { Service } from './catalog'

/** One registration at Google serves all of these. Each is still connected and allowed by itself. */
const services = { gmail: 'gmail', calendar: 'calendar-json', drive: 'drive' } as const
export type GoogleService = keyof typeof services
export const isGoogle = (service: Service): service is GoogleService => Object.hasOwn(services, service)

const site = 'https://console.cloud.google.com'
/** Where the person registers the app. Nothing a service answers ever becomes an address to open. */
export const googlePages = {
  project: site + '/projectcreate',
  company: site + '/auth/overview',
  personal: site + '/auth/overview/personal',
  clients: site + '/auth/clients'
}
export const enablePage = (service: GoogleService) =>
  site + '/apis/enableflow;apiid=' + services[service] + '.googleapis.com'

export type Client = { clientId: string; secret: string }
/** Enough to recognize it in the list at Google, which also starts with the number of the project. */
export const shortId = (id: string) => {
  const [, project, rest] = /^(\d+)-(\w+)\./.exec(id) ?? []
  return project ? project + '-…' + rest.slice(-4) : id.slice(0, 4) + '…'
}
export const client = z.strictObject({
  clientId: z
    .string()
    .trim()
    .max(300)
    .regex(/^\d+-\w+\.apps\.googleusercontent\.com$/),
  secret: z.string().trim().min(1).max(200)
})
export const googleCommand = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('look') }),
  z.strictObject({ do: z.literal('load'), path: z.string().min(1).max(4096) }),
  z.strictObject({ do: z.literal('paste'), clientId: z.string().max(512), secret: z.string().max(4000) }),
  /** Takes over the one an existing connection was made with. */
  z.strictObject({ do: z.literal('adopt') }),
  z.strictObject({ do: z.literal('forget') }),
  /** Ends the sign-in that waits for the browser. */
  z.strictObject({ do: z.literal('stop') })
])
/** What is wrong with a client that was given. */
export type Unfit = 'web' | 'bare' | 'unreadable' | 'mistyped'
export type GoogleState = {
  from?: 'own' | 'shipped'
  id: string
  offer?: { id: string; name: string }
  unfit?: Unfit
}
