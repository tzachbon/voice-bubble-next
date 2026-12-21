'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const voice = readFileSync(require.resolve('../src/voice.js'), 'utf8');

function renderer(rate = 16000, resume, microphone) {
  const events = [],
    elements = new Map();
  const q = (name) => {
    if (!elements.has(name))
      elements.set(name, { dataset: {}, style: { setProperty() {} }, setAttribute() {} });
    return elements.get(name);
  };
  const track = { stop: () => events.push('stop') };
  const api = {
    cancel(id) { events.push({cancel:id}); },
    publish() {},
    subscribe(fn) { this.publish = fn; },
    utterance: async (_pcm, _rate, correction) => events.push({ correction }),
    onVoice(fn) {
      this.send = fn;
    },
    call(on, activation) {
      if (activation) events.push({ activation });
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
    setTimeout, clearTimeout,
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
          await microphone?.();
          return { getTracks: () => [track], getAudioTracks: () => [track] };
        },
      },
    },
    AudioContext: class {
      sampleRate = rate;
      constructor() {
        events.push('context');
      }
      resume() { return resume?.(); }
      close() {
        events.push('closed');
      }
      createBuffer() { return { copyToChannel: noop }; }
      createBufferSource() {
        return (api.source = { connect: noop, disconnect: noop, start: noop });
      }
      createScriptProcessor() {
        return (api.processor = { connect: noop, disconnect: noop });
      }
      createMediaStreamSource() {
        return { connect: noop };
      }
    },
  });
  return { events, q, api, document };
}

