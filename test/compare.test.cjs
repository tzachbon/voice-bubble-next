'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('../scripts/compare.cjs');

function pairs() {
  return Array.from({ length: 20 }, (_, i) => ({
    before: { answerAudio: 5000 + i, verified: 2500, firstEffect: 2100, ok: true },
    after: { answerAudio: 3200 + i, verified: 2400, firstEffect: 2000, ok: true },
  }));
}

test('paired results keep failures, reject speed at reduced accuracy and use nearest rank', () => {
  const rows = pairs();
  const good = summarize(rows);
  assert.equal(good.improved, true);
  assert.deepEqual(good.after.answerAudio, { p50: 3209, p95: 3218 });
  assert.equal(summarize(rows.slice(1)).improved, false);
  rows[0].after = { ok: false };
  const lost = summarize(rows);
  assert.equal(lost.after.correct, 19);
  assert.equal(lost.pairs, 20);
  assert.equal(lost.improved, false);
  assert.equal(lost.after.answerAudio.p95, 3219);
});

test('timing gains must survive tail latency and missing evidence', () => {
  const rows = pairs();
  rows[0].after.answerAudio = rows[1].after.answerAudio = 6800;
  assert.equal(summarize(rows).improved, false);
  delete rows[0].after.verified;
  assert.throws(() => summarize(rows));
});
