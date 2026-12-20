'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

test('all 56 release gates have a unique check and cannot silently become green', () => {
  const split = { 12: 'abc', 13: 'abcd', 16: 'ab', 21: 'ab', 33: 'abcd', 41: 'abcdef' };
  const ids = Array.from({ length: 41 }, (_, i) => {
    const n = i + 1,
      id = String(n).padStart(2, '0');
    return split[n] ? [...split[n]].map((letter) => id + letter) : [id];
  }).flat();
  const rows = readFileSync(join(__dirname, '../VERIFICATION.md'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => /^\| \d/.test(line))
    .map((row) =>
      row
        .split('|')
        .slice(1, -1)
        .map((s) => s.trim()),
    );
  assert.equal(rows.length, 56);
  assert.deepEqual(
    rows.map((row) => row[0]),
    ids,
  );
  assert.equal(new Set(rows.map(([, check]) => check.toLowerCase())).size, 56);
  const partial = '01 11 16a 16b 17 19 25 26 27 28 32 33b 34 35 41c 41d 41e 41f'.split(' ');
  const offscreen = ['02', '03', '07', '13b', '18', '40'];
  for (const [id, check, status, red] of rows) {
    assert.ok(check?.length > 30, id);
    assert.equal(
      status,
      offscreen.includes(id) ? 'offscreen' : partial.includes(id) ? 'partial' : 'open',
      id,
    );
    assert.ok(red?.length > 5, id);
  }
});
