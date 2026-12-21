'use strict';
// Installed Windows A/B. Run sequentially so the two local workers never compete for the device.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { read: readEvidence } = require('./evidence.cjs');
const fs = require('node:fs');
const path = require('node:path');

function measure(dir) {
  const { trace, result, answer, visible, layout } = readEvidence(dir);
  assert.equal(layout, 'tabs');
  assert.equal(result.first, result.finding);
  const speechEnd = result.turns[0].end;
  const ready = trace.find((e) => e.kind === 'ready')?.received;
  const frames = trace.filter((e) => e.kind === 'observed');
  // Previous builds emitted only frames. Never infer a native read count from them.
  const nativeReads = frames.at(-1).nativeReads ?? null;
  if (frames.some((e) => e.nativeReads != null))
    assert.deepEqual(frames.map((e) => e.nativeReads), [1, 3, 4], 'Unexpected target reads');
  return {
    ok: true,
    dir,
    speechEnd,
    ...(result.launchedAt && ready ? { startup: ready - result.launchedAt } : {}),
    reused: trace.some((e) => e.kind === 'recognition-reused'),
    firstEffect: visible[1].at - speechEnd,
    verified: answer.at - speechEnd,
    firstAudio: result.first - speechEnd,
    answerAudio: result.finding - speechEnd,
    plans: trace.filter((e) => e.kind === 'planning').length,
    observations: frames.length,
    dispatches: trace.filter((e) => e.kind === 'dispatch').length,
    nativeReads,
  };
}

function summarize(rows) {
  function side(name) {
    const calls = rows.map((pair) => pair[name]);
    const stats = {
      correct: calls.filter((call) => call.ok).length,
      counted: calls.filter((call) => call.ok && call.nativeReads === 4).length,
      matched: calls.filter((call) =>
        call.ok && call.plans === 2 && call.observations === 3 && call.dispatches === 1 &&
        (call.nativeReads === 4 || (name === 'before' && call.nativeReads === null)),
      ).length,
    };
    stats.reused = calls.filter((call) => call.reused).length;
    const metrics = ['firstEffect', 'verified', 'answerAudio'];
    if (calls.every((call) => Number.isFinite(call.startup) && call.startup > 0)) metrics.push('startup');
    for (const key of metrics) {
      const times = calls.map((call) => {
        if (!call.ok) return Infinity;
        assert.ok(Number.isFinite(call[key]), 'Missing ' + key);
        return call[key];
      }).sort((a, b) => a - b);
      const rank = (q) => {
        const value = times[Math.ceil(q * times.length) - 1];
        return Number.isFinite(value) ? value : null;
      };
      stats[key] = { p50: rank(0.5), p95: rank(0.95) };
    }
    return stats;
  }
  const before = side('before');
  const after = side('after');
  // A missing observation on either side invalidates a win, even below the p95 cutoff.
  const spokenImproved =
    rows.length >= 20 &&
    before.matched === rows.length &&
    after.matched === rows.length &&
    ['p50', 'p95'].every((k) => before.answerAudio[k] != null && after.answerAudio[k] < before.answerAudio[k]);
  const verifiedImproved = rows.length >= 20 && before.matched === rows.length &&
    after.matched === rows.length && ['verified', 'firstEffect'].every(metric =>
      ['p50', 'p95'].every(k => after[metric][k] < before[metric][k]));
  const startupImproved = !!(before.startup && after.startup && rows.length >= 20 &&
    ['p50', 'p95'].every(k => after.startup[k] < before.startup[k]));
  const improved = spokenImproved && verifiedImproved &&
    before.counted === rows.length && after.counted === rows.length;
  return { pairs: rows.length, before, after, spokenImproved, verifiedImproved, startupImproved, improved };
}

async function compare() {
  const [baseline, mode, count = '20'] = process.argv.slice(2);
  assert.ok(baseline && ['ready', 'startup'].includes(mode) && /^[1-9]\d*$/.test(count),
    'Usage: node scripts/compare.cjs <baseline receipt> ready|startup [pairs]');
  const { trial, revision } = require('./probe.cjs');
  assert.match(revision, /^[a-f0-9]{40}$/);
  const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
  const builds = { before: read(baseline), after: read('artifacts/installed.json') };
  assert.equal(builds.after.revision, revision);
  assert.match(builds.before.revision, /^[a-f0-9]{40}$/);
  assert.notEqual(builds.before.revision, revision);
  assert.notEqual(builds.before.sha256, builds.after.sha256);
  execFileSync('git', ['merge-base', '--is-ancestor', builds.before.revision, revision]);
  const manifest = fs.readFileSync('models.json');
  for (const build of Object.values(builds)) {
    const resources = path.join(path.dirname(build.executable), 'resources');
    for (const file of [path.basename(build.executable), 'resources/app.asar', 'resources/artifacts/build.json',
      'resources/worker/companion.py', 'resources/worker/operator_loop.py', 'resources/worker/windows_target.py']) {
      assert.match(build.files[file], /^[a-f0-9]{64}$/i, 'Missing package digest for ' + file);
    }
    assert.deepEqual(fs.readFileSync(path.join(resources, 'models.json')), manifest);
    const requirements = fs.readFileSync(path.join(resources, 'worker/requirements-win.txt'), 'utf8');
    build.runtime = requirements.match(/^onnxruntime==([\d.]+)/m)[1];
    assert.ok(fs.existsSync(path.join(resources, 'artifacts/runtime/Lib/site-packages',
      'onnxruntime-' + build.runtime + '.dist-info/METADATA')));
  }
  const root = fs.mkdtempSync(path.resolve('artifacts', 'paired-' + mode + '-'));
  const output = path.join(root, 'summary.json');
  console.log(output);
  if (mode === 'ready') process.env.VBN_WARM = '1';
  else delete process.env.VBN_WARM;
  delete process.env.VBN_REPLAY;
  const rows = [];
  const digest = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const speech = path.join(root, 'request.wav');
  let requestSha256;
  for (let i = 0; i < Number(count); i++) {
    const pair = {};
    for (const name of i % 2 ? ['after', 'before'] : ['before', 'after']) {
      const build = builds[name];
      process.env.VBN_EXE = build.executable;
      try {
        const result = await trial('tabs', { build, speech });
        requestSha256 ??= digest(speech);
        assert.equal(digest(path.join(result.dir, 'request.wav')), requestSha256);
        pair[name] = measure(result.dir);
      } catch (error) {
        pair[name] = { ok: false, error: error.message };
        console.error(error);
      }
    }
    rows.push(pair);
    const summary = summarize(rows);
    fs.writeFileSync(output, JSON.stringify({ mode, requestSha256, builds, rows, summary }, null, 2));
    console.log('pair', i + 1, JSON.stringify(summary));
  }
  const score = summarize(rows);
  if (!score.improved || (mode === 'startup' && !score.startupImproved)) process.exitCode = 1;
}
if (require.main === module) compare().catch((error) => { console.error(error); process.exitCode = 1; });
module.exports = { summarize, measure };
