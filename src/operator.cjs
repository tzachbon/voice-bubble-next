'use strict';
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

function startOperator({ root, base, activity, publish, notify, geometry }) {
  const resources = path.join(base, 'artifacts');
  const runtime = path.join(resources, 'runtime');
  const python = path.join(
    runtime,
    fs.existsSync(path.join(runtime, 'pyvenv.cfg')) ? 'Scripts' : '',
    'python.exe',
  );
  if (!fs.existsSync(python)) throw Error('Install the local voice runtime first.');
  const env = {};
  for (const name of [
    'SystemRoot',
    'WINDIR',
    'TEMP',
    'TMP',
    'USERPROFILE',
    'LOCALAPPDATA',
    'APPDATA',
    'VBN_PORT',
  ]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const child = spawn(
    python,
    ['-u', '-B', path.join(base, 'worker', 'companion.py'), path.join(root, 'goals.sqlite')],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...env,
        PYTHONUTF8: '1',
        PYTHONNOUSERSITE: '1',
        PYTHONPATH: path.join(resources, 'freefall', 'src'),
        FREEFALL_MODELS_DIR: path.join(resources, 'models'),
      },
    },
  );
  const bindings = new Map();
  const session = randomUUID();
  const debug = process.argv.includes('--trace-operator');
  function trace(e) {
    if (!debug) return;
    const {
      kind,
      at,
      task,
      revision,
      action,
      observation,
      match,
      owner,
      model,
      command,
      live,
      tokens,
      part,
      final,
      speech,
      turn,
      target,
      pid,
      created,
    } = e;
    fs.appendFileSync(
      path.join(root, 'operator.jsonl'),
      JSON.stringify({
        session,
        turn,
        target,
        pid,
        created,
        kind,
        at,
        task,
        revision,
        action,
        observation,
        match,
        owner,
        model,
        command,
        live,
        tokens,
        part,
        final,
        speech,
        received: Date.now(),
        elapsed: performance.now(),
      }) + '\n',
      { mode: 0o600 },
    );
  }
  let closed = false,
    ready = false;
  const send = (msg) => {
    if (!closed && child.stdin.writable) child.stdin.write(JSON.stringify(msg) + '\n');
  };
  function fail() {
    if (closed) return;
    closed = true;
    for (const id of bindings.keys()) activity.cancel(id);
    publish();
    notify('error', 'Local operator stopped. Check the runtime and model files.');
  }
  child.once('error', fail);
  child.once('exit', fail);
  child.stdin.on('error', fail);
  child.stderr.resume();
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (closed) return;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      return;
    }
    trace(e);
    if (e.kind === 'ready') ready = true;
    const id = String(e.task),
      revision = e.revision;
    if (['ready', 'error', 'heard', 'empty', 'dialogue'].includes(e.kind))
      return notify(e.kind, e.text || e.reason);
    const audio = () =>
      notify('audio', {
        id,
        revision,
        speech: e.speech,
        final: e.final,
        part: e.part,
        rate: e.rate,
        pcm: Buffer.from(e.pcm, 'base64'),
      });
    if (e.kind === 'synthesizing') return notify('synthesizing', e.speech);
    if (e.kind === 'dialogue-audio') return audio();
    if (e.kind === 'submitted') {
      if (!activity.accept({ task: id, revision, seq: 0, title: e.title, type: 'submitted' })) {
        send({ op: 'cancel', task: e.task });
        return notify('error', 'Task history is full.');
      }
      for (const key of bindings.keys()) if (!activity.tasks.has(key)) bindings.delete(key);
      bindings.set(id, { target: e.target });
      publish();
      return;
    }
    const b = bindings.get(id),
      t = activity.tasks.get(id);
    if (!b || !t || revision !== t.revision) return;
    const accept = (event) => activity.accept({ task: id, revision, seq: t.seq + 1, ...event });
    const phase = (phase, label) => accept({ type: 'phase', phase, label });
    switch (e.kind) {
      case 'steer':
        if (!activity.steer(id)) return;
        bindings.set(id, { target: b.target });
        notify('interrupt');
        break;
      case 'bound':
        b.live = e.live === true && e.owner === 'freefall.brain.loop' && !!e.model;
        if (!b.live) {
          phase('blocked', 'No live worker');
          send({ op: 'cancel', task: e.task });
          break;
        }
        phase('running', 'Reading navigation');
        break;
      case 'dispatch':
        if (!b.live) return;
        b.match = null;
        accept({ type: 'dispatch', action: e.action, target: b.target, label: 'Selecting a view' });
        break;
      case 'checking':
        phase('checking', 'Checking the selection');
        break;
      case 'geometry': {
        if (!b.live || e.action !== t.action || !activity.enabled) return;
        const position = geometry(e.rect);
        if (!position) return;
        activity.observe({
          task: id,
          revision,
          action: e.action,
          target: b.target,
          observation: 'bounds:' + e.observation,
          seq: e.observation,
          visible: true,
          unobscured: true,
          ...position,
        });
        break;
      }
      case 'hide':
        if (e.action === t.action) activity.clear(id);
        break;
      case 'readback':
        b.match = e.match && t.state === 'checking' ? { action: t.action, seq: e.observation } : null;
        break;
      case 'answer':
        if (
          !b.live ||
          !b.match ||
          !activity.observe({
            task: id,
            revision,
            action: b.match.action,
            target: b.target,
            observation: 'read:' + b.match.seq,
            seq: b.match.seq,
            afterAction: true,
            result: 'verified',
            summary: e.text,
          })
        ) {
          phase('unknown', 'Could not confirm this answer');
        }
        break;
      case 'audio':
        if (t.state === 'verified') audio();
        return;
      case 'silent':
        notify('error', 'Audio unavailable. The result is still on the card.');
        return;
      case 'blocked':
      case 'unknown':
        phase(e.kind, e.reason);
        break;
      default:
        return;
    }
    publish();
  });
  return {
    get closed() {
      return closed;
    },
    end() {
      for (const id of bindings.keys()) activity.cancel(id);
      send({ op: 'end' });
      publish();
    },
    bind(hwnd) {
      if (!ready && !hwnd) throw Error('Still loading local models');
      send({ op: 'bind', hwnd, owner: process.pid });
    },
    submit(pcm, rate, steer) {
      const turn = randomUUID();
      trace({ kind: 'speech-accepted', turn });
      send({
        op: 'submit',
        turn,
        pcm: Buffer.from(pcm).toString('base64'),
        rate,
        steer: Number(steer) || null,
      });
    },
    cancel(id) {
      if (activity.cancel(id)) {
        send({ op: 'cancel', task: Number(id) });
        publish();
      }
    },
    repeat(id) {
      const t = activity.tasks.get(id);
      if (t?.result) send({ op: 'repeat', task: Number(id), revision: t.revision, text: t.result });
    },
    close() {
      if (closed) return;
      closed = true;
      for (const id of bindings.keys()) activity.cancel(id);
      child.kill();
      publish();
    },
  };
}
module.exports = { startOperator };
