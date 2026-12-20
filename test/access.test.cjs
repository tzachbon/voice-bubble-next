'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { canRecord } = require('../src/access.cjs');
const frame = { url: 'file:///app/bubble.html' };
const wc = { mainFrame: frame };
const input = { permission: 'media', mediaTypes: ['audio'], isMainFrame: true, requestingUrl: frame.url };
test('only a live call in the local bubble can open audio input', () => {
  const check = (source, request, active = true) => canRecord(wc, frame.url, active, source, request);
  assert.ok(check(wc, input));
  assert.equal(check(wc, input, false), false);
  assert.equal(check({ mainFrame: frame }, input), false);
  for (const change of [
    { mediaTypes: ['video'] },
    { mediaTypes: ['audio', 'video'] },
    { mediaTypes: [] },
    { isMainFrame: false },
    { permission: 'display-capture' },
    { requestingUrl: 'file:///app/index.html' },
  ]) {
    assert.equal(check(wc, { ...input, ...change }), false);
  }
});
