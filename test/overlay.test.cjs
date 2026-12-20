const {test}=require('node:test'),assert=require('node:assert/strict');
const {Overlay}=require('../src/overlay.cjs');
test('hide while loading cannot resurrect guide or focus a window',async()=>{
  const calls=[];let ready;
  class Window{
    constructor(options){assert.equal(options.focusable,false);assert.equal(options.show,false);}
    setIgnoreMouseEvents(v){calls.push(['ignore',v]);}setFocusable(v){calls.push(['focusable',v]);}setContentProtection(v){calls.push(['protected',v]);}
    loadFile(){return new Promise(r=>ready=r);} hide(){calls.push(['hide']);}setBounds(){calls.push(['bounds']);}showInactive(){calls.push(['show']);}destroy(){}
  }
  const overlay=new Overlay(Window),pending=overlay.show({x:10,y:20,width:50,height:40,expires:performance.now()+1000});
  overlay.hide();ready();await pending;assert.equal(calls.some(c=>c[0]==='show'),false);assert.ok(calls.some(c=>c[0]==='ignore'&&c[1]===true));overlay.close();
});
