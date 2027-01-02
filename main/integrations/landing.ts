import type { ServerResponse } from 'node:http'
import type { Landing } from '../../shared/integrations/catalog'

const escaped = (text: string) => text.replace(/[&<>"']/g, (x) => '&#' + x.charCodeAt(0) + ';')
const look =
  ':root{color-scheme:light dark}body{display:grid;place-content:center;min-height:90vh;margin:0;padding:24px;' +
  'font:16px/1.7 system-ui,sans-serif;text-align:center;color:CanvasText;background:Canvas}h1{font-size:1.4rem;margin:0 0 8px}p{margin:0}'
/** The last page the browser shows. It loads nothing and holds nothing of what was received. */
export function land(response: ServerResponse, agreed: boolean, words?: Landing) {
  response.writeHead(agreed ? 200 : 400, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"
  })
  const { lang, back } = words ?? { lang: 'en', back: '' }
  const title = words?.[agreed ? 'agreed' : 'refused'] ?? 'Shikaki'
  return `<!doctype html><html lang="${escaped(lang)}"><meta name="viewport" content="width=device-width"><title>${escaped(title)}</title><style>${look}</style><h1>${escaped(title)}</h1><p>${escaped(back)}</p></html>`
}
