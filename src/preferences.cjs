'use strict';
const features=['voice','screen','computer','handsFree','routine','browser','selection','editing','memorySuggestions','tasks','launchAtLogin','guides'];
function defaults() { return {features:Object.fromEntries(features.map(k=>[k,true])), permissions:{}, voice:'local', reasoning:'local', vision:'local', shortcut:'CommandOrControl+Shift+Space', debug:false}; }
function merge(saved) {
  const p=defaults();
  for(const k of features) if(typeof saved?.features?.[k]==='boolean') p.features[k]=saved.features[k];
  // Permission readiness is never restored from disk. Probe again each launch.
  return p;
}
module.exports={defaults,merge,features};
