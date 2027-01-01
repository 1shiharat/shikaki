const { app, BrowserWindow } = require('electron') as typeof import('electron')
app.setPath('logs', require('node:path').join(app.getPath('userData'), 'logs'))
void app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 760,
    height: 980,
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  await win.loadURL('about:blank')
})
