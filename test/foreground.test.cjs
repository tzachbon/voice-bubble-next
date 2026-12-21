'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { captureWindow } = require('../src/foreground.cjs');

test('activation drops ambiguous foreground snapshots and never selects the bubble', () => {
  const identify = (id) => (hwnd, pid) => {
    assert.equal(hwnd, 7);
    pid[0] = id;
    return 1;
  };
  const windows = [7, 8];
  assert.equal(captureWindow(() => windows.shift(), identify(42)), null);
  assert.equal(captureWindow(() => 7, identify(process.pid)), null);
  assert.equal(captureWindow(() => 0, identify(42)), null);
  const target = captureWindow(() => 7n, identify(42));
  assert.equal(target.hwnd, 7);
  assert.equal(target.pid, 42);
  assert.ok(Number.isSafeInteger(target.at));
});
