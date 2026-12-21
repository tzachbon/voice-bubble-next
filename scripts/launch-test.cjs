'use strict';
// Hidden packaged-app lifecycle. A second launch must surface the first instance
// without acquiring a microphone or opening a second store.
const { _electron } = require('playwright-core');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
(async () => {
  const receipt = require('../artifacts/installed.json');
  const executablePath = receipt.executable;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bubble-launch-'));
  const env = { ...process.env, APPDATA: root };
  delete env.ELECTRON_RUN_AS_NODE;
  const args = ['--start-hidden', '--no-shortcut', '--disable-gpu', '--mute-audio', '--user-data-dir=' + root];
  const app = await _electron.launch({ executablePath, args, env });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({BrowserWindow}) => {
      globalThis.shows = 0;
      globalThis.revealed = new Promise(resolve => {
        BrowserWindow.getAllWindows()[0].showInactive = () => { globalThis.shows++; resolve(); };
      });
    });
    const child = spawn(executablePath, args, {env, windowsHide:true, stdio:'ignore'});
    const timer = setTimeout(() => child.kill(), 8000);
    const [exit] = await once(child,'exit');
    clearTimeout(timer);
    assert.equal(exit, 0, 'Duplicate launch must exit on its own');
    await app.evaluate(async () => {
      let timeout;
      try {
        await Promise.race([globalThis.revealed, new Promise((_, reject) => {
          timeout = setTimeout(() => reject(Error('No reveal after duplicate launch')), 8000);
        })]);
      } finally { clearTimeout(timeout); }
    });
    const info = await app.evaluate(({BrowserWindow}) => ({
      shown: globalThis.shows, visible: BrowserWindow.getAllWindows()[0].isVisible(),
      count: process._getActiveHandles().filter(h=>h.spawnargs?.some(a=>a.endsWith('companion.py'))).length,
    }));
    assert.deepEqual(info, {shown:1, visible:false, count:1});
    await page.waitForSelector('.bubble[data-ready=true]', {state:'attached', timeout:60000});
    assert.equal(await page.locator('.mute').isDisabled(),true);
    console.log(receipt.revision, info, 'ready, idle');
  } finally { await app.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