test('a busy shortcut remains visible across readiness without acquiring input', () => {
  for (const sequence of [['ready', 'shortcut-unavailable'], ['shortcut-unavailable', 'ready']]) {
    const { api, events, q } = renderer();
    for (const event of sequence) api.send(event);
    assert.match(q('.status span').textContent, /Shortcut busy/);
    assert.ok(!events.includes('open'));
  }
});
test('a slow audio device cannot consume input before capture is ready or after cancellation', async () => {
  for (const cancel of [false,true]) {
    const gate = Promise.withResolvers();
    const { events, q } = renderer(16000, () => gate.promise);
    const opening = q('.orb').onclick();
    await new Promise(setImmediate);
    assert.ok(events.includes('context'));
    assert.ok(!events.includes('open'));
    if (cancel) await q('.close').onclick();
    gate.resolve();
    await opening;
    assert.equal(events.includes('open'), !cancel);
  }
});
test('playback finishing during unmute cannot release a pending microphone', async () => {
  const gate = Promise.withResolvers();
  let delay = false;
  const { events, q, api } = renderer(16000, undefined, () => delay && gate.promise);
  await q('.orb').onclick();
  q('.mute').onclick();
  delay = true;
  const opening = q('.mute').onclick();
  await new Promise(setImmediate);
  api.send('synthesizing', 'id');
  api.send('audio', { speech: 'id', rate: 16000, pcm: new Float32Array([1]), final: true });
  api.processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array([1]) } });
  api.source.onended();
  gate.resolve();
  await opening;
  assert.equal(events.filter(x => x === 'stop').length, 1);
  assert.equal(q('.status span').textContent, 'Listening');
});
test('idle mute and pause cannot activate voice', async () => {
  for (const control of ['.mute', '.pause']) {
    const { events, q } = renderer();
    await q(control).onclick();
    await new Promise(setImmediate);
    assert.ok(!events.includes('call') && !events.includes('open'));
  }
});
test('steering cannot relabel a question already captured before the click', async () => {
  for (const interrupted of [false,'verified','cancel']) {
    const { events, q, api, document } = renderer();
    await q('.orb').onclick();
    const input=(...levels)=>{
      for(const level of levels)
        api.processor.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(2048).fill(level)}});
    };
    input(.5,.5,0);
    await document.click({target:{dataset:{command:'steer',task:'1'}}});
    if(interrupted==='verified') api.publish({tasks:[{id:'1',state:'verified'}]});
    if(interrupted==='cancel') await document.click({target:{dataset:{command:'cancel',task:'1'}}});
    input(0,0,0,0);
    assert.deepEqual(events.at(-1),{correction:null});
    input(.5,.5,0,0,0,0,0);
    assert.deepEqual(events.at(-1),{correction:interrupted?null:'1'});
  }
});
test('two successive corrections keep their original tasks through the silence boundary', async () => {
  const { events, q, api, document } = renderer();
  await q('.orb').onclick();
  const input=(...levels)=>{
    for(const level of levels)
      api.processor.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(2048).fill(level)}});
  };
  const arm=(task)=>document.click({target:{dataset:{command:'steer',task}}});
  await arm('1');
  input(.5,.5,0);
  await arm('2');
  input(0,0,0,0);
  assert.deepEqual(events.at(-1),{correction:'1'});
  input(.5,.5,0,0,0,0,0);
  assert.deepEqual(events.at(-1),{correction:'2'});
});
test('a completed task releases an unused correction before the next question', async () => {
  const { events, q, api, document } = renderer();
  await q('.orb').onclick();
  await document.click({ target: { dataset: { command:'steer', task:'1' } } });
  api.publish({ tasks:[{id:'1',state:'verified'}] });
  for (const level of [.5,.5,0,0,0,0,0])
    api.processor.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(2048).fill(level)}});
  assert.deepEqual(events.at(-1), {correction:null});
});
test('task-specific Stop never interrupts a concurrent question', async () => {
  const { events, q, document } = renderer();
  await q('.orb').onclick();
  events.length = 0;
  await document.click({ target: { dataset: { command:'cancel', task:'1' } } });
  assert.deepEqual(events, [{cancel:'1'}]);
});
test('replay cannot replace a starting call or release its target', async () => {
  const { events, api, document } = renderer();
  let proceed;
  api.call = () => new Promise(resolve => {proceed = resolve;});
  const opening = api.send('toggle', 'activation');
  await document.click({target:{dataset:{command:'repeat', task:'1'}}});
  proceed();
  await opening;
  assert.ok(!events.includes('repeat') && events.includes('open'));
  assert.equal(events.filter(e=>e==='context').length,1);
});
test('stop discards an in-progress correction including its tail', async () => {
  const { events, q, api, document } = renderer();
  await q('.orb').onclick();
  const speak = (...levels) => {
    for (const level of levels)
      api.processor.onaudioprocess({
        inputBuffer: { getChannelData: () => new Float32Array(2048).fill(level) },
      });
  };
  await document.click({ target: { dataset: { command: 'steer', task: '1' } } });
  speak(0.5, 0.5);
  await document.click({ target: { dataset: { command: 'cancel', task: '1' } } });
  speak(0.5, 0.5, 0.5, 0, 0, 0, 0, 0);
  assert.equal(events.filter((e) => e && typeof e === 'object' && 'correction' in e).length, 0);
  speak(0.5, 0.5, 0, 0, 0, 0, 0);
  assert.deepEqual(events.at(-1), { correction: null });
});
test('only a toggle can use the matching shortcut activation', async () => {
  const { events, q, api } = renderer();
  await api.send('toggle', 'once');
  await q('.close').onclick();
  await q('.orb').onclick({ type: 'click' });
  assert.deepEqual(
    events.filter((e) => e.activation),
    [{ activation: 'once' }],
  );
});
test('cancelling an armed task releases the next utterance', async () => {
  const { events, q, api, document } = renderer();
  await q('.orb').onclick();
  for (const command of ['steer', 'cancel'])
    await document.click({ target: { dataset: { command, task: '1' } } });
  for (const level of [0.5, 0.5, 0, 0, 0, 0, 0])
    api.processor.onaudioprocess({
      inputBuffer: { getChannelData: () => new Float32Array(2048).fill(level) },
    });
  assert.deepEqual(events.at(-1), { correction: null });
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

test('Pause ends output-only replay without reactivating the microphone', async () => {
  const { events, q, document } = renderer();
  assert.equal(q('.pause').disabled, true);
  await document.click({ target: { dataset: { command: 'repeat', task: '1' } } });
  assert.equal(q('.pause').disabled, false);
  assert.equal(q('.mute').disabled, true);
  await q('.pause').onclick();
  assert.ok(events.includes('closed') && events.includes('end'));
  assert.ok(!events.includes('open') && !events.includes('call'));
  assert.equal(q('.pause').disabled, true);
});

for (const rate of [16000, 48000]) {
  for (const boundary of ['cancel', 'verified', 'switch']) {
    test(`quiet audio stays with its armed task on ${boundary} at ${rate} Hz`, async () => {
      const { q, api, document } = renderer(rate);
      const click = (command, task) => document.click({ target: { dataset: { command, task } } });
      const input = (value, count) => {
        for (let i = 0; i < count; i++)
          api.processor.onaudioprocess({
            inputBuffer: { getChannelData: () => new Float32Array(2048).fill(value) },
          });
      };
      const turns = [];
      api.utterance = async (pcm, hz, task) => turns.push({ pcm: new Int16Array(pcm.buffer), hz, task });
      await q('.orb').onclick();
      await click('steer', '1');
      input(0.004, 6);
      if (boundary === 'cancel') await click('cancel', '1');
      if (boundary === 'verified') api.publish({ tasks: [{ id: '1', state: 'verified' }] });
      if (boundary === 'switch') await click('steer', '2');
      input(0.002, 1);
      input(0.5, 6);
      input(0, 13);
      assert.equal(turns.length, 1);
      assert.equal(turns[0].task, boundary === 'switch' ? '2' : null);
      assert.equal(turns[0].hz, rate);
      assert.equal(turns[0].pcm.filter((x) => x === Math.round(0.004 * 32767)).length, 0);
      assert.equal(turns[0].pcm.filter((x) => x === Math.round(0.002 * 32767)).length, 2048);
    });
  }
}

test('an empty transcript returns to listening without unmuting a released call', async () => {
  const { q, api } = renderer();
  await q('.orb').onclick();
  for (const level of [.5,.5,0,0,0,0,0])
    api.processor.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(2048).fill(level)}});
  assert.equal(q('.bubble').dataset.state, 'thinking');
  api.send('empty');
  assert.equal(q('.bubble').dataset.state, 'listening');
  assert.match(q('.status span').textContent, /again/);
  await q('.mute').onclick();
  api.send('empty');
  assert.equal(q('.status span').textContent, 'Muted');
});

