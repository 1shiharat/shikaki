import { contextBridge, ipcRenderer } from 'electron'
import type { QuickBridge } from '../shared/presence'

const send = (action: string, body: unknown, pictures?: string[]) =>
  ipcRenderer.invoke('quick', action, body, pictures)
contextBridge.exposeInMainWorld('quick', {
  act: send,
  ask: send,
  listen: (fn) => {
    ipcRenderer.on('quick', (_, kind: 'shown' | 'left') => fn(kind))
  }
} satisfies QuickBridge)
