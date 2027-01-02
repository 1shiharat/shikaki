/** From the folder of one file to another one. */
export function between(from: string, to: string) {
  const start = from.split('/').slice(0, -1)
  const end = to.split('/')
  while (start.length && end.length > 1 && start[0] === end[0]) {
    start.shift()
    end.shift()
  }
  return [...start.map(() => '..'), ...end].join('/')
}
/** An address the way it is written in a file that is shown under `page`. Others stay as they are. */
export function saidFrom(src: string, page: string) {
  const at = URL.parse(page)
  const to = URL.parse(src)
  if (!at?.host || !to || to.protocol !== at.protocol || to.host !== at.host) return src
  return between(at.pathname.slice(1), to.pathname.slice(1)) + to.search + to.hash
}
/** The name of a file as an address. What begins a question or a place in an address is part of the name. */
export const addressOf = (name: string) => encodeURI(name).replace(/[?#]/g, encodeURIComponent)
/** Where a file is shown. The scheme belongs to files alone. */
export const paperScheme = 'shikaki-paper'
export const paperPage = (id: number, file: string) =>
  `${paperScheme}://paper-${id}/${(file || 'paper.html').split(/[\\/]/).map(encodeURIComponent).join('/')}`
