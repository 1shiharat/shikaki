import { cleanPath, clashes, leftOut, skillFile } from './paths'

/**
 * A whole skill as one text, for the library of an organization. It begins with the SKILL.md itself, so that an
 * earlier Shikaki, which knows only texts, still hands something to the AI that it can follow.
 */
export type Packed = {
  /** What was changed, in the words of whoever sent it. */
  note: string
  /** The release it was made from. Without one it began here. */
  base: string
  files: { path: string; text: string; program: boolean }[]
}
export const packLimit = 60000
/** The text of the SKILL.md as it goes out. Texts are trimmed on their way, so nothing may hang on its ends. */
const leadOf = (text: string) => text.replace(/^\s+/, '') || '-'
const begins = '<!-- shikaki-skill 1 '
const ends = '<!-- shikaki-skill end -->'
const between = (path: string) => `\n\n----- ${path} -----\n`

export function pack({ note, base, files }: Packed) {
  const main = files.find((x) => x.path === skillFile)
  if (!main) throw Error('SKILL.md')
  const lead = leadOf(main.text)
  const others = files.filter((x) => x !== main)
  const head = JSON.stringify({
    note,
    base,
    main: [lead.length, main.program],
    files: others.map((x) => [x.path, x.text.length, x.program])
    // A comment must not end early, whatever somebody wrote into the note.
  }).replaceAll('>', '\\u003e')
  const body =
    lead +
    '\n\n' +
    begins +
    head +
    ' -->' +
    others.map((x) => between(x.path) + x.text).join('') +
    '\n' +
    ends
  return body
}
/** Undefined for a text that was not packed here, or that does not fit together letter by letter. */
export function unpack(body: string): Packed | undefined {
  if (!body.endsWith(ends)) return
  for (let at = body.indexOf(begins); at >= 0; at = body.indexOf(begins, at + 1)) {
    const end = body.indexOf(' -->', at)
    if (end < 0) return
    try {
      const head: unknown = JSON.parse(body.slice(at + begins.length, end))
      const found = read(body, at, end + 4, head)
      // Only what would be packed the same way again is believed.
      if (found && pack(found) === body) return found
    } catch {
      continue
    }
  }
  return
}
function read(body: string, at: number, from: number, head: unknown): Packed | undefined {
  if (!head || typeof head !== 'object') return
  const { note, base, main, files } = head as Record<string, unknown>
  if (typeof note !== 'string' || typeof base !== 'string' || !Array.isArray(main) || !Array.isArray(files))
    return
  if (main[0] !== at - 2 || typeof main[1] !== 'boolean') return
  const out: Packed['files'] = [{ path: skillFile, text: body.slice(0, at - 2), program: main[1] }]
  for (const row of files as unknown[]) {
    if (!Array.isArray(row)) return
    const [path, length, program] = row as unknown[]
    if (typeof path !== 'string' || typeof length !== 'number' || typeof program !== 'boolean') return
    if (cleanPath(path) !== path || leftOut(path) || !Number.isInteger(length) || length < 0) return
    from += between(path).length
    out.push({ path, text: body.slice(from, from + length), program })
    from += length
  }
  return clashes(out.map((x) => x.path)).length ? undefined : { note, base, files: out }
}
/** Whether a release holds exactly these files, as far as it can once it was sent. */
export function holdsSame(body: string, files: Packed['files']) {
  const main = files.find((x) => x.path === skillFile)
  const packed = unpack(body)
  if (!packed) return files.length === 1 && main?.text.trim() === body.trim()
  const key = (list: Packed['files']) =>
    JSON.stringify(
      list
        .map((x) => [x.path, x.path === skillFile ? leadOf(x.text) : x.text, x.program])
        .sort((x, y) => String(x[0]).localeCompare(String(y[0])))
    )
  return key(packed.files) === key(files)
}