test('the focus of implicit corrections is frozen at speech onset, including no task', async () => {
  for (const initial of [null, { id: '1', revision: 2, state: 'attempted' }]) {
    const { q, api } = renderer();
    await q('.orb').onclick();
    let turn;
    api.utterance = async (_pcm, _rate, steer, focus) => { turn = { steer, focus }; };
    const input = level => api.processor.onaudioprocess({
      inputBuffer: { getChannelData: () => new Float32Array(2048).fill(level) },
    });
    api.publish({ tasks: initial ? [initial] : [] });
    [.5,.5,0].forEach(input);
    api.publish({ tasks: [{ id: '2', state: 'running', revision: 0 }] });
    [0,0,0,0].forEach(input);
    assert.deepEqual(JSON.parse(JSON.stringify(turn)), {
      steer: null, focus: initial ? { task: '1', revision: 2 } : null,
    });
  }
});

for (const rate of [16000, 48000]) {
  for (const boundary of ['task', 'revision', 'arm', 'armed revision', 'unchanged', 'armed unchanged']) {
    test(`quiet pre-roll follows focus across ${boundary} at ${rate} Hz`, async () => {
      const { api, q, document } = renderer(rate);
      await q('.orb').onclick();
      const input = (level, count) => {
        for (let i = 0; i < count; i++)
          api.processor.onaudioprocess({
            inputBuffer: { getChannelData: () => new Float32Array(2048).fill(level) },
          });
      };
      const turns = [];
      api.utterance = async (pcm, hz, task, focus) => turns.push({ pcm: new Int16Array(pcm.buffer), focus });
      api.publish({ tasks: [{ id: '1', revision: 0, state: 'attempted' }] });
      const armed = boundary.startsWith('armed');
      if (armed) await document.click({ target: { dataset: { command: 'steer', task: '1' } } });
      input(0.004, 6);
      const current = { id: boundary === 'task' ? '2' : '1', revision: Number(boundary.endsWith('revision')), state: 'checking' };
      api.publish({ tasks: [current] });
      if (boundary === 'arm') await document.click({ target: { dataset: { command: 'steer', task: '1' } } });
      input(0.002, 1);
      input(0.5, 6);
      input(0, 13);
      assert.equal(turns.length, 1);
      assert.equal(turns[0].focus.task, current.id);
      assert.equal(turns[0].focus.revision, current.revision);
      assert.equal(turns[0].pcm.includes(Math.round(0.004 * 32767)), boundary.endsWith('unchanged'));
      assert.ok(turns[0].pcm.includes(Math.round(0.002 * 32767)));
    });
  }
}

for (const state of ['blocked', 'unknown', 'cancelled']) {
  test(`a task ending as ${state} without speech releases Working`, async () => {
    const { q, api } = renderer();
    await q('.orb').onclick();
    for (const level of [.5,.5,0,0,0,0,0])
      api.processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(level) } });
    assert.equal(q('.status span').textContent, 'Working');
    api.send('heard', 'Read my discussion');
    api.publish({ tasks: [{ id: '1', state: 'queued' }] });
    api.publish({ tasks: [{ id: '1', state }] });
    assert.equal(q('.status span').textContent, 'Listening');
    assert.equal(q('.bubble').dataset.state, 'listening');
  });
}

test('synthesis failure closes output-only replay but preserves a live call', async () => {
  for (const live of [false, true]) {
    const { events, q, api, document } = renderer();
    if (live) await q('.orb').onclick();
    await document.click({ target: { dataset: { command: 'repeat', task: '1' } } });
    api.send('error', 'Audio unavailable');
    assert.equal(events.includes('closed'), !live);
    assert.equal(events.includes('stop'), false);
    assert.equal(q('.pause').disabled, !live);
    assert.equal(q('.status span').textContent, 'Audio unavailable');
  }
});
test('quiet background and resumed corrections each produce exactly one complete inference', async () => {
  for (const resume of [false, true]) {
    const { api, q } = renderer();
    const prepared = [], submitted = [];
    api.prepare = async (pcm) => prepared.push(pcm);
    api.utterance = async (pcm) => submitted.push(pcm);
    await q('.orb').onclick();
    const feed = (...levels) => levels.forEach(level =>
      api.processor.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(2048).fill(level)}}));
    feed(.5,.5,0,0);
    assert.equal(prepared.length, 0);
    assert.equal(submitted.length, 0);
    if (resume) feed(.75,.75,0,0);
    feed(.001,.001,.001);
    assert.equal(submitted.length, 1);
    assert.equal(prepared.length, 0);
    assert.equal(submitted[0].length, (resume ? 11 : 7) * 4096);
    if (resume) assert.equal(new Int16Array(submitted[0].buffer)[4 * 2048], Math.round(.75 * 32767));
  }
});
