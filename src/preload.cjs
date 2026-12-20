'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('companion',{
  snapshot:()=>ipcRenderer.invoke('snapshot'),
  guides:value=>ipcRenderer.invoke('guides',value),
  copy:id=>ipcRenderer.invoke('copy',id),
  settings:()=>ipcRenderer.invoke('settings')
});
