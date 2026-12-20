const {spawnSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'voice-bubble-next-ui-'));
const env={...process.env,BUBBLE_TEST_PROFILE:profile,BUBBLE_TEST_ARTIFACTS:path.resolve('artifacts')};delete env.ELECTRON_RUN_AS_NODE;
const result=spawnSync(require('electron'),[path.join(__dirname,'ui-runner.cjs')],{env,windowsHide:true,encoding:'utf8',timeout:30000});
process.stdout.write(result.stdout||'');process.stderr.write(result.stderr||'');if(result.error)console.error(result.error.message);process.exitCode=result.status??1;
