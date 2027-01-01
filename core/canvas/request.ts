import type { Canvas } from './file'

export type CanvasWords = {
  /** Which file it is about, with the name in place of {file}. */
  lead: string
  chosen: string
  /** How such a file is written, for an agent that has never seen one. */
  format: string
}
const short = (text: string, most: number) => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > most ? flat.slice(0, most) + '…' : flat
}
/** What an agent gets to know about a canvas. The names of the items let it change exactly those. */
export function canvasRequest(file: string, picked: Canvas | undefined, words: CanvasWords) {
  const lines = [words.lead.replace('{file}', () => '`' + file + '`')]
  if (picked) {
    lines.push('', words.chosen)
    for (const x of picked.nodes.slice(0, 60))
      lines.push(`- \`${x.id}\` ${x.type}: ${short(x.text ?? x.file ?? x.url ?? x.label ?? '', 400)}`)
    for (const x of picked.edges.slice(0, 60))
      lines.push(`- \`${x.id}\`: ${x.fromNode} → ${x.toNode}${x.label ? ` “${short(x.label, 100)}”` : ''}`)
  }
  lines.push('', words.format)
  return lines.join('\n')
}
