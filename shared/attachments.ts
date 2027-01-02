import { tui } from './catalog'

/** What can go along with one message. The notes of a whole page come with that many pictures. */
export const mostFiles = 20
/** Files that wait for their message, over all conversations: how many, and how long together. */
export const mostWaiting = { files: 100, size: 200_000_000 }
/** Below the smallest limit the services name for one request, with room left for the words. */
const usual = { pictures: mostFiles, size: 18_000_000 }
const special: Record<string, typeof usual> = { Groq: { ...usual, pictures: 3 } }
/** How many pictures one message may take along to an AI, and how long they may be together. */
export const pictureRoom = (provider: string) =>
  Object.hasOwn(special, provider) ? special[provider] : usual
const blind = new Set(['MCP', 'offline', 'pi', 'amp', 'aider', ...Object.keys(tui)])
/** Whether pictures reach an AI. Of an agent somebody added this only shows once it runs. */
export const seesPictures = (provider: string) => !provider.startsWith('@') && !blind.has(provider)
