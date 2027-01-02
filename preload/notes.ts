import { contextBridge, ipcRenderer } from 'electron'
import type { NoteBridge } from '../shared/notes'

contextBridge.exposeInMainWorld('notes', {
  ask: (ask, payload) => ipcRenderer.invoke('notes', ask, payload),
  listen: (then) => {
    ipcRenderer.on('notes', (_, news) => then(news))
  }
} satisfies NoteBridge)
