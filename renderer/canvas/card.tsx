import { memo, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, FileText, Globe, Image } from 'lucide-react'
import type { CanvasNode } from '../../core/canvas/file'
import { siteName } from '../../core/browser/address'
import { tr } from '../i18n'
import { Markdown } from '../sessions/markdown'

export const isPicture = (file = '') => /\.(png|jpe?g|webp|gif)$/i.test(file)
/** One of the six colors every program knows by its number, or a color of its own. */
export const tint = (color?: string) =>
  !color
    ? {}
    : /^[1-6]$/.test(color)
      ? { 'data-color': color }
      : { 'data-color': 'own', style: ownColor(color) }
const ownColor = (color: string) =>
  (/^#[\da-f]{3,8}$/i.test(color) ? { '--tint': color } : {}) as React.CSSProperties

export type CardHands = {
  open: (file: string) => void
  browse: (url: string) => void
  /** Text as it is written, with the height it needs. */
  write: (id: string, text: string, height: number) => void
  /** The person is done with writing, and may want to go on with a card next to it. */
  done: (more: boolean) => void
  focus: (id: string) => void
}
type Props = {
  node: CanvasNode
  sid: number
  picked: boolean
  writing: boolean
  fresh: boolean
  hands: CardHands
}
export const Card = memo(function Card({ node, sid, picked, writing, fresh, hands }: Props) {
  const color = tint(node.color)
  const kind = node.type === 'text' ? (node.shape ?? 'card') : node.type
  const name = (node.text ?? node.file ?? node.url ?? node.label ?? '').trim().slice(0, 200)
  return (
    <div
      className="canvasNode"
      tabIndex={0}
      role="group"
      aria-label={name || tr(kind === 'group' ? 'canvasGroup' : 'canvasNote')}
      data-node={node.id}
      data-kind={kind}
      data-picked={picked}
      data-writing={writing || undefined}
      data-fresh={fresh || undefined}
      {...color}
      style={{ ...color.style, left: node.x, top: node.y, width: node.width, height: node.height }}
      onFocus={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.matches(':focus-visible')) hands.focus(node.id)
      }}
    >
      {kind === 'group' ? (
        <GroupLabel {...{ node, writing, hands }} />
      ) : (
        <>
          {(kind === 'ellipse' || kind === 'diamond') && (
            <svg className="canvasShape" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              {kind === 'ellipse' ? (
                <ellipse cx="50" cy="50" rx="50" ry="50" />
              ) : (
                <polygon points="50,0 100,50 50,100 0,50" />
              )}
            </svg>
          )}
          {node.type === 'file' ? (
            <FileCard {...{ node, sid, hands }} />
          ) : node.type === 'link' ? (
            <LinkCard {...{ node, hands }} />
          ) : writing ? (
            <Writer {...{ node, hands }} />
          ) : (
            <div className="canvasText" data-empty={!node.text?.trim() || undefined}>
              {node.text?.trim() ? (
                <Markdown text={node.text} />
              ) : node.type !== 'text' ? (
                <small>{node.type}</small>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  )
})
function Writer({ node, hands }: { node: CanvasNode; hands: CardHands }) {
  const input = useRef<HTMLTextAreaElement>(null)
  const least = useRef(node.height)
  useEffect(() => {
    const el = input.current!
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])
  return (
    <textarea
      ref={input}
      defaultValue={node.text ?? ''}
      spellCheck={false}
      aria-label={tr('canvasNote')}
      placeholder={tr('canvasWrite')}
      onChange={(e) => {
        const el = e.currentTarget
        // How much room the text needs is only known while the field has none.
        el.style.height = '0'
        const needed = el.scrollHeight + (node.shape === 'ellipse' || node.shape === 'diamond' ? 40 : 2)
        el.style.height = ''
        hands.write(node.id, el.value, Math.max(least.current, needed))
      }}
      onBlur={() => hands.done(false)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        e.stopPropagation()
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault()
          hands.done(e.key === 'Enter')
        }
      }}
    />
  )
}
function GroupLabel({ node, writing, hands }: { node: CanvasNode; writing: boolean; hands: CardHands }) {
  if (writing)
    return (
      <input
        className="canvasLabel"
        autoFocus
        defaultValue={node.label ?? ''}
        maxLength={200}
        aria-label={tr('canvasLabel')}
        placeholder={tr('canvasLabel')}
        onChange={(e) => hands.write(node.id, e.target.value, node.height)}
        onBlur={() => hands.done(false)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          e.stopPropagation()
          if (e.key === 'Enter' || e.key === 'Escape') hands.done(false)
        }}
      />
    )
  return node.label ? <span className="canvasLabel">{node.label}</span> : null
}
function FileCard({ node, sid, hands }: { node: CanvasNode; sid: number; hands: CardHands }) {
  const file = node.file ?? ''
  const picture = isPicture(file)
  const [body, setBody] = useState<string>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    let live = true
    setBody(undefined)
    fail(false)
    void window.shikaki
      .call(picture ? 'image' : 'read', { sid, file })
      .then((x) => live && setBody(x))
      .catch(() => live && fail(true))
    return () => {
      live = false
    }
  }, [sid, file])
  const name = file.split('/').pop()
  if (picture && body) return <img src={body} alt={name} draggable={false} />
  return (
    <div className="canvasFile">
      <header>
        {picture ? <Image /> : <FileText />}
        <span className="clip" title={file}>
          {name}
        </span>
        {!failed && (
          <button
            className="iconButton"
            title={tr('openFile')}
            data-id="canvasOpenFile"
            onClick={() => hands.open(file)}
          >
            <ArrowUpRight />
          </button>
        )}
      </header>
      {failed ? (
        <small>{tr('canvasNoFile')}</small>
      ) : body === undefined ? null : /\.(md|markdown)$/i.test(file) ? (
        <div className="canvasText">
          <Markdown text={body.slice(0, 6000)} />
        </div>
      ) : (
        <pre>{body.slice(0, 3000)}</pre>
      )}
    </div>
  )
}
function LinkCard({ node, hands }: { node: CanvasNode; hands: CardHands }) {
  const url = node.url ?? ''
  const web = /^https?:\/\//i.test(url)
  return (
    <div className="canvasFile" data-link>
      <header>
        <Globe />
        <span className="clip">{siteName(url) || url}</span>
        {web && (
          <button
            className="iconButton"
            title={tr('canvasOpenPage')}
            data-id="canvasOpenPage"
            onClick={() => hands.browse(url)}
          >
            <ArrowUpRight />
          </button>
        )}
      </header>
      <small title={url}>{url}</small>
    </div>
  )
}
