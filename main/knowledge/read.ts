import { limits, type Source } from '../../core/knowledge/model'
import { archive } from './archive'
import { document as wordText, sheets, slides } from './office'
import { pdfText } from './pdf'
import { htmlText, htmlTitle } from './web'

export type Reading = { text: string; state: Exclude<Source['state'], 'failed'>; title?: string }

/** Files without a mark of their encoding are tried in the order in which they are common. */
function decode(data: Buffer, named?: string) {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data)
  // Anything with a zero in it is a program, a picture or the like.
  if (data.subarray(0, 65536).includes(0)) throw Error('Unsupported')
  for (const encoding of [named, 'utf-8', 'shift_jis', 'euc-jp', 'gb18030', 'euc-kr', 'windows-1252']) {
    if (!encoding) continue
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(data)
      // Other scripts read as Shift_JIS turn into rows of narrow kana.
      const narrow = encoding === 'shift_jis' ? (text.match(/[\uff61-\uff9f]/g)?.length ?? 0) : 0
      if (narrow * 5 <= text.length) return text
    } catch {
      continue // It is written in another encoding.
    }
  }
  throw Error('Unsupported')
}
const state = (text: string, partial = false) =>
  !text.trim() ? 'empty' : partial || text.length > limits.sourceText ? 'partial' : 'ready'

/** Reads the words of a document, whatever program it comes from. */
export async function readDocument(name: string, data: Buffer, type = ''): Promise<Reading> {
  if (data.length > limits.file) throw Error('Too large')
  if (data.subarray(0, 1024).includes('%PDF-')) {
    const { text, partial, title } = await pdfText(data, limits.sourceText)
    return { text, state: state(text, partial), title: title || undefined }
  }
  if (data.subarray(0, 4).toString('latin1') === 'PK\x03\x04') {
    const zip = archive(data)
    const read = zip.names.includes('word/document.xml')
      ? wordText
      : zip.names.includes('xl/workbook.xml')
        ? sheets
        : zip.names.some((x) => x.startsWith('ppt/slides/'))
          ? slides
          : undefined
    if (!read) throw Error('Unsupported')
    const text = read(zip, limits.sourceText + 1)
    return { text, state: state(text) }
  }
  const start = data.subarray(0, 2048).toString('latin1')
  const html = /html/i.test(type) || /\.x?html?$/i.test(name) || /^\s*(?:<!doctype html|<html)/i.test(start)
  const named =
    /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? (html && /charset=["']?([\w-]+)/i.exec(start)?.[1])
  const raw = decode(data, named || undefined).replace(/\r\n?/g, '\n')
  const text = html ? htmlText(raw) : raw
  return { text, state: state(text), title: (html && htmlTitle(raw)) || undefined }
}
