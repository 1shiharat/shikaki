import type { archive } from './archive'
import { unescape } from './web'

type Archive = ReturnType<typeof archive>
/** Walks over the tags of a document. Texts come with the tag they stand in. */
function* tags(xml: string) {
  const pattern = /<(\/?)([\w:]+)([^>]*?)(\/?)>([^<]*)/g
  for (let m = pattern.exec(xml); m; m = pattern.exec(xml))
    yield { end: !!m[1], name: m[2], rest: m[3], empty: !!m[4], text: m[5] }
}
const attribute = (rest: string, name: string) =>
  unescape(new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(rest)?.[1] ?? '')
const tidy = (text: string) =>
  text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

export function document(zip: Archive, max: number) {
  let text = ''
  let cells = 0
  for (const { end, name, rest, empty, text: inner } of tags(zip.text('word/document.xml'))) {
    if (text.length > max) break
    if (name === 'w:t' && !end && !empty) text += unescape(inner)
    else if (name === 'w:tab' && !end && rest === '') text += '\t'
    else if (name === 'w:br' && !end) text += '\n'
    else if (name === 'w:tc') cells += end ? -1 : 1
    else if (name === 'w:pStyle') {
      const level = /^(?:heading |Heading)?([1-6])$/.exec(attribute(rest, 'w:val'))?.[1]
      if (level) text += '#'.repeat(Number(level)) + ' '
    } else if (name === 'w:p' && (end || empty)) text += cells ? ' ' : '\n'
    if (name === 'w:tc' && end) text = text.trimEnd() + '\t'
    if (name === 'w:tr' && end) text = text.trimEnd() + '\n'
  }
  return tidy(text)
}
export function slides(zip: Archive, max: number) {
  const number = (x: string) => Number(/(\d+)\.xml$/.exec(x)![1])
  const files = zip.names
    .filter((x) => /^ppt\/slides\/slide\d+\.xml$/.test(x))
    .sort((a, b) => number(a) - number(b))
  let text = ''
  for (const file of files) {
    if (text.length > max) break
    text += `\n\n## ${number(file)}\n`
    for (const { end, name, empty, text: inner } of tags(zip.text(file))) {
      if (name === 'a:t' && !end && !empty) text += unescape(inner)
      else if (name === 'a:br' && !end) text += '\n'
      else if (name === 'a:p' && end) text += '\n'
    }
  }
  return tidy(text)
}
/** Which styles of a workbook show a number as a day. */
function dayStyles(xml: string) {
  const formats = new Map<number, string>()
  const days: boolean[] = []
  let cells = false
  for (const { end, name, rest } of tags(xml)) {
    if (name === 'numFmt' && !end)
      formats.set(Number(attribute(rest, 'numFmtId')), attribute(rest, 'formatCode'))
    if (name === 'cellXfs') cells = !end
    if (name === 'xf' && cells && !end) {
      const id = Number(attribute(rest, 'numFmtId'))
      const code = (formats.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')
      days.push(
        (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 50 && id <= 58) || /[yd]/i.test(code)
      )
    }
  }
  return days
}
function dayText(serial: number, first: number) {
  const time = new Date(first + Math.round(serial * 86400000))
  if (Number.isNaN(time.getTime())) return String(serial)
  const text = time.toISOString()
  return serial % 1 ? text.slice(0, 16).replace('T', ' ') : text.slice(0, 10)
}
export function sheets(zip: Archive, max: number) {
  const shared: string[] = []
  let reading = false
  for (const { end, name, empty, text } of tags(zip.text('xl/sharedStrings.xml'))) {
    if (name === 'si' && !end) shared.push('')
    // How a name is read aloud stands next to it and is not part of it.
    if (name === 'rPh') reading = !end
    if (name === 't' && !end && !empty && !reading) shared[shared.length - 1] += unescape(text)
  }
  const days = dayStyles(zip.text('xl/styles.xml'))
  const workbook = zip.text('xl/workbook.xml')
  // Older versions for the Mac count their days from another one.
  const first = /date1904="(?:1|true)"/.test(workbook) ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)
  const targets = new Map(
    [...tags(zip.text('xl/_rels/workbook.xml.rels'))]
      .filter((x) => x.name === 'Relationship')
      .map((x) => [attribute(x.rest, 'Id'), attribute(x.rest, 'Target')])
  )
  let text = ''
  for (const { name, end, rest } of tags(workbook)) {
    if (name !== 'sheet' || end) continue
    const target = targets.get(attribute(rest, 'r:id'))
    if (!target || text.length > max) continue
    text += `\n\n## ${attribute(rest, 'name')}\n`
    let row: string[] = []
    let kind = ''
    let day = false
    let column = 0
    let value = ''
    const file = target.startsWith('/') ? target.slice(1) : 'xl/' + target
    for (const tag of tags(zip.text(file))) {
      if (tag.name === 'row' && !tag.end) row = []
      if (tag.name === 'c' && !tag.end) {
        kind = attribute(tag.rest, 't')
        day = days[Number(attribute(tag.rest, 's') || -1)] ?? false
        const letters = /^[A-Z]+/.exec(attribute(tag.rest, 'r'))?.[0]
        column = letters ? [...letters].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 : row.length
        value = ''
      }
      if ((tag.name === 'v' || tag.name === 't') && !tag.end) value += unescape(tag.text)
      if (tag.name === 'c' && (tag.end || tag.empty) && column < 1000) {
        const shown =
          kind === 's'
            ? (shared[Number(value)] ?? '')
            : day && value && !kind
              ? dayText(Number(value), first)
              : value
        if (shown) row[column] = shown.replace(/\s+/g, ' ')
      }
      if (tag.name === 'row' && tag.end && row.length) {
        text += Array.from(row, (x) => x ?? '').join('\t') + '\n'
        if (text.length > max) break
      }
    }
  }
  return tidy(text)
}
