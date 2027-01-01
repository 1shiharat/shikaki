const { setTimeout: pause } = require('node:timers/promises')
// Explicitly await asynchronous Electron IPC predicates before testing their result.
module.exports = async function until(
  page: import('playwright').Page,
  predicate: (arg: unknown) => boolean | Promise<boolean>,
  arg: unknown,
  { timeout = 12000 } = {}
) {
  const start = Date.now()
  while (!(await page.evaluate(predicate, arg))) {
    if (Date.now() - start >= timeout) throw Error('Timed out waiting for ' + String(predicate))
    await pause(20)
  }
}
