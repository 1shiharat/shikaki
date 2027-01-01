import type { Bridge } from '../shared/ipc'
import { ipcRenderer, contextBridge, webUtils } from 'electron'
contextBridge.exposeInMainWorld('shikaki', {
  call: (action, payload) => ipcRenderer.invoke('request', action, payload ?? {}),
  placeOf: (file) => webUtils.getPathForFile(file),
  listen: (fn) => {
    const handler = (_: Electron.IpcRendererEvent, ...args: import('../shared/ipc').NotificationArgs) =>
      fn(...args)
    ipcRenderer.on('event', handler)
    return () => {
      ipcRenderer.removeListener('event', handler)
    }
  }
} satisfies Bridge)
