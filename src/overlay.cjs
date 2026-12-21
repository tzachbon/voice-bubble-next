'use strict';
const path=require('node:path');
// Native presentation only. Caller must hide and await before taking agent input.
// setContentProtection is defense in depth, not proof of exclusion on every OS.
class Overlay {
  constructor(BrowserWindow){this.Window=BrowserWindow;this.window=null;this.timer=null;this.generation=0;}
  hide(){
    this.generation++;clearTimeout(this.timer);
    if(this.window?.isDestroyed?.())this.window=null;
    this.window?.hide();
  }
  async show(guide){
    this.hide();if(!guide)return;
    if(![guide.x,guide.y,guide.width,guide.height,guide.expires].every(Number.isFinite)||guide.width<=0||guide.height<=0||guide.expires<=performance.now())return;
    const generation=this.generation;
    if(!this.window){
      this.window=new this.Window({show:false,frame:false,transparent:true,focusable:false,skipTaskbar:true,alwaysOnTop:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
      this.window.setIgnoreMouseEvents(true);this.window.setFocusable(false);this.window.setContentProtection(true);
      this.loaded=this.window.loadFile(path.join(__dirname,'overlay.html'));
    }
    await this.loaded;if(this.generation!==generation||guide.expires<=performance.now())return;
    this.window.setBounds({x:Math.floor(guide.x)-3,y:Math.floor(guide.y)-3,width:Math.ceil(guide.width)+6,height:Math.ceil(guide.height)+6});
    this.window.showInactive();this.timer=setTimeout(()=>this.hide(),Math.max(0,guide.expires-performance.now()));
  }
  close(){this.hide();this.window?.destroy();this.window=null;}
}
module.exports={Overlay};
