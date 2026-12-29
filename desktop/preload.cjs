// The only things the page can ask the desktop app for: the normal Windows windows to choose a folder or pictures, and to keep an API key.
// A key can be handed in or removed, never read back.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  pickFolder: (start, why) => ipcRenderer.invoke('pick-folder', String(start ?? ''), String(why ?? '')),
  pickPictures: () => ipcRenderer.invoke('pick-pictures'),
  saveKey: (key, which) => ipcRenderer.invoke('save-key', String(key), String(which ?? 'claude')),
  removeKey: (which) => ipcRenderer.invoke('remove-key', String(which ?? 'claude')),
});
