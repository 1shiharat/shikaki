import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { EditorView } from '@uiw/react-codemirror'
import { codeParts } from '../sessions/highlight'

const colors = syntaxHighlighting(
  HighlightStyle.define([
    ...codeParts.map((part) => ({ tag: part.tag, color: `var(--code-${part.class})` })),
    { tag: tags.heading, color: 'var(--accent)', fontWeight: '640' },
    { tag: tags.strong, fontWeight: '640' },
    { tag: tags.emphasis, fontStyle: 'italic' },
    { tag: tags.strikethrough, textDecoration: 'line-through' },
    { tag: [tags.link, tags.url], color: 'var(--code-name)' },
    { tag: tags.monospace, color: 'var(--code-string)' },
    { tag: [tags.processingInstruction, tags.contentSeparator, tags.quote], color: 'var(--sub)' }
  ])
)
/** Follows the theme of the app, so a file reads the same here and in a conversation. */
export const editorTheme = (dark: boolean) => [EditorView.theme({}, { dark }), colors]

export function syntax(file: string) {
  if (/\.(md|markdown)$/i.test(file)) return [markdown()]
  if (/\.py$/i.test(file)) return [python()]
  if (/\.jsonc?$/i.test(file)) return [json()]
  if (/\.[cm]?[jt]sx?$/i.test(file)) return [javascript({ typescript: true, jsx: true })]
  if (/\.s?css$/i.test(file)) return [css()]
  if (/\.(html?|xml|svg|vue)$/i.test(file)) return [html()]
  return []
}
