// Isolated negative control: corrupt only a disposable source copy.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'bubble-mutation-'));
for(const dir of ['src','test'])fs.mkdirSync(path.join(root,dir));
for(const file of ['src/activity.cjs','src/preferences.cjs','test/activity.test.cjs'])fs.copyFileSync(path.resolve(file),path.join(root,file));
const target=path.join(root,'src/activity.cjs'),source=fs.readFileSync(target,'utf8');
const broken=source.replace('o.revision !== t.revision','false');
if(broken===source)throw Error('Mutation did not apply');
fs.writeFileSync(target,broken);
const run=()=>spawnSync(process.execPath,['--test','test/activity.test.cjs'],{cwd:root,encoding:'utf8',timeout:10000});
const red=run();fs.writeFileSync(target,source);const green=run();
fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/mutation.txt',`MUTATION: remove observation revision guard\nRED exit ${red.status}\n${red.stdout}\nGREEN exit ${green.status}\n${green.stdout}`);
if(red.status!==1||green.status!==0)throw Error(`Unexpected red/green ${red.status}/${green.status}`);
console.log('PASS isolated mutation rejected (exit 1), restored code accepted (exit 0)');
