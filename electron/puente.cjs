const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pluma', {
  plataforma: process.platform,
  elegirCarpeta: () => ipcRenderer.invoke('elegir-carpeta'),
});
