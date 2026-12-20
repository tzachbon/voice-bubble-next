'use strict';
const {app,BrowserWindow,ipcMain,clipboard}=require('electron');
const path=require('node:path');
const fs=require('node:fs');
const {Activity}=require('./activity.cjs');
const {merge}=require('./preferences.cjs');
const activity=new Activity();
let win, prefs;
const root=path.join(app.getPath('appData'),'Voice Bubble Next Preview');
app.setPath('userData',root);
app.whenReady().then(()=>{
  let saved; try{saved=JSON.parse(fs.readFileSync(path.join(root,'preferences.json'),'utf8'));}catch{}
  prefs=merge(saved); activity.setGuides(prefs.features.guides);
  win=new BrowserWindow({width:540,height:560,show:false,backgroundColor:'#10131c',webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  ipcMain.handle('snapshot',()=>({...activity.snapshot(),preferences:prefs}));
  ipcMain.handle('guides',(_e,enabled)=>{
    prefs.features.guides=enabled===true; activity.setGuides(prefs.features.guides);
    fs.mkdirSync(root,{recursive:true}); fs.writeFileSync(path.join(root,'preferences.json'),JSON.stringify(prefs));
    return prefs.features.guides;
  });
  ipcMain.handle('copy',(_e,id)=>{const result=activity.tasks.get(id)?.result; if(result) clipboard.writeText(result); return !!result;});
  ipcMain.handle('settings',()=>{win.setSize(780,640);return win.loadFile(path.join(__dirname,'index.html'));});
  win.loadFile(path.join(__dirname,'bubble.html')); win.once('ready-to-show',()=>win.show());
});
app.on('window-all-closed',()=>app.quit());
