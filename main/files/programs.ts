import path from 'node:path'

const everywhere =
  'app pkg mpkg dmg command tool terminal workflow action scpt scptd applescript exe com bat cmd ps1 msi msp scr jar run appimage deb rpm desktop sh bash zsh fish webloc fileloc inetloc url appref-ms'
const windows =
  'js jse vbs vbe wsf wsh hta cpl reg lnk pif psm1 gadget msc py pyw chm application manifest msix msixbundle appx appxbundle appinstaller msu msp mst scf library-ms search-ms settingcontent-ms diagcab xll jnlp ps1xml sct wsc'
const names = new Set(everywhere.split(' '))
const more = new Set(windows.split(' '))
/** Whether opening something may start what stands in it, instead of only showing it. */
export function startsProgram(file: string, mode: number, platform: string = process.platform) {
  const kind = path.extname(file).slice(1).toLowerCase()
  if (names.has(kind)) return true
  if (platform === 'win32') return more.has(kind)
  // Without a kind the system goes by the permission. Documents often carry it for no reason.
  return !kind && (mode & 0o111) !== 0
}
