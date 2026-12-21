'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('../scripts/compare.cjs');

function pairs() {
  return Array.from({ length: 20 }, (_, i) => ({
    before: { plans: 2, observations: 3, dispatches: 1, nativeReads: 4, answerAudio: 5000 + i, verified: 2500, firstEffect: 2100, ok: true },
    after: { plans: 2, observations: 3, dispatches: 1, nativeReads: 4, answerAudio: 3200 + i, verified: 2400, firstEffect: 2000, ok: true },
  }));
}

test('startup has a separate gate requiring complete, faster launch-to-ready measurements', () => {
  const rows = pairs();
  assert.equal(summarize(rows).startupImproved, false);
  for (const pair of rows) {
    pair.before.startup = 8000;
    pair.after.startup = 5000;
  }
  assert.equal(summarize(rows).startupImproved, true);
  rows[0].after.startup = rows[1].after.startup = 8100;
  assert.equal(summarize(rows).startupImproved, false);
  assert.equal(summarize(rows, 'startup').improved, false);
  delete rows[0].after.startup;
  assert.equal(summarize(rows, 'startup').improved, false);
  assert.equal(summarize(rows, 'ready').improved, true);
});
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

test('an incomplete baseline cannot turn identical timings into an improvement', () => {
  const rows = pairs();
  for (const pair of rows) pair.after = { ...pair.before };
  assert.equal(summarize(rows).improved, false);
  rows[0].before = { ok: false, error: 'Missing observer.json' };
  assert.equal(summarize(rows).before.correct, 19);
  assert.equal(summarize(rows).improved, false);
});

test('a faster spoken answer cannot hide extra or missing decisions and scans', () => {
  for (const side of ['before', 'after']) {
    for (const key of ['plans', 'observations', 'dispatches', 'nativeReads']) {
      const rows = pairs();
      rows[0][side][key]++;
      assert.equal(summarize(rows).improved, false);
      delete rows[0][side][key];
      assert.equal(summarize(rows).improved, false);
    }
  }
});

test('a finding uses its observed audio block time, with or without prior speech', () => {
  const { audioTiming } = require('../scripts/evidence.cjs');
  const finding = { at: 100, finding: true };
  assert.deepEqual(audioTiming([finding]), { first: 100, finding: 100 });
  assert.deepEqual(audioTiming([{ at: 35, finding: false }, finding]), { first: 35, finding: 100 });
  assert.equal(audioTiming([{ at: 35, finding: false }]).finding, undefined);
});

test('historical recordings can support spoken timing but cannot prove the native read count', () => {
  const rows = pairs();
  for (const { before } of rows) before.nativeReads = null;
  const report = summarize(rows);
  assert.equal(report.before.counted, 0);
  assert.equal(report.improved, false);
  assert.equal(report.spokenImproved, true);
  rows[0].after.nativeReads = 5;
  assert.equal(summarize(rows).spokenImproved, false);
});
test('slower verification or a slower first effect fails the timing gate despite faster speech', () => {
  for (const metric of ['verified', 'firstEffect']) {
    const rows = pairs();
    rows[0].after[metric] = rows[1].after[metric] = 7700;
    assert.equal(summarize(rows).spokenImproved, true);
    assert.equal(summarize(rows).improved, false, metric);
  }
});
