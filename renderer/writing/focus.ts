import { EditorView } from '@codemirror/view'

/** Where the next request is written. */
const field = '.composer .cm-content'
/** Puts the cursor back to where somebody was writing the next request. */
export function focusWriting() {
  const at = document.querySelector<HTMLElement>('.composer .cm-editor')
  if (at) EditorView.findFromDOM(at)?.focus()
}
/** Whether keys pressed there become words. */
export const takesWords = (el: Element | null) =>
  !!el?.matches('textarea, input:not([type="checkbox"]), ' + field)
