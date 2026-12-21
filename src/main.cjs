'use strict';
const { app, BrowserWindow, ipcMain, clipboard, globalShortcut, screen } = require('electron');
const { Overlay } = require('./overlay.cjs');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const fs = require('node:fs');
const { Activity } = require('./activity.cjs');
const { merge } = require('./preferences.cjs');
const { canRecord } = require('./access.cjs');
const { startOperator } = require('./operator.cjs');
const { windowsForeground } = require('./foreground.cjs');
const { randomUUID } = require('node:crypto');
const activity = new Activity();
const root =
  app.commandLine.getSwitchValue('user-data-dir') ||
  path.join(app.getPath('appData'), 'Voice Bubble Next Preview');
const file = (name) => path.join(__dirname, name);
const bubbleURL = pathToFileURL(file('bubble.html')).href;
const settingsURL = pathToFileURL(file('index.html')).href;
const target = app.commandLine.getSwitchValue('target-window');
app.setPath('userData', root);
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}
let win, settings, prefs, operator;
let loaded = false, revealRequested = false, startupNotice, exiting = false;
app.on('second-instance', () => {
  if (exiting) return;
  if (loaded && !win.isDestroyed()) win.showInactive();
  else revealRequested = true;
});
let active = false;
const overlay = new Overlay(BrowserWindow);
function geometry(rect) {
  if (
    process.platform !== 'win32' ||
    !Array.isArray(rect) ||
    rect.length !== 4 ||
    !rect.every(Number.isSafeInteger)
  )
    return;
  const [x, y, w, h] = rect;
  const a = screen.screenToDipPoint({ x, y }),
    b = screen.screenToDipPoint({ x: x + w, y: y + h });
  const display = screen.getDisplayNearestPoint(a);
  const area = display.bounds;
  if (a.x < area.x || a.y < area.y || b.x > area.x + area.width || b.y > area.y + area.height) return;
  return { bounds: { ...a, width: b.x - a.x, height: b.y - a.y }, display: { x: 0, y: 0, scale: 1 } };
}
const start = () =>
  (operator ??= startOperator({
    root,
    base: app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..'),
    activity,
    publish,
    notify,
    geometry,
  }));
