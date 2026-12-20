// Controlled offscreen renderer integration. No microphone, desktop capture or input.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Activity}=require('../src/activity.cjs');
const {defaults}=require('../src/preferences.cjs');
app.disableHardwareAcceleration();
app.setPath('userData',process.env.BUBBLE_TEST_PROFILE);
const a=new Activity(),preferences=defaults();let copied='';
const snap=()=>({...a.snapshot(),preferences});
app.whenReady().then(async()=>{
  let win;
  try{
    ipcMain.handle('snapshot',snap);ipcMain.handle('guides',(_e,v)=>{preferences.features.guides=v;a.setGuides(v);return v;});ipcMain.handle('copy',(_e,id)=>{copied=a.tasks.get(id)?.result||'';return !!copied;});
    win=new BrowserWindow({width:780,height:740,show:false,webPreferences:{offscreen:true,preload:path.join(__dirname,'ui-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
    win.webContents.session.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')}));
    win.webContents.session.setPermissionRequestHandler((_w,_p,cb)=>cb(false));
    await win.loadFile(path.join(__dirname,'../src/index.html'));
    const evaluate=code=>win.webContents.executeJavaScript(code);
    const flush=async()=>{win.webContents.send('state',snap());await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');};
    await evaluate("document.getElementById('settings').click();document.getElementById('replay').click();document.getElementById('next').click()");
    assert.equal(await evaluate("document.getElementById('step').textContent"),'Choose voice and grant access');
    await evaluate("document.getElementById('cancel').click();document.querySelector('.close').click()");
    a.accept({type:'submitted',task:'goal1',revision:0,seq:0,title:'Read project discussion'});
    a.accept({type:'dispatch',task:'goal1',revision:0,seq:1,action:'read1',target:'thread1',label:'Reading conversation'});
    a.accept({type:'submitted',task:'goal2',revision:0,seq:0,title:'Another task waiting'});
    await flush();await evaluate("document.querySelector('#circles button').click()");
    assert.match(await evaluate("document.getElementById('history').textContent"),/Reading conversation/);
    a.steer('goal1');a.accept({type:'dispatch',task:'goal1',revision:1,seq:0,action:'read2',target:'thread2',label:'Reading the other conversation'});
    a.observe({task:'goal1',revision:0,action:'read1',target:'thread1',observation:'late',seq:0,result:'verified',afterAction:true,summary:'Wrong answer'});
    await flush();assert.equal(await evaluate("document.getElementById('result').hidden"),true);
    a.observe({task:'goal1',revision:1,action:'read2',target:'thread2',observation:'fresh',seq:0,result:'verified',afterAction:true,summary:'Fixture result: Mira moved the review to Sunday.\nThe draft remains unsent.'});
    await flush();await evaluate("document.getElementById('copy').click()");await evaluate('new Promise(r=>setTimeout(r,20))');
    assert.match(copied,/Sunday/);assert.equal(await evaluate("document.getElementById('copied').textContent"),'Copied');
    await evaluate("document.getElementById('notice').textContent='Controlled renderer test · synthetic task events · no operator or audio' ");
    fs.mkdirSync(process.env.BUBBLE_TEST_ARTIFACTS,{recursive:true});
    fs.writeFileSync(path.join(process.env.BUBBLE_TEST_ARTIFACTS,'renderer.png'),(await win.webContents.capturePage()).toPNG());
    fs.writeFileSync(path.join(process.env.BUBBLE_TEST_ARTIFACTS,'renderer-result.json'),JSON.stringify({mode:'simulation',checks:['onboarding replay/cancel','task history selection','stale result suppression','copy result'],snapshot:a.snapshot()},null,2));
    await win.loadFile(path.join(__dirname,'../src/bubble.html'));
    await flush();await evaluate("document.querySelector('.jobs button').click()");
    assert.match(await evaluate("document.getElementById('task-history').textContent"),/Sunday/);
    await evaluate("document.querySelector('.copy-result').click()");await evaluate('new Promise(r=>setTimeout(r,20))');
    assert.equal(await evaluate("document.querySelector('.copy-result').textContent"),'Copied');
    await evaluate("document.querySelector('.status span').textContent='Synthetic renderer test · no operator or audio'");
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    await new Promise(resolve=>{win.webContents.once('paint',resolve);win.webContents.invalidate();});
    fs.writeFileSync(path.join(process.env.BUBBLE_TEST_ARTIFACTS,'bubble.png'),(await win.webContents.capturePage()).toPNG());
    console.log('PASS offscreen production renderer interactions (synthetic operator and observer events)');
  }catch(e){console.error(e);process.exitCode=1;}finally{win?.destroy();app.exit(process.exitCode||0);}
});
