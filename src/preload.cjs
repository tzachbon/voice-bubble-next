'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('companion',{
  snapshot:()=>ipcRenderer.invoke('snapshot'),
  guides:value=>ipcRenderer.invoke('guides',value),
  copy:id=>ipcRenderer.invoke('copy',id),
  subscribe:fn=>ipcRenderer.on('state',(_e,s)=>fn(s)),
  onVoice:fn=>ipcRenderer.on('voice',(_e,k,v)=>fn(k,v)),
  call:(on,token)=>ipcRenderer.invoke('call',on,token),
  release:()=>ipcRenderer.invoke('release'),
  interrupt:()=>ipcRenderer.invoke('interrupt'),
  prepare:(pcm,rate)=>ipcRenderer.invoke('prepare',pcm,rate),
  resize:height=>ipcRenderer.invoke('resize',height),
  utterance:(pcm,rate,id,focus)=>ipcRenderer.invoke('utterance',pcm,rate,id,focus),
  cancel:id=>ipcRenderer.invoke('cancel',id),
  repeat:id=>ipcRenderer.invoke('repeat',id),
  settings:()=>ipcRenderer.invoke('settings')
});
