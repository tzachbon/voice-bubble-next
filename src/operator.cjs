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
  const model = JSON.parse(fs.readFileSync(path.join(base, 'models.json'), 'utf8')).artifacts[1].name;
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
  let call = null,
    replay = null;
  const submissions = new Set();
  const cancel = (id) => activity.cancel(id, true);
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
      nativeReads,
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
        call: e.call,
        element: e.element,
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
        nativeReads,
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
  let closed = false;
  const send = (msg) => {
    if (!closed && child.stdin.writable) child.stdin.write(JSON.stringify({ call, ...msg }) + '\n');
  };
  function fail() {
    if (closed) return;
    closed = true;
    for (const id of bindings.keys()) cancel(id);
    publish();
    notify('stopped', 'Local operator stopped. Check the runtime and model files.');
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
    if (e.kind === 'unavailable') {
      fail();
      child.kill();
      return;
    }
    const id = String(e.task),
      revision = e.revision;
    if (e.kind === 'no-dispatch') {
      const t = activity.tasks.get(id);
      if (
        t?.state === 'unknown' &&
        t.revision === revision &&
        bindings.get(id)?.call === e.call &&
        !t.pendingEffect
      ) {
        t.state = 'cancelled';
        t.history[t.history.length - 1] = {
          revision,
          state: 'cancelled',
          label: 'Cancelled before dispatch.',
        };
        publish();
      }
      return;
    }
    const replaying =
      replay &&
      e.call === replay.call &&
      id === replay.id &&
      e.revision === replay.revision &&
      ['synthesizing', 'silent', 'audio'].includes(e.kind);
    if (replaying && (e.final || e.kind === 'silent')) replay = null;
    if (!replaying && e.kind !== 'ready' && !(e.kind === 'error' && !e.call) && (!call || e.call !== call))
      return;
    if (['ready', 'error', 'heard', 'empty', 'dialogue'].includes(e.kind))
      return notify(e.kind, e.text || e.reason);
    const audio = () =>
      notify('audio', {
        id: e.task == null ? null : id,
        revision,
        speech: e.speech,
        final: e.final,
        part: e.part,
        rate: e.rate,
        pcm: Buffer.from(e.pcm, 'base64'),
      });
    if (e.kind === 'synthesizing') return notify('synthesizing', e.speech);
    if (e.kind === 'dialogue-audio') return audio();
    if (e.kind === 'silent' && e.task == null)
      return notify('error', 'Voice playback failed. You can read the reply above.');
    if (e.kind === 'submitted') {
      if (!submissions.delete(e.turn)) return;
      if (!activity.accept({ task: id, revision, seq: 0, title: e.title, type: 'submitted' })) {
        send({ op: 'cancel', task: e.task });
        return notify('error', 'Task history is full.');
      }
      for (const key of bindings.keys()) if (!activity.tasks.has(key)) bindings.delete(key);
      bindings.set(id, { call, target: e.target, pid: e.pid, created: e.created });
      publish();
      return;
    }
    const b = bindings.get(id),
      t = activity.tasks.get(id);
    if (!t || revision !== t.revision || (!b && !replaying)) return;
    if (
      !['steer', 'silent', 'audio'].includes(e.kind) &&
      (e.target !== b.target || e.pid !== b.pid || e.created !== b.created)
    )
      return;
    const accept = (event) => activity.accept({ task: id, revision, seq: t.seq + 1, ...event });
    const phase = (phase, label) => accept({ type: 'phase', phase, label });
    switch (e.kind) {
      case 'steer':
        if (!activity.steer(id)) return;
        bindings.set(id, { call, target: b.target, pid: b.pid, created: b.created });
        notify('interrupt');
        break;
      case 'bound':
        b.live = e.live === true && e.owner === 'freefall.brain.loop' && e.model === model;
        if (!b.live) {
          phase('blocked', 'No live worker');
          send({ op: 'cancel', task: e.task });
          break;
        }
        phase('running', 'Reading navigation');
        break;
      case 'observed':
        if (Number.isSafeInteger(e.observation) && e.observation > (b.observation || 0))
          b.observation = e.observation;
        return;
      case 'decision':
        if (b.live && e.observation === b.observation && e.model === model && e.tokens > 0) b.decision = e;
        return;
      case 'dispatch':
        if (
          !b.live ||
          b.decision?.command !== 'press' ||
          e.element !== b.decision.element ||
          e.observation !== b.observation ||
          e.observation !== b.decision.observation
        )
          return;
        b.decision = null;
        b.dispatched = e.observation;
        b.match = null;
        accept({ type: 'dispatch', action: e.action, target: b.target, label: 'Selecting a view' });
        break;
      case 'checking':
        if (!t.action || e.action !== t.action) return;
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
        b.match =
          e.match === true &&
          t.state === 'checking' &&
          e.action === t.action &&
          b.decision?.command === 'done' &&
          b.decision.observation > b.dispatched &&
          e.observation === b.observation &&
          b.observation > b.decision.observation
            ? { action: e.action, seq: e.observation, text: e.text }
            : null;
        break;
      case 'answer':
        if (
          !b.live ||
          !b.match ||
          e.text !== b.match.text ||
          b.observation !== b.match.seq ||
          e.action !== b.match.action ||
          e.observation !== b.match.seq ||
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
      replay = null;
      for (const id of bindings.keys()) cancel(id);
      send({ op: 'end' });
      call = null;
      submissions.clear();
      publish();
    },
    bind(hwnd, capture, bubble) {
      // Mute only releases the microphone. Resume without rebinding the active call.
      if (call) return send({ op: 'resume' });
      replay = null;
      call = randomUUID();
      send({ op: 'bind', hwnd, capture, bubble, owner: process.pid });
    },
    prepare(pcm, rate) {
      if (call) send({ op: 'prepare', pcm: Buffer.from(pcm).toString('base64'), rate });
    },
    submit(pcm, rate, steer, captured) {
      const turn = randomUUID();
      submissions.add(turn);
      // Never reassign a correction to the task that happens to be running after silence.
      const focus = captured && activity.tasks.get(captured.task);
      const valid =
        focus &&
        bindings.get(focus.id)?.call === call &&
        focus.revision === captured.revision &&
        (!steer || focus.id === steer) &&
        ['queued', 'running', 'attempted', 'checking'].includes(focus.state);
      trace({ kind: 'speech-accepted', call, turn });
      send({
        op: 'submit',
        turn,
        pcm: Buffer.from(pcm).toString('base64'),
        rate,
        steer: Number(steer) || null,
        focus: valid ? { task: Number(focus.id), revision: focus.revision } : null,
      });
    },
    cancel(id) {
      if (cancel(id)) {
        send({ op: 'cancel', task: Number(id) });
        publish();
      }
    },
    mute() {
      replay = null;
      if (call) send({ op: 'mute' });
    },
    interrupt() {
      send({ op: 'interrupt', call: replay?.call || call });
      replay = null;
    },
    repeat(id) {
      const t = activity.tasks.get(id);
      if (closed || !t?.result || t.state !== 'verified') return false;
      replay = { call: randomUUID(), id, revision: t.revision };
      send({
        op: 'repeat',
        call: replay.call,
        task: Number(id),
        revision: t.revision,
        text: t.result,
      });
      return true;
    },
    close() {
      if (closed) return;
      closed = true;
      for (const id of bindings.keys()) cancel(id);
      child.kill();
      publish();
    },
  };
}
module.exports = { startOperator };
