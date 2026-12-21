'use strict';
const q=s=>document.querySelector(s); let selected,snapshot;
const dismissed=new Map();
const root=q('.bubble');root.dataset.state='disconnected';root.dataset.expanded='true';
q('.status span').textContent='Operator not connected';
q('.orb').setAttribute('aria-label','Operator not connected');
q('.orb').onclick=()=>{q('.work').hidden=false;q('.work').textContent='Local voice setup is not yet available';};
q('.mute').disabled=true;q('.pause').disabled=true;
q('.mute').title='No microphone is open';q('.pause').title='No operator is connected';
q('.options').onclick=()=>{q('.stack').hidden=!q('.stack').hidden;q('.options').setAttribute('aria-expanded',String(!q('.stack').hidden));};
q('.settings').hidden=false;q('.settings').onclick=()=>window.companion.settings?.();
q('.sensitivity').hidden=true;
q('.details').onclick=()=>{q('#task-history').hidden=!q('#task-history').hidden;q('.details').setAttribute('aria-expanded',String(!q('#task-history').hidden));};
function render(s){
  snapshot=s;const jobs=q('.jobs');jobs.replaceChildren();
  for(const id of dismissed.keys())if(!s.tasks.some(t=>t.id===id))dismissed.delete(id);
  for(const [i,t] of s.tasks.entries()){
    const button=document.createElement('button');button.className=i===0?'active':'waiting';button.textContent=String(i+1);button.setAttribute('aria-label',`Task ${i+1}: ${t.state}`);button.onclick=()=>{selected=t.id;dismissed.delete(t.id);q('#task-history').hidden=false;render(snapshot);};jobs.append(button);
  }
  const t=s.tasks.find(t=>t.id===selected)||s.tasks.at(-1);
  q('.work').hidden=!t;if(t)q('.work').textContent=t.state==='verified'?'Result verified':`Task ${t.state}`;
  q('#task-history').replaceChildren();
  if(t){const title=document.createElement('strong');title.textContent=t.title;q('#task-history').append(title);const list=document.createElement('ol');for(const h of t.history){const li=document.createElement('li');li.textContent=`${h.state}: ${h.label}`;list.append(li);}q('#task-history').append(list);}
  if(t&&window.companion.onVoice){
    const commands=t.result?['repeat']:['queued','running','attempted','checking'].includes(t.state)?['steer','cancel']:[];
    for(const command of commands){
      const button=document.createElement('button');
      button.textContent=({repeat:'Speak again',cancel:'Stop',steer:'Change direction'})[command];
      button.dataset.command=command;button.dataset.task=t.id;
      q('#task-history').append(button);
    }
  }
  const visible=!!t?.result && dismissed.get(t.id)!==t.revision;
  q('.result').hidden=!visible;q('.copy-result').hidden=!visible;
  root.dataset.result=String(visible);
  const copy=q('.copy-result');
  copy.textContent='Copy';
  copy.onclick=null;
  if(visible){
    q('#result-text').textContent=t.result;
    copy.onclick=async function confirmCopy(){
      const copied=await window.companion.copy(t.id);
      if(copy.onclick===confirmCopy)copy.textContent=copied?'Copied':'Copy unavailable';
    };
  }
  q('.dismiss-result').onclick=()=>{if(t){dismissed.set(t.id,t.revision);render(snapshot);}};
}
window.companion.snapshot().then(render);
window.companion.subscribe?.(render);
