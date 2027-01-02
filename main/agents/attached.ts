import type { AgentOptions, Attachment } from '../../shared/model'

/** Pictures have no names on their way. Those the request speaks of by name are told by their place. */
const listed = (images: Attachment[]) =>
  images.map((x, i) => (x.named ? `\n[image ${i + 1}: ${x.name}]` : '')).join('')
/** The same request for an AI that gets no pictures. */
export const unlisted = (body: string, images: Attachment[]) => {
  const list = listed(images)
  return list && body.endsWith(list) ? body.slice(0, -list.length) : body
}
/** An AI that cannot look at pictures gets the words alone, but only when the person wants that. */
export async function leavePictures(ask: AgentOptions['ask'], images: Attachment[]) {
  if (!images.length) return
  const pictures = images.map((x) => x.name)
  if ((await ask('permission', { pictures }, ['sendWords'])) !== 0) throw Error('Images')
}
/** Pictures go beside a request. Everything else becomes part of its text. */
export function attached(body: string, files: Attachment[] = []) {
  const images = files.filter((f) => f.mime)
  const words = files
    .filter((f) => !f.mime)
    .map((f) => (f.told ? '\n\n' + f.data : '\n' + f.name + '\n' + f.data))
  return { body: body + words.join('') + listed(images), images }
}
/** What comes before a request. An AI that goes on with a conversation only hears what is new. */
export const lead = ({ premise, context }: Pick<AgentOptions, 'premise' | 'context'>, fresh: boolean) =>
  fresh ? (premise?.whole ?? '') + context : (premise?.news ?? '')
