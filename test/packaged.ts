// Use Chromium's loopback endpoint for UI tests. No main process debugger is required.
const { chromium } = require('playwright') as typeof import('playwright')
const { spawn } = require('node:child_process') as typeof import('node:child_process')
async function launchPackage(executable: string, tmp: string, home: string) {
  const child = spawn(
    executable,
    [
      '--user-data-dir=' + home,
      '--disable-background-networking',
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0'
    ],
    { env: { ...process.env, HOME: tmp, SHIKAKI_HOME: home } }
  )
  child.stdout.resume()
  const exit = new Promise((resolve) => child.once('exit', resolve))
  try {
    const endpoint = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('No desktop endpoint')), 20000)
      child.once('error', reject)
      child.once('exit', () => {
        clearTimeout(timer)
        reject(Error('Package stopped'))
      })
      let buffer = ''
      child.stderr.on('data', (data: Buffer) => {
        buffer = (buffer + data).slice(-2000)
        const match = buffer.match(
          /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\da-f-]+)\s/
        )
        if (match) {
          clearTimeout(timer)
          resolve(match[1])
        }
      })
    })
    const browser = await chromium.connectOverCDP(endpoint, { timeout: 10000 })
    const context = browser.contexts()[0]
    const page = context.pages()[0] || (await context.waitForEvent('page', { timeout: 10000 }))
    await page.waitForURL('file:**', { timeout: 10000 })
    return {
      firstWindow: async () => page,
      close: async () => {
        await page.close().catch(() => undefined)
        const timer = setTimeout(() => child.kill(), 5000)
        await exit
        clearTimeout(timer)
        await browser.close()
      }
    }
  } catch (error) {
    child.kill()
    throw error
  }
}

export type LaunchPackage = typeof launchPackage
module.exports = launchPackage
