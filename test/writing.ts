/** The field for the next request. It is no form element, so what stands in it is asked of its editor. */
type Page = import('playwright').Page
type View = import('@codemirror/view').EditorView
type Inside = Element & { cmTile?: { root: { view: View } } }
const field = '.composer .cm-content'
const read = (el: Element) => (el as Inside).cmTile!.root.view.state.doc.toString()
function writing(page: Page) {
  const box = page.locator(field).first()
  return Object.assign(box, {
    inputValue: () => box.evaluate(read),
    /** What is there makes room for the new words, as if they were pasted. */
    fill: async (text: string) => {
      await box.evaluate((el, text) => {
        const { view } = (el as Inside).cmTile!.root
        view.focus()
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
          selection: { anchor: view.state.toText(text).length },
          scrollIntoView: true,
          userEvent: 'input.paste'
        })
      }, text)
    },
    /** Waits for words that come from elsewhere. */
    until: async (right: (text: string) => boolean) => {
      const end = Date.now() + 12000
      for (;;) {
        const text = await box.evaluate(read, undefined, { timeout: 12000 }).catch(() => undefined)
        if (text !== undefined && right(text)) return
        if (Date.now() > end) throw Error('Timed out waiting for ' + right + ' in ' + text)
        await new Promise((ok) => setTimeout(ok, 20))
      }
    },
    /** Chooses some of the words that are there. */
    choose: async (words: string) => {
      await box.evaluate((el, words) => {
        const { view } = (el as Inside).cmTile!.root
        const at = view.state.doc.toString().indexOf(words)
        if (at < 0) throw Error('Not written: ' + words)
        view.focus()
        view.dispatch({ selection: { anchor: at, head: at + words.length }, userEvent: 'select' })
      }, words)
    },
    hint: () => box.getAttribute('aria-placeholder')
  })
}
export type Writing = typeof writing
module.exports = writing
