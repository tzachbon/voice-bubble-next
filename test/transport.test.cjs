'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { Activity } = require('../src/activity.cjs');
function transport(t) {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  });
  const writes = [],
    notifications = [];
  child.stdin.on('data', (d) => writes.push(JSON.parse(d)));
  t.mock.method(require('node:child_process'), 'spawn', () => child);
  t.mock.method(require('node:fs'), 'existsSync', () => true);
  delete require.cache[require.resolve('../src/operator.cjs')];
  const activity = new Activity();
  const api = require('../src/operator.cjs').startOperator({
    root: '.',
    base: '.',
    activity,
    publish() {},
    notify: (k) => notifications.push(k),
  });
  api.bind(7);
  api.submit([1, 2], 16000);
  const { call, turn } = writes.at(-1);
  const event = (kind, data = {}) =>
    child.stdout.write(
      JSON.stringify({ kind, call, turn, target: '7', pid: 42, created: 1, task: 1, revision: 0, ...data }) +
        '\n',
    );
  return { api, activity, event, notifications, writes, child };
}
test('fatal worker loss signals mic release exactly once', (t) => {
  const { child, notifications } = transport(t);
  child.emit('exit', 1);
  child.emit('exit', 1);
  assert.deepEqual(notifications, ['stopped']);
});
test('a failed planner load stops the call even with a pending stdin read', (t) => {
  const { child, notifications, event, api } = transport(t);
  let killed = false;
  child.kill = () => {
    killed = true;
  };
  event('unavailable', { call: null });
  assert.equal(killed, true);
  assert.equal(api.closed, true);
  assert.deepEqual(notifications, ['stopped']);
});
test('replay outside the call authorizes only the selected result', (t) => {
  const { api, activity, event, notifications, writes } = transport(t);
  event('submitted', { title: 'Fixture' });
  Object.assign(activity.tasks.get('1'), { state: 'verified', result: 'Facts' });
  api.end();
  assert.equal(api.repeat('1'), true);
  const replay = writes.at(-1);
  assert.ok(replay.call && replay.call !== writes[0].call);
  event('audio', { pcm: 'AA==' });
  event('audio', { call: replay.call, task: 2, pcm: 'AA==' });
  event('audio', { call: replay.call, pcm: 'AA==', final: true });
  event('audio', { call: replay.call, pcm: 'AA==' });
  assert.deepEqual(notifications, ['audio']);
  assert.equal(writes.filter((m) => m.op === 'bind').length, 1);
});
test('a retired call cannot create tasks or forward late speech on reopen', (t) => {
  const { api, event, activity, notifications } = transport(t);
  api.end();
  api.bind(7);
  event('submitted', { title: 'retired' });
  event('dialogue-audio', { pcm: 'AA==' });
  assert.equal(activity.tasks.size, 0);
  assert.ok(!notifications.includes('audio'));
});
test('cancel does not assert no dispatch before acknowledgement', (t) => {
  const { event, api, activity } = transport(t);
  event('submitted', { title: 'read' });
  api.cancel('1');
  event('dispatch', { action: 'late' });
  assert.equal(activity.tasks.get('1').state, 'unknown');
});
test('a readback without matching model and observation events is insufficient', (t) => {
  const { event, activity } = transport(t);
  event('submitted', { title: 'read' });
  event('bound', { live: true, owner: 'freefall.brain.loop', model: 'qwen3-vl:4b-instruct' });
  event('dispatch', { action: 'first' });
  event('checking');
  event('readback', { observation: 1, match: true });
  event('answer', { text: 'other' });
  assert.notEqual(activity.tasks.get('1').state, 'verified');
});
test('a correction keeps the captured task and revision or loses desktop focus', (t) => {
  const { event, api, writes } = transport(t);
  event('submitted', { title: 'read' });
  event('bound', { live: true, owner: 'freefall.brain.loop', model: 'qwen3-vl:4b-instruct' });
  api.submit([3, 4], 16000, null, { task: '1', revision: 0 });
  assert.deepEqual(writes.at(-1).focus, { task: 1, revision: 0 });
  for (const captured of [null, { task: '2', revision: 0 }, { task: '1', revision: 1 }]) {
    api.submit([3, 4], 16000, null, captured);
    assert.equal(writes.at(-1).focus, null);
  }
  api.submit([3, 4], 16000, '2', { task: '1', revision: 0 });
  assert.equal(writes.at(-1).focus, null);
});

