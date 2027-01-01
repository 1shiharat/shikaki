import type { Page } from 'playwright'
import type { Action, Request, Reply } from '../shared/ipc'
function bridge(page: Page) {
  return <K extends Action>(key: K, value?: Request<K>) =>
    page.evaluate(({ key, value }) => window.shikaki.call<K>(key as K, value as Request<K>), {
      key,
      value
    }) as Promise<Reply<K>>
}
async function memoryVault(app: import('playwright').ElectronApplication) {
  await app.evaluate(({ safeStorage }) => {
    const values = new Map()
    const stub = {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => 'test',
      encryptString: (value: string) => {
        const id = crypto.randomUUID()
        values.set(id, value)
        return Buffer.from(id)
      },
      decryptString: (id: Buffer) => values.get(id.toString())
    }
    for (const [key, value] of Object.entries(stub)) Object.defineProperty(safeStorage, key, { value })
  })
}
module.exports = { bridge, memoryVault }
