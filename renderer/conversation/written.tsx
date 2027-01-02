import { Fragment, type ReactNode } from 'react'
import { liveMarks, writtenParts, type Live } from '../../core/text/live'
import { quotesApart } from '../../core/text/remarks'
import { CodeBlock, WebLink } from '../sessions/markdown'

/** Words with the looks they had while they were written. Lines stay where they were. */
function words(text: string): ReactNode[] {
  const marks = liveMarks(text)
    .filter((x) => x.kind !== 'quote')
    .sort((a, b) => a.from - b.from || b.to - a.to)
  // A sign says how something looks, and is not read any more.
  const signs = marks.flatMap((x) => x.signs)
  const plain = (from: number, to: number) => {
    let out = ''
    let at = from
    for (const [a, b] of signs.filter(([a, b]) => b > from && a < to).sort((a, b) => a[0] - b[0])) {
      if (a > at) out += text.slice(at, a)
      at = Math.max(at, b)
    }
    return out + text.slice(at, Math.max(at, to))
  }
  const within = (from: number, to: number, list: Live[]): ReactNode[] => {
    const out: ReactNode[] = []
    let at = from
    for (let i = 0; i < list.length; i++) {
      const x = list[i]
      // Two looks that cross each other cannot both be closed in order. The first one keeps its words.
      if (x.from < at || x.to > to) continue
      if (x.from > at) out.push(<Fragment key={'t' + at}>{plain(at, x.from)}</Fragment>)
      const inner = within(
        x.from,
        x.to,
        list.slice(i + 1).filter((y) => y.from < x.to)
      )
      out.push(<Look key={x.from + x.kind} mark={x} children={inner} />)
      at = x.to
    }
    if (at < to) out.push(<Fragment key={'t' + at}>{plain(at, to)}</Fragment>)
    return out
  }
  return within(0, text.length, marks)
}
function Look({ mark, children }: { mark: Live; children: ReactNode }) {
  switch (mark.kind) {
    case 'bold':
    case 'heading':
      return <strong>{children}</strong>
    case 'italic':
      return <em>{children}</em>
    case 'strike':
      return <del>{children}</del>
    case 'code':
      return <code>{children}</code>
    case 'link':
      return <WebLink href={mark.href!}>{children}</WebLink>
    case 'bullet':
      return <span className="liveDot">{'• '}</span>
    default:
      return <>{children}</>
  }
}
export function Written({ text }: { text: string }) {
  return writtenParts(text, quotesApart).map((x, i) =>
    x.type === 'code' ? (
      <CodeBlock key={i} code={x.text} language={x.language} open={false} />
    ) : x.type === 'quote' ? (
      <blockquote key={i}>
        <Written text={x.text} />
      </blockquote>
    ) : (
      <Fragment key={i}>{words(x.text)}</Fragment>
    )
  )
}
