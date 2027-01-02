import { contextBridge, ipcRenderer } from 'electron'
import type { PanelBridge } from '../shared/looks'

contextBridge.exposeInMainWorld('looking', {
  ask: (ask) => ipcRenderer.invoke('looks', ask),
  listen: (then) => {
    ipcRenderer.on('looks', (_, news) => then(news))
  }
} satisfies PanelBridge)
