'use strict';
// Derive projections from a completed observer run. No network or app access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function read(dir) {
  const events = JSON.parse(fs.readFileSync(path.join(dir, 'observer.json'), 'utf8'));
  const trace = fs
    .readFileSync(path.join(dir, 'profile/operator.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  const fixture = events.find((e) => e.handle);
  const task = trace.find((e) => e.kind === 'submitted');
  assert.equal(task.pid, fixture.pid);
  assert.equal(Number(task.target), fixture.handle);
  assert.equal(trace.filter((e) => e.kind === 'submitted').length, 1);
  assert.ok(trace.some((e) => e.kind === 'bound' && e.live && e.owner === 'freefall.brain.loop'));
  assert.ok(trace.some((e) => e.kind === 'decision' && e.command === 'press' && e.tokens > 0));
  assert.ok(!trace.some((e) => e.kind === 'geometry'));
  const visible = events.filter((e) => Number.isInteger(e.index));
  const result = events.find((e) => e.card);
  assert.equal(visible[0].index, 0);
  assert.equal(result.card, visible.at(-1).body);
  assert.equal(result.copied, result.card);
  assert.ok(result.voiced > 1000 && result.release);
  const verified = trace.filter((e) => e.kind === 'answer');
  assert.equal(verified.length, 1);
  const answer = verified[0];
  const observed = trace.find(
    (e) => e.kind === 'readback' && e.match && e.task === answer.task && e.revision === answer.revision,
  );
  assert.ok(observed && observed.at <= answer.at && answer.at <= result.finding);
  assert.ok(
    trace.filter((e) => e.kind === 'audio').every((e) => e.revision === answer.revision && e.at >= answer.at),
  );
  assert.equal(trace.filter((e) => e.kind === 'audio' && e.final).length, 1);
  assert.ok(events.find((e) => e.transcript)?.transcript);
  return { trace, visible, result, task, answer, observed };
}

function project(dir) {
  const { trace, visible, result, task, answer, observed } = read(dir);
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
module.exports = { project };
