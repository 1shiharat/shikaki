import type { AgentOptions, Attachment } from '../../shared/model'

/** Pictures go beside a request. Everything else becomes part of its text. */
export const attached = (body: string, files: Attachment[] = []) => ({
  body:
    body +
    files
      .filter((f) => !f.mime)
      .map((f) => '\n' + f.name + '\n' + f.data)
      .join(''),
  images: files.filter((f) => f.mime)
})
/** What comes before a request. An AI that goes on with a conversation only hears what is new. */
export const lead = ({ premise, context }: Pick<AgentOptions, 'premise' | 'context'>, fresh: boolean) =>
  fresh ? (premise?.whole ?? '') + context : (premise?.news ?? '')
