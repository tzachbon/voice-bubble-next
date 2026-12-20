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
  return { api, activity, event, notifications, writes };
}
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
