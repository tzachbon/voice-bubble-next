'use strict';
// Presentation projection only. Never schedules work or selects an action.
const phases = new Set(['queued', 'running', 'attempted', 'checking', 'blocked', 'failed', 'unknown']);
const terminal = new Set(['verified', 'cancelled', 'blocked', 'failed', 'unknown']);
const id = x => typeof x === 'string' && /^[\w:.-]{1,128}$/.test(x);
const text = x => typeof x === 'string' && x.length <= 1000;
class Activity {
  constructor(now = () => performance.now()) { this.now = now; this.tasks = new Map(); this.guide = null; this.enabled = true; }
  accept(e) {
    if (!e || !id(e.task) || !Number.isSafeInteger(e.revision) || e.revision < 0 || !Number.isSafeInteger(e.seq) || e.seq < 0) return false;
    let task = this.tasks.get(e.task);
    if (!task) {
      if (e.type !== 'submitted' || !text(e.title) || e.seq!==0) return false;
      if(this.tasks.size>=100){
        const retired=[...this.tasks.values()].find(t=>terminal.has(t.state));
        if(!retired)return false;
        this.tasks.delete(retired.id);this.clear(retired.id);
      }
      task = {id:e.task, revision:e.revision, seq:-1, observationSeq:-1, title:e.title, state:'queued', history:[], action:null};
      this.tasks.set(e.task, task);
    }
    if (e.revision !== task.revision || e.seq <= task.seq || terminal.has(task.state)) return false;
    if(e.seq !== task.seq+1){this.clear(e.task);task.state='unknown';return false;}
    if (e.type === 'submitted' && task.seq !== -1) return false;
    if (e.type === 'phase' && (!phases.has(e.phase) || !text(e.label))) return false;
    if (e.type === 'dispatch' && (!id(e.action) || !id(e.target) || !text(e.label))) return false;
    if (!['submitted','phase','dispatch'].includes(e.type)) return false;
    task.seq = e.seq;
    if (e.type === 'phase') task.state = e.phase;
    if (e.type === 'dispatch') {
      task.state = 'attempted'; task.action = e.action; task.target = e.target; task.pendingEffect=true; task.dispatchedAt = this.now();
      this.guide = null; // Geometry must arrive on the separate observation channel.
    }
    if (terminal.has(task.state)) this.clear(e.task);
    task.history.push({revision:task.revision, state:task.state, label:e.label || 'Waiting', action:task.action});
    if(task.history.length>100)task.history.shift();
    return true;
  }
  // Invoked synchronously on user steering, before forwarding to the worker.
  steer(key) {
    const t = this.tasks.get(key); if (!t || terminal.has(t.state)) return false;
    t.revision++; t.seq = -1; t.observationSeq=-1; t.state = 'checking'; t.action = null; this.clear(key);
    t.history.push({revision:t.revision, state:'checking', label:'Direction changed. Waiting for a fresh observation.'});
    if(t.history.length>100)t.history.shift();
    return t.revision;
  }
  cancel(key, uncertain=false) {
    const t = this.tasks.get(key); if (!t || terminal.has(t.state)) return false;
    t.revision++; t.state = t.pendingEffect||uncertain ? 'unknown' : 'cancelled'; this.clear(key);
    t.history.push({revision:t.revision, state:t.state, label:t.state==='unknown' ? 'Stopped. The last action needs readback.' : 'Cancelled before dispatch.'});
    if(t.history.length>100)t.history.shift();
    return true;
  }
  observe(o) {
    const t = this.tasks.get(o?.task);
    if (!t || !id(t.action) || !id(t.target) || terminal.has(t.state) || o.revision !== t.revision || o.action !== t.action || o.target !== t.target || !id(o.observation) || !Number.isSafeInteger(o.seq) || o.seq<=t.observationSeq) return false;
    t.observationSeq=o.seq;
    // Receipt time is local. Worker timestamps cannot extend the guide lifetime.
    this.clear(t.id);
    if (o.result === 'verified' && o.afterAction === true) {
      // The short status limit does not apply to a verbatim, copyable finding.
      if (typeof o.summary !== 'string' || !o.summary.trim()) return false;
      t.state = 'verified'; t.result = o.summary; t.pendingEffect=false;
      t.history.push({revision:t.revision, state:'verified', label:o.summary, observation:o.observation});
      if(t.history.length>100)t.history.shift();
      return true;
    }
    if (o.result === 'lost') {
      t.state = 'unknown';
      t.history.push({revision:t.revision, state:'unknown', label:'Unverified: target unavailable', observation:o.observation});
      if(t.history.length>100)t.history.shift();
      return true;
    }
    const b=o.bounds, d=o.display;
    if (!this.enabled || o.visible !== true || o.unobscured !== true || !b || !d) return true;
    if (![b.x,b.y,b.width,b.height,d.x,d.y,d.scale].every(Number.isFinite) || b.width<=0 || b.height<=0 || d.scale<=0) return false;
    // Observer supplies physical pixels relative to one display and its DIP origin.
    this.guide={task:t.id, revision:t.revision, action:t.action, observation:o.observation, expires:this.now()+1200,
      x:d.x+b.x/d.scale,y:d.y+b.y/d.scale,width:b.width/d.scale,height:b.height/d.scale};
    return true;
  }
  clear(key) { if (!key || this.guide?.task === key) this.guide=null; }
  setGuides(enabled) { this.enabled=enabled === true; if (!this.enabled) this.clear(); }
  snapshot() { if(this.guide && this.now()>=this.guide.expires) this.clear(); return structuredClone({tasks:[...this.tasks.values()],guide:this.guide}); }
}
module.exports={Activity};
