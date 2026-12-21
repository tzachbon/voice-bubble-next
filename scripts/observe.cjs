'use strict';
const { _electron } = require('playwright-core');
const { audioTiming } = require('./evidence.cjs');
const path = require('node:path'),
  fs = require('node:fs');
const dir = process.env.VBN_PROBE;
const exe = process.env.VBN_EXE;
(async () => {
  const profile = path.join(dir, 'profile');
  const launchedAt = Date.now();
  const app = await _electron.launch({
    executablePath: exe || require('electron'),
    args: [
      ...(exe ? [] : [path.resolve(__dirname, '..')]),
      '--start-hidden',
      '--disable-gpu',
      '--user-data-dir=' + profile,
      ...process.argv.slice(2),
    ],
    env: process.env,
    timeout: 30000,
  });
  try {
    const page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    const evaluate = (code) => page.evaluate(code);
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = (text) => {
        globalThis.copied = text;
      };
    });
    let clicked = false;
    // Tap the same Web Audio edges that feed the output device, before the OS mute.
    await evaluate(`{
        const connect=AudioBufferSourceNode.prototype.connect;
        window.output=[];
        window.blocks=[];
        window.turns=[];
        // This isolated profile receives only the fixture recording. Retain
        // the visible transcript locally if a failed call never yields a card.
        window.captions=[];
        const line=document.querySelector('.heard-line');
        new MutationObserver(()=>captions.push(line.textContent)).observe(line,{childList:true});
        const bubble=document.querySelector('.bubble');
        const readiness=new MutationObserver(checkReady);
        function checkReady(){
          if(bubble.dataset.ready==='true'){
            window.readyAt=Date.now();
            readiness.disconnect();
          }
        }
        // If readiness predates attachment there is no observed transition.
        // Leave the timestamp missing so startup comparisons fail closed.
        if(bubble.dataset.ready!=='true')
          readiness.observe(bubble,{attributes:true,attributeFilter:['data-ready']});
        const open=AudioContext.prototype.createMediaStreamSource;
        AudioContext.prototype.createMediaStreamSource=function(stream){
          window.mic=stream;
          const source=open.call(this,stream);
          const meter=this.createScriptProcessor(2048,1,1);
          meter.onaudioprocess=e=>{
            const samples=e.inputBuffer.getChannelData(0);
            if(samples.some(s=>Math.abs(s)>.025)){
              const now=Date.now();
              if(!turns.length||now-turns.at(-1).end>650)turns.push({start:now});
              turns.at(-1).end=now;
            }
          };
          source.connect(meter);meter.connect(this.destination);
          return source;
        };
        AudioBufferSourceNode.prototype.connect=function(dest,...rest){
          if(dest===this.context.destination){
            // Capture the source's identity now. The card can appear mid-reply.
            const finding=!!document.querySelector('.bubble').dataset.speechTask;
            const tap=this.context.createScriptProcessor(2048,1,1);
            let lastEnd;
            tap.onaudioprocess=e=>{
              const samples=e.inputBuffer.getChannelData(0);
              e.outputBuffer.getChannelData(0).set(samples);
              if(samples.some(x=>Math.abs(x)>.001)){
                blocks.push({at:Date.now(),end:output.length+samples.length,finding,size:samples.length});
              }else{
                // Keep real pauses for ASR, without counting quiet frames as speech.
                // A previous source must stop recording silence as soon as another speaks.
                if(lastEnd!==output.length || output.length-blocks.at(-1).end>=e.inputBuffer.sampleRate*.3) return;
              }
              output.push(...samples);
              lastEnd=output.length;
            };
            tap.connect(dest);
            this.addEventListener('ended',()=>{
              if(finding && this.buffer){
                window.outputRate=this.context.sampleRate;
              }
            });
            return connect.call(this,tap,...rest);
          }
          return connect.call(this,dest,...rest);
        }
      };void 0`);
    if (process.env.VBN_SCENARIO === 'drop')
      await evaluate(`{
      const start=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){
        if(!window.dropped){window.dropped=true;return}
        return start.apply(this,args);
      }
    };void 0`);
    if (process.env.VBN_WARM)
      await page.waitForSelector('.bubble[data-ready=true]', { state: 'attached', timeout: 60000 });
    await evaluate("document.querySelector('.orb').click()");
    let mutedAt;
    if (process.env.VBN_SCENARIO === 'mute') {
      await page.waitForFunction(() => document.querySelector('.work').textContent === 'Task attempted');
      mutedAt = await evaluate(`(()=>{
        if (!mic.active) throw Error('Expected live microphone');
        document.querySelector('.mute').click();
        return Date.now();
      })()`);
    }
    if (process.env.VBN_SCENARIO === 'stop') {
      await page.waitForFunction(() => document.querySelector('.status span').textContent === 'Working');
      await evaluate("document.querySelector('.close').click()");
      await page.waitForFunction(() => !mic.active);
      await new Promise((resolve) => setTimeout(resolve, 5500));
      console.log('OBS ' + JSON.stringify({ release: true }));
      return;
    }
    const deadline = Date.now() + (process.env.VBN_SCENARIO === 'drop' ? 18000 : 65000);
    while (Date.now() < deadline) {
      const ui = await evaluate(
        "({status:document.querySelector('.status').innerText,work:document.querySelector('.work').textContent,card:document.querySelector('.result').hidden?'':document.querySelector('#result-text').textContent})",
      );
      if (process.env.VBN_SCENARIO === 'lost' && ui.work === 'Task unknown' && !ui.card) {
        console.log('OBS ' + JSON.stringify(ui));
        return;
      }
      if (
        /denied|unavailable|invalid|cannot|stopped/i.test(ui.status) ||
        ui.work.includes('not yet available') ||
        /failed|blocked|unknown/i.test(ui.work)
      )
        throw Error(JSON.stringify(ui));
      if (ui.card) {
        if (!clicked) {
          clicked = true;
          await evaluate("document.querySelector('.copy-result').click()");
          await page.screenshot({ path: path.join(dir, 'card.png') });
        }
        if (mutedAt) {
          const copied = await app.evaluate(() => globalThis.copied);
          const capture = await evaluate('({release:!mic.active, samples:output.length})');
          console.log('OBS ' + JSON.stringify({ ...ui, ...capture, copied, mutedAt }));
          return;
        }
        if (
          await evaluate("!!window.outputRate && document.querySelector('.bubble').dataset.speech==='ended'")
        ) {
          const { rate, samples, blocks } = await evaluate('({rate:outputRate,samples:output,blocks})');
          fs.writeFileSync(
            path.join(dir, 'output.pcm'),
            Buffer.from(
              Int16Array.from(samples, (x) => Math.round(32767 * Math.max(-1, Math.min(1, x)))).buffer,
            ),
          );
          const copied = await app.evaluate(() => globalThis.copied);
          const release = await evaluate(`(()=>{
              const micWasLive=mic.active;
              document.querySelector('.mute').click();
              return micWasLive&&!mic.active;
            })()`);
          if (process.env.VBN_REPLAY === '1') {
            await evaluate(`(async()=>{
              window.previousMic=mic;
              document.querySelector('.close').click();
              window.output=[];
              window.outputRate=null;
              document.querySelector('.details').click();
              document.querySelector('[data-command=repeat]').click();
            })()`);
            await page.waitForFunction(
              () =>
                outputRate &&
                output.length > outputRate &&
                document.querySelector('.status span').textContent === 'Tap to talk',
              null,
              { timeout: 25000 },
            );
            const replay = await evaluate('({samples:output, micClosed:mic===previousMic&&!mic.active})');
            if (!replay.micClosed) throw Error('Replay opened the microphone');
            fs.writeFileSync(
              path.join(dir, 'replay.pcm'),
              Buffer.from(
                Int16Array.from(replay.samples, (x) => Math.round(32767 * Math.max(-1, Math.min(1, x))))
                  .buffer,
              ),
            );
          }
          console.log(
            'OBS ' +
              JSON.stringify({
                ...ui,
                launchedAt,
                readyAt: await evaluate('window.readyAt'),
                copied,
                turns: await evaluate('turns'),
                voiced: (blocks.reduce((n, block) => n + block.size, 0) * 1000) / rate,
                rate,
                ...audioTiming(blocks),
                blocks,
                release,
                dropped: await evaluate('!!window.dropped'),
                at: Date.now(),
              }),
          );
          return;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    console.log('OBS ' + JSON.stringify({ captions: await evaluate('window.captions') }));
    throw Error('No verified card with audible findings');
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
