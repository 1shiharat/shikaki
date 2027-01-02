import { createContext, Fragment, memo, useContext, useMemo, useState, type ReactNode } from 'react'
import { Boxes, Check, ChevronDown, Copy, FileCode2, WrapText } from 'lucide-react'
import { parseMarkdown, splitBlocks, type Block, type Inline } from '../../core/text/markdown'
import { tr } from '../i18n'
import { highlight } from './highlight'

export const ArtifactContext = createContext<((language: string, body: string) => void) | null>(null)
type ShowFile = ((path: string) => void) | undefined
// A path in backticks opens only when it names a file, not when it is any dotted word.
const filePath = /^(?!.*:\/\/)(?:[\w@.~-]+[\\/])+[\w@.()[\]-]+\.[a-z\d]{1,8}(?::\d+)?(?::\d+)?$/i
const tail = /:(\d+):\d+$/

function inline(nodes: Inline[], showFile: ShowFile): ReactNode[] {
  return nodes.map((node, i) => {
    switch (node.type) {
      case 'text':
        return node.text
      case 'break':
        return <br key={i} />
      case 'code':
        return showFile && filePath.test(node.text) ? (
          <FileLink key={i} path={node.text.replace(tail, ':$1')} text={node.text} open={showFile} />
        ) : (
          <code key={i}>{node.text}</code>
        )
      case 'file':
        return showFile ? (
          <FileLink
            key={i}
            path={node.path.replace(/^\.\//, '') + (node.line ? ':' + node.line : '')}
            text={node.text}
            open={showFile}
          />
        ) : (
          <Fragment key={i}>{node.text}</Fragment>
        )
      case 'link':
        return <WebLink key={i} href={node.href} children={inline(node.children, showFile)} />
      case 'strong':
        return <strong key={i}>{inline(node.children, showFile)}</strong>
      case 'em':
        return <em key={i}>{inline(node.children, showFile)}</em>
      case 'del':
        return <del key={i}>{inline(node.children, showFile)}</del>
    }
  })
}
function FileLink({ path, text, open }: { path: string; text: string; open: (path: string) => void }) {
  return (
    <button type="button" className="fileLink" title={path} draggable onClick={() => open(path)}>
      <FileCode2 />
      {text}
    </button>
  )
}
export function WebLink({ href, children }: { href: string; children: ReactNode }) {
  const mail = /^mailto:/i.test(href)
  return (
    <a
      href={href}
      title={mail ? href.slice(7) : href}
      onClick={(e) => {
        // The window itself never navigates. Pages open in the person's own browser.
        e.preventDefault()
        const { call } = window.shikaki
        void (mail ? call('copy', { code: href.slice(7) }) : call('link', { url: href })).catch(
          () => undefined
        )
      }}
    >
      {children}
    </a>
  )
}
const limit = 28
export const CodeBlock = memo(function CodeBlock({
  code,
  language,
  open: streaming
}: {
  code: string
  language: string
  open: boolean
}) {
  const make = useContext(ArtifactContext)
  const [done, setDone] = useState(false)
  const [wrap, setWrap] = useState(false)
  const [open, setOpen] = useState(false)
  const lines = useMemo(() => code.split('\n').length, [code])
  const long = lines > limit + 6
  // Coloring again on every chunk would cost more than it shows.
  const parts = useMemo(
    () => (streaming ? undefined : highlight(code, language)),
    [code, language, streaming]
  )
  const name = language.split(/\s/)[0]
  return (
    <figure className="code" data-wrap={wrap} data-folded={long && !open && !streaming}>
      <figcaption>
        <span className="clip grow">{language || 'text'}</span>
        <span className="codeTools">
          <button
            className="iconButton"
            title={tr('wrap')}
            aria-pressed={wrap}
            onClick={() => setWrap(!wrap)}
          >
            <WrapText />
          </button>
          {make && !streaming && code.length <= 32000 && (
            <button
              className="iconButton"
              data-id="openArtifact"
              title={tr('artifact')}
              onClick={() => make(name || 'txt', code)}
            >
              <Boxes />
            </button>
          )}
          <button
            className="iconButton"
            data-id="copyCode"
            data-done={done}
            title={tr(done ? 'copied' : 'copy')}
            onClick={async () => {
              await window.shikaki.call('copy', { code })
              setDone(true)
              setTimeout(() => setDone(false), 1600)
            }}
          >
            {done ? <Check /> : <Copy />}
          </button>
        </span>
      </figcaption>
      <pre>
        <code>
          {parts
            ? parts.map((x, i) =>
                x.kind ? (
                  <span key={i} data-code={x.kind}>
                    {x.text}
                  </span>
                ) : (
                  x.text
                )
              )
            : code}
        </code>
      </pre>
      {long && !streaming && (
        <button className="codeMore" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronDown />
          {open ? tr('showLess') : tr('expand') + ' · ' + lines}
        </button>
      )}
    </figure>
  )
})
function blocks(list: Block[], showFile: ShowFile): ReactNode[] {
  return list.map((block, i) => {
    switch (block.type) {
      case 'paragraph':
        return <p key={i}>{inline(block.children, showFile)}</p>
      case 'heading': {
        // The conversation title is the page heading, so an answer starts one level below.
        const Tag = (['h3', 'h3', 'h4', 'h5', 'h6', 'h6'] as const)[block.level - 1]
        return (
          <Tag key={i} data-level={block.level}>
            {inline(block.children, showFile)}
          </Tag>
        )
      }
      case 'code':
        return <CodeBlock key={i} code={block.text} language={block.language} open={block.open} />
      case 'quote':
        return <blockquote key={i}>{blocks(block.blocks, showFile)}</blockquote>
      case 'rule':
        return <hr key={i} />
      case 'list': {
        const items = block.items.map((item, at) => (
          <li key={at} data-task={item.checked}>
            {item.checked !== undefined && (
              <span className="taskMark" role="img" aria-label={tr(item.checked ? 'done' : 'todo')}>
                {item.checked && <Check />}
              </span>
            )}
            {item.blocks.map((inner, k) =>
              block.tight && inner.type === 'paragraph' ? (
                <Fragment key={k}>{inline(inner.children, showFile)}</Fragment>
              ) : (
                <Fragment key={k}>{blocks([inner], showFile)}</Fragment>
              )
            )}
          </li>
        ))
        return block.ordered ? (
          <ol key={i} start={block.start}>
            {items}
          </ol>
        ) : (
          <ul key={i}>{items}</ul>
        )
      }
      case 'table':
        return (
          <div className="tableBox" key={i} tabIndex={0} role="group">
            <table>
              <thead>
                <tr>
                  {block.head.map((cell, at) => (
                    <th key={at} style={{ textAlign: block.align[at] || undefined }}>
                      {inline(cell, showFile)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, at) => (
                      <td key={at} style={{ textAlign: block.align[at] || undefined }}>
                        {inline(cell, showFile)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
    }
  })
}
// Finished parts keep their text while an answer streams, so only the last one renders again.
const Piece = memo(
  function Piece({ text, showFile }: { text: string; showFile: ShowFile }) {
    return <>{blocks(parseMarkdown(text), showFile)}</>
  },
  (a, b) => a.text === b.text && !a.showFile === !b.showFile
)
export function Markdown({ text, showFile }: { text: string; showFile?: (path: string) => void }) {
  const pieces = useMemo(() => splitBlocks(text), [text])
  return (
    <div className="prose">
      {pieces.map((piece, i) => (
        <Piece key={i} text={piece} showFile={showFile} />
      ))}
    </div>
  )
}
