const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dividendDashboard', {
  selectFolder: () => ipcRenderer.invoke('dialog:select-folder'),
  openExternal: (url) => ipcRenderer.invoke('link:open-external', url),
  openStatementPortal: (options) => ipcRenderer.invoke('statements:open-portal', options),
  onStatementDownload: (callback) => {
    const listener = (_event, payload) => callback(payload || {});
    ipcRenderer.on('statements:download-event', listener);
    return () => ipcRenderer.removeListener('statements:download-event', listener);
  },
  onAskSelection: (callback) => {
    const listener = (_event, text) => callback(String(text || ''));
    ipcRenderer.on('assistant:ask-selection', listener);
    return () => ipcRenderer.removeListener('assistant:ask-selection', listener);
  },
});
