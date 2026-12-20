'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validate, project } = require('../scripts/evidence.cjs');

function example() {
  const result = {
    card: 'Alex moved the launch to Thursday. The budget is now forty dollars.',
    voiced: 3200,
    release: true,
    first: 120,
    finding: 400,
    turns: [
      { start: 1, end: 25 },
      { start: 70, end: 100 },
    ],
  };
  result.copied = result.card;
  const events = [
    { pid: 9, handle: 7 },
    { index: 0 },
    { index: 1, started: 60, at: 200, body: result.card },
    result,
    {
      transcript: 'The capital is Paris. ' + result.card,
      early: 'The capital is Paris.',
      finding: result.card,
    },
  ];
  const trace = [
    { kind: 'speech-accepted' },
    { kind: 'submitted', at: 35 },
    { kind: 'observed', observation: 1, at: 45 },
    { kind: 'bound', owner: 'freefall.brain.loop', live: true },
    { kind: 'planning', observation: 1 },
    { kind: 'decision', command: 'press', tokens: 5, observation: 1, element: 2 },
    { kind: 'dispatch', action: 'a', observation: 1, element: 2, at: 55 },
    { kind: 'dialogue-audio', task: null, at: 111 },
    { kind: 'observed', observation: 2, at: 201 },
    { kind: 'planning', observation: 2 },
    { kind: 'decision', command: 'done', observation: 2, tokens: 14 },
    { kind: 'observed', observation: 3, at: 205 },
    { kind: 'readback', match: true, observation: 3, action: 'a', at: 208 },
    { kind: 'answer', observation: 3, action: 'a', at: 210 },
    { kind: 'audio', at: 300, final: true },
  ].map((e) => ({
    model: require('../models.json').artifacts[1].name,
    task: 1,
    session: 's',
    call: 'c',
    turn: 'turn',
    target: '7',
    revision: 0,
    pid: 9,
    created: 123,
    ...e,
  }));
  return { events, trace };
}
test('evidence rejects failed runs, unrelated speech, stale tasks and late dialogue', () => {
  assert.throws(() => project(__dirname), /success.json/);
  const { events, trace } = example();
  validate('overlap', events, trace);
  for (const change of [
    ({ trace }) => trace.forEach((e) => delete e.created),
    ({ events }) => events.find((e) => e.turns).turns.pop(),
    ({ events }) => (events.find((e) => e.turns).turns[1].start = 47),
    ({ trace }) => (trace.find((e) => e.kind === 'submitted').at = 115),
    ({ events }) =>
      (events.at(-1).transcript = 'The capital is Paris. The budget is now $400. ' + events.at(-1).finding),
    ({ events }) => (events.at(-1).transcript = 'Paris. Paris. ' + events.at(-1).finding),
    ({ events }) => (events.find((e) => e.index === 1).at = 207),
    ({ events }) => (events.at(-1).early = 'Paris. The budget is now $400.'),
    ({ trace }) => (trace.find((e) => e.kind === 'planning').task = null),
    ({ trace }) => (trace.findLast((e) => e.kind === 'planning').observation = 1),
    ({ trace }) => (trace.find((e) => e.command === 'press').model = 'fake'),
    ({ trace }) => (trace.find((e) => e.command === 'done').model = 'fake'),
    ({ trace }) => (trace.find((e) => e.command === 'done').tokens = 0),
    ({ events }) => (events.at(-1).finding = events.at(-1).finding.replace('forty dollars', '$400')),
    ({ events }) => (events.at(-1).early += ' ' + events.at(-1).finding),
    ({ events }) => (events.at(-1).finding = 'Here you go'),
    ({ events }) => (events.find((e) => e.index === 1).at = 350),
    ({ trace }) => (trace.find((e) => e.kind === 'dispatch').task = null),
    ({ trace }) =>
      trace.forEach((e) => {
        if (['answer', 'audio', 'readback'].includes(e.kind)) delete e.task;
      }),
    ({ trace }) =>
      trace.splice(
        trace.findIndex((e) => e.command === 'done'),
        1,
      ),
    ({ events }) => (events.at(-1).early = 'I am working.'),
    ({ events }) => (events.at(-1).transcript = 'Paris. I am working.'),
    ({ trace }) => (trace.find((e) => e.kind === 'answer').task = 2),
    ({ trace }) => (trace.find((e) => e.kind === 'dialogue-audio').at = 310),
    ({ trace }) => (trace.find((e) => e.kind === 'readback').action = 'other'),
    ({ trace }) => (trace.find((e) => e.kind === 'dispatch').call = 'retired'),
  ]) {
    const altered = example();
    change(altered);
    assert.throws(() => validate('overlap', altered.events, altered.trace));
  }
});

function redirected() {
  const { events, trace } = example();
  const panel = events.find((e) => e.index === 1);
  events.splice(3, 0, { index: 2, body: panel.body, started: 195, at: 200 });
  Object.assign(panel, { at: 160, body: 'First view' });
  events.find((e) => e.turns).turns.splice(1, 0, { start: 61, end: 65 });
  const event = (kind, at, data = {}) => ({ ...trace[1], kind, at, ...data });
  const updated = trace.slice(2, 7).map((e) => ({ ...e, revision: 1, at: 180 }));
  updated.at(-1).action = 'b';
  for (const e of trace.slice(8)) {
    e.revision = 1;
    if (e.action) e.action = 'b';
  }
  trace.splice(7, 0, event('steer', 67));
  trace.splice(9, 0, event('settled', 170, { revision: 1 }), ...updated);
  return { events, trace };
}

test('both live decisions and native settlement precede the revised answer', () => {
  const { events, trace } = redirected();
  validate('combined', events, trace);
  for (const change of [
    ({ trace }) => trace.splice(2, 4),
    ({ trace }) => (trace.find((e) => e.kind === 'dispatch').target = '8'),
    ({ trace }) => (trace.find((e) => e.kind === 'dispatch').pid = 10),
    ({ trace }) => (trace.find((e) => e.kind === 'settled').at = 150),
    ({ trace }) => (trace.find((e) => e.kind === 'observed' && e.revision === 1).at = 148),
    ({ trace }) => (trace.findLast((e) => e.kind === 'dispatch').at = 155),
    ({ trace }) => (trace.find((e) => e.kind === 'steer').at = 170),
  ]) {
    const altered = redirected();
    change(altered);
    assert.throws(() => validate('combined', altered.events, altered.trace));
  }
});

test('even an unused revised frame must follow native completion and settlement', () => {
  const { events, trace } = redirected();
  const first = trace.findIndex((e) => e.kind === 'observed' && e.revision === 1);
  const extra = { ...trace[first], at: 175, observation: 0 };
  trace.splice(first, 0, extra);
  validate('combined', events, trace);
  extra.at = 150;
  assert.throws(() => validate('combined', events, trace));
  extra.at = 175;
  trace.splice(first, 1);
  trace.splice(first - 1, 0, extra);
  assert.throws(() => validate('combined', events, trace));
});
