'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const voice = readFileSync(require.resolve('../src/voice.js'), 'utf8');

function renderer() {
  const events = [],
    elements = new Map();
  const q = (name) => {
    if (!elements.has(name))
      elements.set(name, { dataset: {}, style: { setProperty() {} }, setAttribute() {} });
    return elements.get(name);
  };
  const track = { stop: () => events.push('stop') };
  const api = {
    onVoice(fn) {
      this.send = fn;
    },
    call(on) {
      events.push(on ? 'call' : 'end');
    },
    release() {
      events.push('mute');
    },
    repeat() {
      events.push('repeat');
      return true;
    },
    interrupt() {
      events.push('interrupt');
    },
  };
  const document = {
    querySelector: q,
    addEventListener(type, fn) {
      this[type] = fn;
    },
  };
  const noop = () => {};
  vm.runInNewContext(voice, {
    window: { companion: api, addEventListener: noop },
    document,
    localStorage: { getItem: noop, setItem: noop },
    MutationObserver: class {
      observe() {}
    },
    navigator: {
      mediaDevices: {
        async getUserMedia() {
          events.push('open');
          return { getTracks: () => [track], getAudioTracks: () => [track] };
        },
      },
    },
    AudioContext: class {
      constructor() {
        events.push('context');
      }
      resume() {}
      close() {
        events.push('closed');
      }
      createScriptProcessor() {
        return { connect: noop, disconnect: noop };
      }
      createMediaStreamSource() {
        return { connect: noop };
      }
    },
  });
  return { events, q, api, document };
}

test('idle mute and pause cannot activate voice', async () => {
  for (const control of ['.mute', '.pause']) {
    const { events, q } = renderer();
    await q(control).onclick();
    await new Promise(setImmediate);
    assert.ok(!events.includes('call') && !events.includes('open'));
  }
});
test('pause and shortcut end a muted call without reopening the microphone', async () => {
  for (const shortcut of [true, false]) {
    const { events, q, api } = renderer();
    await q('.orb').onclick();
    q('.mute').onclick();
    if (shortcut) await api.send('toggle');
    else await q('.pause').onclick();
    assert.deepEqual(
      events.filter((e) => ['open', 'stop', 'end'].includes(e)),
      ['open', 'stop', 'end'],
    );
  }
});
test('operator loss releases capture and preserves the error', async () => {
  const { events, q, api } = renderer();
  await q('.orb').onclick();
  api.send('stopped', 'Operator unavailable');
  assert.ok(events.includes('stop') && events.includes('closed'));
  assert.equal(q('.status span').textContent, 'Operator unavailable');
});
test('replay after end uses output only and never activates the mic', async () => {
  const { events, q, document } = renderer();
  await q('.orb').onclick();
  await q('.close').onclick();
  events.length = 0;
  await document.click({ target: { dataset: { command: 'repeat', task: '1' } } });
  assert.ok(events.includes('context') && events.includes('repeat'));
  assert.ok(!events.includes('open') && !events.includes('call'));
});
