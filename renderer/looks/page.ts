import { looks, type Looks } from './engine'

// Built on its own and put into a page, into a world where its scripts cannot reach it.
declare global {
  var __shikakiLooks: { begin: (paper: boolean) => void; end: () => void; now?: Looks } | undefined
}
const made: NonNullable<typeof globalThis.__shikakiLooks> = {
  begin(paper) {
    made.now?.stop()
    made.now = looks(paper)
  },
  end() {
    made.now?.stop()
    made.now = undefined
  }
}
globalThis.__shikakiLooks ??= made
