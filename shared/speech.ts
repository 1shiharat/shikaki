/** Turns what an agent writes into what is said, and tells when a person has finished speaking. */
const longest = 110
/** More than this is easier to read than to listen to. */
export const spokenLimit = 1200

function spokenLine(line: string) {
  return (
    line
      .replace(/^\s*(?:>\s*)+/, '')
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*(?:[-*+・]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[\^[^\]]+\]:?/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/[^\s、。）)」]+/g, '')
      .replace(/<[^<>]+>/g, '')
      // Of a long path only the name of the file is said.
      .replace(/(?:[\w@.()[\]-]*\/){2,}([\w@.()[\]-]+?)(?::\d+)?(?=[^\w:/.-]|$)/g, '$1')
      .replace(/[`*~|]|__/g, '')
      .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
      .replace(/[ \t]+/g, ' ')
      .trim()
  )
}
/** Long sentences are cut at their commas, so that the first sound comes soon. */
function pieces(sentence: string) {
  if (sentence.length <= longest) return [sentence]
  const result: string[] = []
  let current = ''
  for (const part of sentence.split(/(?<=[、，])|(?<=,)\s+/)) {
    if (current && current.length + part.length > longest) {
      result.push(current.trim())
      current = ''
    }
    current += (/,$/.test(current) ? ' ' : '') + part
  }
  if (current) result.push(current.trim())
  return result
}
const ends = /(?<=[。！？])|(?<=[.!?])\s+/
/** Code, tables and addresses are for the eyes. Until it is `done`, only whole sentences come back. */
export function sentences(markdown: string, done: boolean): string[] {
  let text = markdown.replace(/\r\n?/g, '\n')
  if (!done) {
    let end = 0
    // "1. " begins a line of a list, and does not end a sentence.
    for (const match of text.matchAll(/[。！？\n]|(?<!(?:^|\n)\s*\d+)[.!?](?=\s)/g)) end = match.index + 1
    text = text.slice(0, end)
  }
  const result: string[] = []
  let fence = ''
  for (const line of text.split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark && (!fence || mark.startsWith(fence))) {
      fence = fence ? '' : mark
      continue
    }
    if (fence || /^\s*\|/.test(line) || /^\s*[-*_=]{3,}\s*$/.test(line)) continue
    for (const raw of spokenLine(line).split(ends)) {
      const sentence = raw.replace(/^[」』）)\]】\s、。]+/, '').trim()
      if (/[\p{L}\p{N}]/u.test(sentence)) result.push(...pieces(sentence))
    }
  }
  return result
}
/**
 * Gives each sentence of a growing answer once. Texts are replaced when an answer is complete, so it
 * counts the sentences that were said instead of remembering a position.
 */
export function speechPlan() {
  const said = new Map<string, number>()
  let length = 0
  let full = false
  return {
    /** Whether the rest is left to the eyes. */
    full: () => full,
    next(markdown: string, done: boolean): string[] {
      if (full) return []
      const seen = new Map(said)
      const fresh: string[] = []
      for (const sentence of sentences(markdown, done)) {
        const left = seen.get(sentence) ?? 0
        if (left) {
          seen.set(sentence, left - 1)
          continue
        }
        said.set(sentence, (said.get(sentence) ?? 0) + 1)
        length += sentence.length
        fresh.push(sentence)
        if (length >= spokenLimit) {
          full = true
          break
        }
      }
      return fresh
    }
  }
}

const letters = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
/** Sounds people make while they think. Alone they are nothing to send. */
export const isFiller = (text: string) =>
  /^(?:え+っ?と?|あ+(?:の)?|う+ん?|ん+|っ+|ー+|んー+|えー+と?|あー+|うー+ん?|u+[hm]+|e+[hrm]+|a+h+|h+m+|m+|그+|음+|어+|嗯+|呃+|euh+|äh+m*|öh+m*)*$/u.test(
    letters(text)
  )
/** How long to wait after the last word: longer when the sentence is plainly not over. */
export function pauseAfter(text: string) {
  const tail = text.trim()
  if (/[。！？.!?]$/.test(tail)) return 700
  const open =
    /(?:けど|けれど|ので|から|たら|とか|って|えっと|えーと|あの|その|[はがをにでともてやの])[、\s]*$/.test(
      tail
    ) ||
    /[,、，]$/.test(tail) ||
    /(?:^|\s)(?:and|or|but|so|because|the|a|an|to|of|with|for|if|und|oder|aber|weil|der|die|das|et|ou|mais|que|de|y|o|pero|e|mas)$/i.test(
      tail
    )
  return open ? 1800 : 1000
}
