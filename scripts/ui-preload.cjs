const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('companion',{
  snapshot:()=>ipcRenderer.invoke('snapshot'),
  guides:x=>ipcRenderer.invoke('guides',x),
  copy:id=>ipcRenderer.invoke('copy',id),
  subscribe:fn=>ipcRenderer.on('state',(_e,s)=>fn(s))
});
