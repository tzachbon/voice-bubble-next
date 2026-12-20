'use strict';
// Derive projections from a completed observer run. No network or app access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const planner = require('../models.json').artifacts[1].name;

function hashes(dir) {
  const files = [
    'observer.json',
    'profile/operator.jsonl',
    'build.json',
    'output.pcm',
    'finding.pcm',
    'card.png',
  ];
  const layout = JSON.parse(fs.readFileSync(path.join(dir, 'build.json'), 'utf8')).layout;
  if (['combined', 'overlap'].includes(layout)) files.push('early.pcm');
  return Object.fromEntries(
    files.map((file) => [
      file,
      crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(dir, file)))
        .digest('hex'),
    ]),
  );
}
function complete(dir) {
  fs.writeFileSync(path.join(dir, 'success.json'), JSON.stringify(hashes(dir)), { flag: 'wx' });
}
function read(dir) {
  const success = JSON.parse(fs.readFileSync(path.join(dir, 'success.json'), 'utf8'));
  assert.deepEqual(success, hashes(dir));
  const { layout } = JSON.parse(fs.readFileSync(path.join(dir, 'build.json'), 'utf8'));
  const events = JSON.parse(fs.readFileSync(path.join(dir, 'observer.json'), 'utf8'));
  const trace = fs
    .readFileSync(path.join(dir, 'profile/operator.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  return validate(layout, events, trace);
}

function validate(layout, events, trace) {
  assert.ok(['tabs', 'list', 'combined', 'steer', 'overlap', 'drop'].includes(layout));
  const redirected = ['combined', 'steer'].includes(layout);
  const question = ['combined', 'overlap'].includes(layout);
  const fixture = events.find((e) => e.handle);
  const task = trace.find((e) => e.kind === 'submitted');
  assert.ok(task.call && task.session && task.turn && task.task);
  assert.ok(trace.some((e) => e.kind === 'speech-accepted' && e.turn === task.turn && e.call === task.call));
  for (const e of trace) {
    if (
      [
        'submitted',
        'bound',
        'planning',
        'decision',
        'observed',
        'dispatch',
        'checking',
        'readback',
        'answer',
        'audio',
        'steer',
        'settled',
      ].includes(e.kind)
    )
      assert.equal(e.task, task.task, e.kind);
    if (['bound', 'planning', 'decision'].includes(e.kind)) assert.equal(e.model, planner);
    if (e.kind === 'decision') assert.ok(Number.isSafeInteger(e.tokens) && e.tokens > 0);
    if (e.kind === 'bound') assert.ok(e.live === true && e.owner === 'freefall.brain.loop');
    if (e.task != null) assert.equal(e.task, task.task);
    if (e.task != null || e.kind === 'dialogue-audio') {
      assert.equal(e.call, task.call);
      assert.equal(e.session, task.session);
    }
  }
  assert.equal(task.pid, fixture.pid);
  assert.equal(Number(task.target), fixture.handle);
  assert.equal(trace.filter((e) => e.kind === 'submitted').length, 1);
  assert.ok(!trace.some((e) => e.kind === 'geometry'));
  const visible = events.filter((e) => Number.isInteger(e.index));
  assert.deepEqual(
    visible.map((e) => e.index),
    redirected ? [0, 1, 2] : [0, 1],
  );
  assert.equal(trace.filter((e) => e.kind === 'dispatch').length, visible.length - 1);
  const result = events.find((e) => e.card);
  assert.equal(visible[0].index, 0);
  assert.equal(result.card, visible.at(-1).body);
  assert.equal(result.copied, result.card);
  assert.ok(result.voiced > 1000 && result.release);
  const verified = trace.filter((e) => e.kind === 'answer');
  assert.equal(verified.length, 1);
  const answer = verified[0];
  assert.equal(answer.revision, redirected ? 1 : 0);
  assert.ok(answer.action && answer.target === task.target);
  const observed = trace.find(
    (e) => e.kind === 'readback' && e.match && e.task === answer.task && e.revision === answer.revision,
  );
  assert.ok(
    observed && visible.at(-1).at <= observed.at && observed.at <= answer.at && answer.at <= result.finding,
  );
  const current = trace.filter((e) => e.task === task.task && e.revision === answer.revision);
  assert.ok(current.some((e) => e.kind === 'bound'));
  const dispatch = current.find((e) => e.kind === 'dispatch' && e.action === answer.action);
  const press = current.find(
    (e) =>
      e.kind === 'decision' &&
      e.command === 'press' &&
      e.observation === dispatch.observation &&
      e.element === dispatch.element,
  );
  const done = current.find(
    (e) =>
      e.kind === 'decision' &&
      e.command === 'done' &&
      e.observation > dispatch.observation &&
      e.observation < observed.observation,
  );
  const frames = current.filter((e) => e.kind === 'observed');
  assert.ok(press && done && frames.at(-1).observation === observed.observation);
  assert.ok(visible.at(-1).at <= frames.at(-1).at && frames.at(-1).at <= observed.at);
  const planFor = (decision) =>
    current.find((e) => e.kind === 'planning' && e.observation === decision.observation);
  const chain = [
    frames.find((e) => e.observation === press.observation),
    planFor(press),
    press,
    dispatch,
    frames.find((e) => e.observation === done.observation),
    planFor(done),
    done,
    frames.at(-1),
    observed,
    answer,
  ];
  for (const [i, e] of chain.entries()) {
    assert.ok(e && e.target === task.target && e.pid === task.pid);
    if (i) assert.ok(current.indexOf(e) > current.indexOf(chain[i - 1]));
  }
  assert.ok(
    observed.action === answer.action &&
      observed.observation === answer.observation &&
      observed.target === task.target,
  );
  assert.ok(
    trace.some(
      (e) =>
        e.kind === 'dispatch' &&
        e.action === answer.action &&
        e.target === task.target &&
        e.revision === answer.revision,
    ),
  );
  assert.ok(
    trace.filter((e) => e.kind === 'audio').every((e) => e.revision === answer.revision && e.at >= answer.at),
  );
  assert.equal(trace.filter((e) => e.kind === 'audio' && e.final).length, 1);
  const { transcript, early, finding } = events.find((e) => e.transcript);
  const alex = ['tabs', 'overlap', 'drop'].includes(layout);
  const normalize = (s) =>
    s
      .toLowerCase()
      .replace(/\$40(?![\d.,]*\d)/g, 'forty dollars')
      .replace(/\bmove\b/g, 'moved')
      .replace(/[.,!?]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  assert.equal(normalize(finding), normalize(result.card));
  assert.ok(normalize(transcript).endsWith(normalize(result.card)));
  assert.doesNotMatch(transcript, alex ? /Mira|Sunday/i : /Alex|Thursday/i);
  assert.equal(transcript.match(alex ? /Thursday/gi : /Sunday/gi)?.length, 1);
  if (question) {
    const reply = trace.find((e) => e.kind === 'dialogue-audio');
    assert.match(
      early.trim(),
      /^(?:(?:the )?capital(?: of france)? is |france['’]s capital is |it['’]s |it is )?paris[.!]?$/i,
    );
    assert.ok(
      reply.at >= result.turns.at(-1).end && reply.at <= result.first && result.first < visible[1].at,
    );
    assert.ok(visible[1].at < answer.at);
  }
  if (layout === 'drop') assert.equal(result.dropped, true);
  return { trace, visible, result, task, answer, observed, transcript, layout };
}

function project(dir) {
  const { trace, visible, result, task, answer, observed, transcript, layout } = read(dir);
  const projection = {};
  const chronology = (entries) => entries.sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  const steering = trace.find((e) => e.kind === 'steer');
  if (steering) {
    assert.equal(steering.task, answer.task);
    assert.equal(answer.revision, steering.revision + 1);
    assert.ok(steering.at > trace.find((e) => e.kind === 'dispatch').at && steering.at < visible[1].at);
    assert.deepEqual(
      visible.map((e) => e.index),
      [0, 1, 2],
    );
    const revised = trace.filter((e) => e.task === answer.task && e.revision === answer.revision);
    projection['07'] = {
      order: chronology([
        [steering.elapsed, 'abort-old'],
        [revised.find((e) => e.kind === 'settled').elapsed, 'settle-old'],
        [revised.find((e) => e.kind === 'observed').elapsed, 'observe'],
        [revised.find((e) => e.kind === 'dispatch').elapsed, 'revised-action'],
        [observed.elapsed, 'verify-revision'],
      ]),
    };
  } else {
    const index = visible.at(-1).index;
    projection['13b'] = {
      thread: [index === 1 ? 'intended' : 'other', visible.filter((e) => e.index === index).length],
    };
    const first = trace.find((e) => e.kind === 'observed');
    const dispatch = trace.find((e) => e.kind === 'dispatch');
    projection['03'] = {
      operations: chronology([
        [first.elapsed, 'observe'],
        [dispatch.elapsed, 'select'],
        [observed.elapsed, 'readback'],
      ]),
    };
  }
  if (trace.some((e) => e.kind === 'dialogue-audio') && !steering) {
    assert.equal(result.turns.length, 2);
    assert.ok(result.first < visible[1].at);
    projection['02'] = {
      order: chronology([
        [task.at, 'submit'],
        [result.turns[1].start, 'second-turn'],
        [result.first, 'answer'],
        [answer.at, 'worker-finish'],
      ]),
    };
  }
  return projection;
}

if (require.main === module) {
  for (const dir of process.argv.slice(2)) {
    const source = path.join(dir, 'observer.json');
    const digest = crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex');
    const { revision, files } = JSON.parse(fs.readFileSync(path.join(dir, 'build.json'), 'utf8'));
    for (const [id, observed] of Object.entries(project(dir))) {
      const file = path.join(dir, id + '.json');
      fs.writeFileSync(
        file,
        JSON.stringify(
          { revision, files, mode: 'offscreen', runId: path.basename(dir), observerSha256: digest, observed },
          null,
          2,
        ),
      );
      console.log(file);
    }
  }
}
module.exports = { project, validate, complete };