test('mute and resume cannot change a bound window', (t) => {
  const { api, writes } = transport(t);
  api.bind(9);
  assert.deepEqual(
    writes.filter((m) => m.op === 'bind').map((m) => m.hwnd),
    [7],
  );
});
test('a newer observation invalidates a pending verified answer', (t) => {
  const { event, activity } = transport(t);
  const model = 'qwen3-vl:4b-instruct';
  event('submitted', { title: 'read' });
  event('observed', { observation: 1 });
  event('bound', { live: true, owner: 'freefall.brain.loop', model });
  event('decision', { command: 'press', element: 2, model, observation: 1, tokens: 4 });
  event('dispatch', { action: 'select', element: 2, observation: 1 });
  event('checking', { action: 'select' });
  event('observed', { observation: 2 });
  event('decision', { command: 'done', model, observation: 2, tokens: 6 });
  event('observed', { observation: 3 });
  event('readback', { match: true, action: 'select', observation: 3, text: 'Seen' });
  event('observed', { observation: 4 });
  event('answer', { action: 'select', observation: 3, text: 'Seen' });
  assert.notEqual(activity.tasks.get('1').state, 'verified');
});
test('verified readback retains the full label beyond the short status limit', (t) => {
  const { event, activity, notifications } = transport(t);
  const model = 'qwen3-vl:4b-instruct';
  const text = 'A'.repeat(1001) + ' שלום';
  event('submitted', { title: 'read' });
  event('observed', { observation: 1 });
  event('bound', { live: true, owner: 'freefall.brain.loop', model });
  event('decision', { command: 'press', element: 2, model, observation: 1, tokens: 4 });
  event('dispatch', { action: 'select', element: 2, observation: 1 });
  event('checking', { action: 'select' });
  event('observed', { observation: 2 });
  event('decision', { command: 'done', model, observation: 2, tokens: 6 });
  event('observed', { observation: 3 });
  event('readback', { match: true, action: 'select', observation: 3, text });
  event('answer', { action: 'select', observation: 3, text });
  event('audio', { pcm: 'AA==', final: true });
  assert.equal(activity.tasks.get('1').state, 'verified');
  assert.equal(activity.tasks.get('1').result, text);
  assert.ok(notifications.includes('audio'));
});

test('current dialogue synthesis failures surface without a task or a result card', (t) => {
  const { event, notifications } = transport(t);
  event('silent', { task: null, call: 'retired' });
  event('silent', { task: null });
  assert.deepEqual(notifications, ['error']);
});

test('a replacement worker can replay only the selected retained result', (t) => {
  const { api, activity, event, notifications, writes } = transport(t);
  activity.accept({ task: '9', seq: 0, revision: 0, title: 'Old result', type: 'submitted' });
  Object.assign(activity.tasks.get('9'), { state: 'verified', result: 'Retained facts' });
  for (const connected of [true, false]) {
    if (!connected) api.end();
    notifications.length = 0;
    assert.equal(api.repeat('9'), true);
    const {call} = writes.at(-1);
    const packet = { call, task: 9, pcm: 'AA==' };
    event('audio', { ...packet, revision: 3 });
    event('audio', { ...packet, task: 8 });
    event('audio', { ...packet, final: true });
    event('audio', packet);
    assert.deepEqual(notifications, ['audio']);
    assert.equal(api.repeat('9'), true);
    api.interrupt();
    event('audio', { ...packet, call: writes.at(-1).call });
    assert.deepEqual(notifications, ['audio']);
  }
});
test('recognition preparation is scoped to the call and cannot admit a task', (t) => {
  const {api,writes,activity,event}=transport(t);
  api.prepare([3,4],16000);
  const preview=writes.at(-1);
  assert.equal(preview.op,'prepare');
  assert.equal(preview.turn,undefined);
  event('submitted',{turn:preview.turn,title:'Unconfirmed'});
  assert.equal(activity.tasks.size,0);
  api.end();
  api.prepare([3,4],16000);
  assert.equal(writes.at(-1).op,'end');
});
