'use strict';
const $=id=>document.getElementById(id); let selected,resultId,step=0;
function render(s){
  $('circles').replaceChildren();
  for(const [i,t] of s.tasks.entries()){
    const b=document.createElement('button');b.textContent=String(i+1);b.setAttribute('aria-label',`${t.title}: ${t.state}`);b.onclick=()=>{selected=t.id;render(s);};$('circles').append(b);
  }
  const t=s.tasks.find(t=>t.id===selected)||s.tasks.at(-1);
  if(t){$('status').textContent=t.state;$('work').textContent=t.title;$('history').replaceChildren();const list=document.createElement('ol');for(const h of t.history){const li=document.createElement('li'),strong=document.createElement('strong');strong.textContent=h.state;li.append(strong,document.createTextNode(h.label));list.append(li);}$('history').append(list);}
  $('result').hidden=!t?.result;
  resultId=t?.result?t.id:null;
  $('copied').textContent='';
  if(resultId)$('answer').textContent=t.result;
  // Desktop geometry is deliberately not drawn inside this renderer window.
  // A native click-through overlay must translate it using its display origin.
  $('guide').hidden=true;
  if(s.preferences){$('guides').checked=s.preferences.features.guides;$('features').replaceChildren();for(const [k,v] of Object.entries(s.preferences.features)){const li=document.createElement('li');li.textContent=`${k}: ${v?'enabled':'off'} · access not tested`;$('features').append(li);}}
}
$('settings').onclick=()=>$('preferences').showModal();
$('guides').onchange=()=>window.companion.guides($('guides').checked);
$('copy').onclick=async()=>{
  const id=resultId;
  if(!id)return;
  const copied=await window.companion.copy(id);
  if(resultId===id)$('copied').textContent=copied?'Copied':'Copy unavailable';
};
const steps=['Welcome','Choose voice and grant access','Choose shortcut','Real practice'];
function showStep(){$('step').textContent=steps[step];$('steptext').textContent=step===0?'Your existing choices stay in place.':'Not ready: setup integration is still being built.';$('next').hidden=step===3;}
$('replay').onclick=()=>{step=0;$('onboarding').hidden=false;showStep();};
$('next').onclick=()=>{step=Math.min(3,step+1);showStep();};
$('cancel').onclick=()=>{$('onboarding').hidden=true;};
window.companion.snapshot().then(render);
if(window.companion.subscribe)window.companion.subscribe(render);
