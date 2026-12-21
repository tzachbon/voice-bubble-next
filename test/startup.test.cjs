'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const vm = require('node:vm');
const source = require('node:fs').readFileSync(require.resolve('../src/main.cjs'), 'utf8');

function launch() {
  const app = Object.assign(new EventEmitter(), {
    getPath: () => '.', setPath() {}, requestSingleInstanceLock: () => true,
    quit() { events.push('quit'); },
    whenReady: () => Promise.resolve(), commandLine: { getSwitchValue: () => '', hasSwitch: () => true },
  });
  const events = [], load = Promise.withResolvers();
  let notify;
  class BrowserWindow extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), {
      session: {setPermissionCheckHandler() {}, setPermissionRequestHandler() {}},
      setWindowOpenHandler() {}, send(channel, kind) { events.push(kind); },
    });
    loadFile() { this.webContents.emit('did-start-navigation'); return load.promise; }
    showInactive() { events.push('show'); }
    isDestroyed() { return false; }
  }
  const modules = {
    electron: { app, BrowserWindow, ipcMain: {handle() {}} },
    './overlay.cjs': { Overlay: class {} },
    './operator.cjs': { startOperator(options) {
      notify = options.notify;
      events.push('start');
      return { close() { events.push('stop'); } };
    }},
    './foreground.cjs': { windowsForeground() {} },
    './preferences.cjs': require('../src/preferences.cjs'),
    './activity.cjs': require('../src/activity.cjs'),
    './access.cjs': require('../src/access.cjs'),
    'node:fs': { readFileSync: () => '{}' },
  };
  vm.runInNewContext('(function(require){'+source+'})', { process, __dirname, structuredClone, performance })(
    (name) => modules[name] ?? require(name));
  return { events, load, app, ready: () => notify('ready') };
}
test('a rejected first navigation closes the warmed worker and releases the primary', async () => {
  const { events, load } = launch();
  await new Promise(setImmediate);
  load.reject(new Error('fixture load failure'));
  await new Promise(setImmediate);
  assert.deepEqual(events, ['start', 'stop', 'quit']);
});
test('both startup orders deliver readiness once, and a second launch only reveals', async () => {
  for (const early of [true, false]) {
    const { events, load, app, ready } = launch();
    await new Promise(setImmediate);
    if (early) ready();
    assert.deepEqual(events, ['start']);
    load.resolve();
    await new Promise(setImmediate);
    if (!early) ready();
    app.emit('second-instance');
    assert.deepEqual(events, ['start', 'ready', 'show']);
  }
});
