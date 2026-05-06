const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dividendDashboard', {
  selectFolder: () => ipcRenderer.invoke('dialog:select-folder'),
});
