const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('lol', {
  call: (action, data) => ipcRenderer.invoke('browser', action, data),
  listen: callback => ipcRenderer.on('update', (_, event, data) => callback(event, data))
})
