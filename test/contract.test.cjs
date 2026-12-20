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
  for (const [id, check, status] of rows) {
    assert.ok(check?.length > 30, id);
    // A promotion needs its own executable evidence check here.
    assert.ok(['open', 'partial', 'offscreen'].includes(status), id);
  }
});
