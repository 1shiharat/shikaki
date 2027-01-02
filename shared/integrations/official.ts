import { sources, type Service } from './catalog'

const words: Partial<Record<Service, RegExp>> = {
  slack: /slack/i,
  gmail: /g(?:oogle.?)?mail/i,
  calendar: /calendar|gcal/i,
  drive: /g(?:oogle.?)?drive/i,
  github: /github/i,
  office: /outlook|office.?365|microsoft.?365|graph\.microsoft/i,
  notion: /notion/i,
  chatwork: /chatwork/i
}
/** The connection Shikaki has of its own for the service behind a server, going by its name and place. */
export const officialOf = (...texts: string[]): Service | undefined =>
  sources.find((id) => texts.some((text) => words[id]?.test(text)))
