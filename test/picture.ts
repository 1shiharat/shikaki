/**
 * Writes one documentation image. Entrances are shown finished, and passing messages are left out
 * because they cover the controls the image explains.
 */
module.exports = (target: import('playwright').Page | import('playwright').Locator, file: string) =>
  target.screenshot({
    path: file,
    scale: 'css',
    animations: 'disabled',
    style: '.toasts { visibility: hidden }'
  })
