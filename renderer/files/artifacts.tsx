import { createElement, type ReactNode } from 'react'
import { Markdown } from '../sessions/markdown'

// Render an allowlist of inert elements. Never mount supplied markup, attributes or scripts.
function StaticHtml({ body }: { body: string }) {
  const template = document.createElement('template')
  template.innerHTML = body
  const allowed = new Set(
    'div article section p h1 h2 h3 h4 h5 h6 ol ul li b strong em i code pre blockquote table thead tbody td th tr br hr span'.split(
      ' '
    )
  )
  function visit(node: Node, index: number, depth = 0): ReactNode {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent
    const tag = node.nodeName.toLowerCase()
    if (depth > 40 || !allowed.has(tag)) return null
    return createElement(
      tag,
      { key: index },
      ...Array.from(node.childNodes, (child, i) => visit(child, i, depth + 1))
    )
  }
  return <div className="staticHtml">{Array.from(template.content.childNodes, (n, i) => visit(n, i))}</div>
}
export function ArtifactView({ language, body }: { language: string; body: string }) {
  if (/^(html?|xml)$/i.test(language)) return <StaticHtml body={body} />
  if (/^(md|markdown)$/i.test(language)) return <Markdown text={body} />
  if (/^(csv|tsv)$/i.test(language))
    return (
      <table>
        <tbody>
          {body.split('\n').map((line, i) => (
            <tr key={i}>
              {line.split(language === 'csv' ? ',' : '\t').map((value, j) => (
                <td key={j}>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    )
  return <pre>{body}</pre>
}
