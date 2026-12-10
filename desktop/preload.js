const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('watermark', {
  choose: multiple => ipcRenderer.invoke('choose-image', multiple),
  exportDiagnostics: records => ipcRenderer.invoke('export-diagnostics', records),
  onProgress: callback => ipcRenderer.on('batch-progress', (_event, item) => callback(item)),
  process: job => ipcRenderer.invoke('process-image', job)
});
