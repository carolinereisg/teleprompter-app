// Ponte segura entre a tela do teleprompter e o computador (pasta e arquivos)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tpDesktop', {
  platform: process.platform,
  getFolder: () => ipcRenderer.invoke('folder:get'),
  chooseFolder: () => ipcRenderer.invoke('folder:choose'),
  openFolder: () => ipcRenderer.invoke('folder:open'),
  fileOpen: name => ipcRenderer.invoke('file:open', name),
  fileWrite: (id, data) => ipcRenderer.invoke('file:write', id, data),
  fileWriteAt: (id, pos, data) => ipcRenderer.invoke('file:writeAt', id, pos, data),
  fileClose: id => ipcRenderer.invoke('file:close', id),
  showFile: p => ipcRenderer.invoke('file:show', p)
});