const snapshot = () => ({ ...activity.snapshot(), preferences: prefs });
const notify = (kind, data) => {
  if (kind === 'stopped') active = false;
  if (!loaded) {
    if (['stopped', 'error', 'ready'].includes(kind)) startupNotice = [kind, data];
    return;
  }
  if (win && !win.isDestroyed()) win.webContents.send('voice', kind, data);
};
function publish() {
  if (exiting) return;
  const state = snapshot();
  if (state.guide) overlay.show(state.guide).catch(() => overlay.hide());
  else overlay.hide();
  for (const w of [win, settings]) if (w && !w.isDestroyed()) w.webContents.send('state', state);
}
function stop() {
  active = false;
  operator?.close();
  operator = null;
}
function windowFor(options) {
  const w = new BrowserWindow({
    ...options,
    show: false,
    webPreferences: {
      preload: file('preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  return w;
}
app.whenReady().then(() => {
  const capture = process.platform === 'win32' ? windowsForeground() : () => null;
  let activation;
  let saved;
  const preferences = path.join(root, 'preferences.json');
  try {
    saved = JSON.parse(fs.readFileSync(preferences, 'utf8'));
  } catch {}
  prefs = merge(saved);
  activity.setGuides(prefs.features.guides);
  // Loading the worker needs neither a microphone nor a rendered window.
  if (prefs.features.voice && prefs.features.computer && prefs.features.tasks && prefs.features.routine) {
    try {
      start();
    } catch {
      notify('error', 'Windows voice runtime missing. Run the local setup first.');
    }
  }
  win = windowFor({
    width: 540,
    height: 270,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
  });
  const wc = win.webContents;
  const session = wc.session;
  session.setPermissionCheckHandler(
    (source, permission, _origin, details) =>
      active &&
      source === wc &&
      wc.mainFrame.url === bubbleURL &&
      permission === 'media' &&
      details.mediaType === 'audio' &&
      details.isMainFrame === true,
  );
  session.setPermissionRequestHandler((source, permission, callback, details) => {
    callback(canRecord(wc, bubbleURL, active, source, { ...details, permission }));
  });
  const handle = (channel, fn, both = false) =>
    ipcMain.handle(channel, (e, ...args) => {
      const sender = e.senderFrame;
      if (!sender || sender !== e.sender.mainFrame) throw Error('Untrusted frame');
      if (e.sender === wc && sender.url === bubbleURL) return fn(...args);
      if (
        both &&
        settings &&
        !settings.isDestroyed() &&
        e.sender === settings.webContents &&
        sender.url === settingsURL
      )
        return fn(...args);
      throw Error('Untrusted document');
    });
  handle('snapshot', snapshot, true);
  handle(
    'guides',
    (enabled) => {
      prefs.features.guides = enabled === true;
      activity.setGuides(prefs.features.guides);
      fs.writeFileSync(preferences, JSON.stringify(prefs));
      publish();
      return prefs.features.guides;
    },
    true,
  );
  handle(
    'copy',
    (id) => {
      const result = activity.tasks.get(id)?.result;
      if (result) clipboard.writeText(result);
      return !!result;
    },
    true,
  );
  handle('settings', () => {
    if (settings && !settings.isDestroyed()) return settings.focus();
    settings = windowFor({ width: 780, height: 640, backgroundColor: '#10131c' });
    settings.once('ready-to-show', () => settings.show());
    return settings.loadFile(file('index.html'));
  });
  handle('call', (on, token) => {
    const fromShortcut = token && token === activation?.token ? activation.capture : null;
    activation = undefined;
    if (!on) {
      active = false;
      operator?.end();
      return false;
    }
    if (!prefs.features.voice || !prefs.features.computer || !prefs.features.routine || !prefs.features.tasks)
      throw Error('Voice or computer access is off');
    if (target && !/^[1-9]\d{0,14}$/.test(target)) throw Error('Invalid target');
    if (operator?.closed) operator = null;
    const captured = target ? null : fromShortcut;
    const bubble = process.platform === 'win32' ? win.getNativeWindowHandle().readUInt32LE() : 0;
    start().bind(target ? Number(target) : captured?.hwnd || 0, captured, bubble);
    active = true;
    return true;
  });
  handle('release', () => {
    active = false;
    operator?.mute();
  });
  handle('interrupt', () => operator?.interrupt());
  handle('resize', (height) => {
    if (!Number.isSafeInteger(height) || height < 76 || height > 720) return;
    const bounds = win.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    const y = Math.max(area.y, Math.min(bounds.y + bounds.height - height, area.y + area.height - height));
    win.setBounds({ ...bounds, y, height });
  });
  handle('utterance', (pcm, rate, steer, focus) => {
    if (
      !active ||
      !(pcm instanceof Uint8Array) ||
      !pcm.byteLength ||
      pcm.byteLength > 32000000 ||
      !Number.isInteger(rate) ||
      rate < 8000 ||
      rate > 96000
    )
      throw Error('Invalid audio');
    operator.submit(pcm, rate, steer, focus);
  });
  handle('cancel', (id) => operator?.cancel(id));
  handle('repeat', (id) => operator?.repeat(id));
  const failed = () => {
    if (exiting) return;
    exiting = true;
    loaded = false;
    stop();
    app.quit();
  };
  wc.on('render-process-gone', failed);
  wc.once('did-start-navigation', () => wc.on('did-start-navigation', stop));
  win.on('closed', () => {
    overlay.close();
    stop();
    app.quit();
  });
  if (!app.commandLine.hasSwitch('start-hidden')) win.once('ready-to-show', () => win.showInactive());
  win.loadFile(file('bubble.html')).then(() => {
    if (exiting) return;
    loaded = true;
    if (startupNotice) notify(...startupNotice);
    if (revealRequested) win.showInactive();
    if (!app.commandLine.hasSwitch('no-shortcut')) {
      const registered = globalShortcut.register(prefs.shortcut, () => {
        activation = { token: randomUUID(), capture: target || active ? null : capture() };
        win.showInactive();
        notify('toggle', activation.token);
      });
      if (!registered) {
        win.showInactive();
        notify('shortcut-unavailable');
      }
    }
  }, failed);
});
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stop();
  overlay.close();
});
app.on('window-all-closed', () => app.quit());
