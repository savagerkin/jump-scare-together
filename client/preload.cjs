const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('nightshift', {
  command: (action, data) => ipcRenderer.invoke('command', action, data),
  overlay: data => ipcRenderer.send('overlay', data),
  on: (channel, callback) => {
    if (['state', 'notice', 'armed', 'prepare', 'play', 'hide', 'volume', 'library', 'hosting', 'connection'].includes(channel)) ipcRenderer.on(channel, (_, data) => callback(data));
  }
});
