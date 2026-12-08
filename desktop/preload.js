const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('watermark', {
  choose: () => ipcRenderer.invoke('choose-image'),
  process: job => ipcRenderer.invoke('process-image', job)
});
