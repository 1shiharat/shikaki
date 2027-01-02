import path from 'node:path'

/** Reads the text of a PDF file. */
export async function pdfText(data: Buffer, max: number) {
  // pdf.js gets ready to draw while it loads. Nothing is ever drawn here.
  Object.assign(globalThis, { DOMMatrix: class {}, Path2D: class {}, ImageData: class {} })
  // It would start a worker of its own, but this already is one.
  const pdfjsWorker: unknown = await import('pdfjs-dist/legacy/build/pdf.worker.mjs' as string)
  Object.assign(globalThis, { pdfjsWorker })
  const { getDocument, VerbosityLevel } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const file = await getDocument({
    data: new Uint8Array(data),
    verbosity: VerbosityLevel.ERRORS,
    // Japanese, Chinese and Korean files often name their characters only by these tables.
    // The library only takes a folder that ends in a slash, on Windows as well.
    cMapUrl: path.join(__dirname, 'cmaps') + '/',
    cMapPacked: true,
    useSystemFonts: false,
    disableFontFace: true
  }).promise.catch((e: unknown) => {
    throw Error(e instanceof Error && e.name === 'PasswordException' ? 'Locked' : 'Unreadable')
  })
  let text = ''
  let page = 1
  for (; page <= file.numPages && text.length <= max; page++) {
    const { items } = await (await file.getPage(page)).getTextContent()
    let last: number | undefined
    for (const item of items) {
      if (!('str' in item)) continue
      const y = item.transform[5] as number
      // A gap that is larger than a line begins a new paragraph.
      if (last !== undefined && item.str && last - y > (item.height || 10) * 2) text += '\n'
      text += item.str + (item.hasEOL ? '\n' : '')
      if (item.str) last = y
    }
    text = text.trimEnd() + '\n\n'
  }
  const { info } = await file.getMetadata().catch(() => ({ info: {} }))
  const title = 'Title' in info && typeof info.Title === 'string' ? info.Title.trim() : ''
  return { text: text.trim(), partial: page <= file.numPages, title }
}
