// The only things the page can ask the desktop app for: the normal Windows windows to choose a folder or pictures, to keep an API key, and to update the app.
// A key can be handed in or removed, never read back.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  pickFolder: (start, why) => ipcRenderer.invoke('pick-folder', String(start ?? ''), String(why ?? '')),
  pickPictures: () => ipcRenderer.invoke('pick-pictures'),
  saveKey: (key, which) => ipcRenderer.invoke('save-key', String(key), String(which ?? 'claude')),
  update: () => ipcRenderer.invoke('update'),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdate: (f) => { const on = (_e, now) => f(now); ipcRenderer.on('update', on); return () => ipcRenderer.off('update', on); },
  removeKey: (which) => ipcRenderer.invoke('remove-key', String(which ?? 'claude')),
});
