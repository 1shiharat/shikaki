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
/** Puts a script of Node where a program is looked for. Windows starts it the way npm does, by a wrapper. */
function program(file: string, text: string) {
  const fs = require('node:fs') as typeof import('node:fs')
  const path = require('node:path') as typeof import('node:path')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, { mode: 0o755 })
  if (process.platform !== 'win32') return file
  const wrapper = [
    '@ECHO off',
    'SETLOCAL',
    'SET dp0=%~dp0',
    'SET "_prog=node"',
    `"%_prog%"  "%dp0%\\${path.basename(file)}" %*`
  ]
  fs.writeFileSync(file + '.cmd', wrapper.join('\r\n') + '\r\n')
  return file + '.cmd'
}
/** Like `program`, for what has to be a real program on Windows. The compiler comes with the system there. */
function native(file: string, text: string) {
  program(file, text)
  if (process.platform !== 'win32') return file
  const fs = require('node:fs') as typeof import('node:fs')
  const path = require('node:path') as typeof import('node:path')
  fs.rmSync(file + '.cmd')
  const source = `using System; using System.Diagnostics;
class Start { static int Main() {
  var line = Environment.CommandLine; var end = line[0] == '"' ? line.IndexOf('"', 1) + 1 : (line + " ").IndexOf(' ');
  var start = new ProcessStartInfo(@"${process.execPath}", "\\"" + @"${file}" + "\\" " + line.Substring(end)) { UseShellExecute = false };
  var child = Process.Start(start); child.WaitForExit(); return child.ExitCode;
} }`
  fs.writeFileSync(file + '.cs', source)
  const compiler = path.join(process.env.SystemRoot!, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
  const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
  execFileSync(compiler, ['/nologo', '/out:' + file + '.exe', file + '.cs'])
  return file + '.exe'
}
module.exports = { bridge, memoryVault, native, program }
