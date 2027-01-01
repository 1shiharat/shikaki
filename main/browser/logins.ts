import { app, clipboard, dialog, shell, systemPreferences } from 'electron'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { inputs, type Payload } from '../../shared/ipc'
import type { LoginBook } from '../../shared/browser'
import { siteOf, writeLogins } from '../../core/browser/logins'
import type { Vault } from './vault'

const COPIED = 60000
/** How long somebody who has shown who they are is not asked again. */
const TRUSTED = 60000
/** What the window may do with the passwords. One of them leaves only after the system has made sure who asks. */
export function loginBook(win: Electron.BrowserWindow, vault: Vault, changed: () => void) {
  const canProve = process.platform === 'darwin'
  let proved = 0
  /** The list with passwords that was read last, which should not stay around. */
  let brought = ''
  /** Handing out all of them at once is asked about every time. */
  async function prove(why: string, anew = false) {
    if (!canProve) throw Error('NoProof')
    if (!anew && Date.now() - proved < TRUSTED) return
    // Touch ID, or the password of this computer where there is none.
    await systemPreferences.promptTouchID(why)
    proved = Date.now()
  }
  const book = (): LoginBook => {
    const trouble = vault.trouble()
    return trouble
      ? { logins: [], never: [], off: false, trouble, proof: canProve }
      : { logins: vault.list(), never: vault.never(), off: vault.off, proof: canProve }
  }
  return {
    actions: {
      logins: [inputs.logins, book] as const,
      login: [
        inputs.login,
        (p: Payload<'login'>) => {
          switch (p.do) {
            case 'add':
              vault.keep({ site: siteOf(p.site), user: p.user, password: p.password })
              break
            case 'edit':
              vault.change(p.id, { user: p.user, password: p.password })
              break
            case 'remove':
              vault.remove(p.id)
              break
            case 'back':
              vault.back()
              break
            case 'ask':
              vault.ask(p.site, p.never)
              break
            case 'turn':
              vault.turn(p.off)
          }
          changed()
          return book()
        }
      ] as const,
      openLogin: [
        inputs.openLogin,
        async ({ id, how, why }: Payload<'openLogin'>) => {
          await prove(why)
          const { password } = vault.open(id)
          if (how === 'show') return password
          clipboard.writeText(password)
          setTimeout(() => {
            void clipboard.readText().then((now) => now === password && clipboard.clear())
          }, COPIED).unref()
          return ''
        }
      ] as const,
      saveLogins: [
        inputs.saveLogins,
        async ({ why }: Payload<'saveLogins'>) => {
          await prove(why, true)
          const { filePath, canceled } = await dialog.showSaveDialog(win, {
            defaultPath: path.join(app.getPath('downloads'), 'passwords.csv'),
            filters: [{ name: 'CSV', extensions: ['csv'] }]
          })
          if (canceled || !filePath) return false
          await writeFile(filePath, writeLogins(vault.all()), { mode: 0o600 })
          return true
        }
      ] as const,
      trashBrought: [
        inputs.trashBrought,
        async () => {
          if (!brought) throw Error('Missing')
          await shell.trashItem(brought)
          brought = ''
        }
      ] as const
    },
    read: (file: string) => {
      brought = file
    }
  }
}
