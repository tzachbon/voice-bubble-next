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
test('a correction refers to the task visible when its audio was accepted', (t) => {
  const { event, api, writes } = transport(t);
  event('submitted', { title: 'read' });
  event('bound', { live: true, owner: 'freefall.brain.loop', model: 'qwen3-vl:4b-instruct' });
  api.submit([3, 4], 16000);
  assert.deepEqual(writes.at(-1).focus, { task: 1, revision: 0 });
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
