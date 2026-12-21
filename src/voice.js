'use strict';
(() => {
  const api = window.companion;
  if (!api.onVoice) return;
  const q = (s) => document.querySelector(s),
    root = q('.bubble'),
    orb = q('.orb');
  const status = (text) => {
    q('.status span').textContent = text;
    orb.setAttribute('aria-label', text);
  };
  let generation = 0,
    stream,
    ctx,
    processor,
    output,
    muted = false,
    starting = false,
    steer,
    capturedSteer,
    visibleTasks = [],
    discardCorrection,
    shortcutUnavailable = false;
  const pending = [];
  const authorized = new Set();
  function controls() {
    q('.mute').disabled = !(stream || starting || muted);
    q('.pause').disabled = q('.mute').disabled && !ctx;
    q('.mute').setAttribute('aria-pressed', String(muted));
  }
  root.dataset.compact = 'false';
  const slider = q('#sensitivity');
  const history = q('#task-history');
  const resize = () =>
    api.resize(
      (root.dataset.compact === 'true' ? 140 : root.dataset.result === 'true' ? 400 : 270) +
        (history.hidden ? 0 : 260),
    );
  const sizing = new MutationObserver(resize);
  sizing.observe(root, { attributes: true, attributeFilter: ['data-result', 'data-compact'] });
  sizing.observe(history, { attributes: true, attributeFilter: ['hidden'] });
  q('.compact').hidden = false;
  q('.compact').onclick = () => {
    const compact = root.dataset.compact !== 'true';
    root.dataset.compact = String(compact);
    root.dataset.expanded = String(!compact);
    q('.compact').setAttribute('aria-label', compact ? 'Restore' : 'Minimize');
    q('.stack').hidden = compact;
    history.hidden = true;
  };
  slider.value = localStorage.getItem('sensitivity') ?? 75;
  slider.oninput = () => {
    localStorage.setItem('sensitivity', slider.value);
    q('#sensitivity-value').textContent = slider.value;
  };
  slider.oninput();
  q('.sensitivity').hidden = false;
  function silence(interrupt = false) {
    if (interrupt) api.interrupt();
    authorized.clear();
    root.dataset.speech = 'interrupted';
    pending.length = 0;
    output?.dispose();
  }
  function release() {
    generation++;
    steer = capturedSteer = null;
    starting = false;
    processor?.disconnect();
    processor = null;
    discardCorrection = null;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    silence();
    ctx?.close();
    ctx = null;
    controls();
    root.style.setProperty('--level', 0);
    root.dataset.state = 'disconnected';
    status('Tap to talk');
  }
  async function end() {
    steer = null;
    muted = false;
    release();
    await api.call(false);
  }
  function play() {
    if (!ctx || output || !pending.length || muted) return;
    const part = pending.shift();
    const { rate, pcm, final, speech } = part;
    const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
    const buffer = ctx.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const source = ctx.createBufferSource();
    const meter = ctx.createScriptProcessor(1024, 1, 1);
    let voiced = false;
    const watchdog = setTimeout(() => {
      if (output?.source === source && !voiced) finish();
    }, 1200);
    output = {
      source,
      dispose() {
        clearTimeout(watchdog);
        source.onended = null;
        source.disconnect();
        meter.disconnect();
        meter.onaudioprocess = null;
        output = null;
      },
    };
    source.buffer = buffer;
    root.dataset.speechTask = part.id ?? '';
    source.connect(ctx.destination);
    source.connect(meter);
    meter.connect(ctx.destination);
    meter.onaudioprocess = (e) => {
      if (e.inputBuffer.getChannelData(0).some((x) => Math.abs(x) > 0.001)) {
        voiced = true;
        clearTimeout(watchdog);
      }
    };
    root.dataset.speech = 'playing';
    function finish() {
      if (output?.source !== source) return;
      output.dispose();
      if (!voiced) {
        if (!part.retried && authorized.has(speech)) pending.unshift({ ...part, retried: true });
        else {
          if (stream) silence();
          else release();
          root.dataset.state = 'error';
          return status('No output audio. The card is still available.');
        }
        return play();
      }
      if (final) {
        authorized.delete(speech);
        root.dataset.speech = 'ended';
        if (stream) {
          root.dataset.state = 'listening';
          status('Listening');
        } else if (!pending.length) release();
      }
      play();
    }
    source.onended = finish;
    root.dataset.state = 'speaking';
    status('Speaking');
    try {
      source.start();
    } catch {
      finish();
    }
  }
  async function begin(token) {
    if (starting || stream) return;
    if (ctx) {
      silence(true);
      release();
    }
    const gen = ++generation;
    starting = true;
    muted = false;
    controls();
    status('Connecting');
    try {
      await api.call(true, token);
      if (generation !== gen) return;
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true },
      });
      if (generation !== gen) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = media;
      ctx = new AudioContext();
      await ctx.resume();
      if (generation !== gen) return;
      let chunks = [],
        speech = 0,
        capturedFocus,
        prepared = false,
        discarded = false,
        quiet = 0;
      discardCorrection = (cancelledTask) => {
        // Quiet pre-roll expires with its owner. Preserve speech already bound to another turn.
        if (speech && (!cancelledTask || capturedSteer?.task !== cancelledTask)) return;
        if (speech) discarded = true;
        chunks = [];
      };
      const rate = ctx.sampleRate;
      processor = ctx.createScriptProcessor(2048, 1, 1);
      processor.onaudioprocess = (e) => {
        if (generation !== gen) return;
        const samples = e.inputBuffer.getChannelData(0);
        const power = Math.sqrt(samples.reduce((s, x) => s + x * x, 0) / samples.length);
        const talking = power > 0.002 + (100 - Number(slider.value)) * 0.00026;
        root.style.setProperty('--level', Math.min(1, power * 10));
        chunks.push(Int16Array.from(samples, (x) => Math.round(32767 * Math.max(-1, Math.min(1, x)))));
        if (talking) {
          // A click during the trailing silence belongs to the next utterance.
          if (!speech) {
            capturedSteer = steer;
            const task = focus(visibleTasks);
            capturedFocus = task ? { task: task.id, revision: task.revision } : null;
          }
          speech += samples.length;
          quiet = 0;
          if (!discarded && speech > rate * 0.13) {
            silence(speech - samples.length <= rate * 0.13);
            root.dataset.state = 'user';
            status('Listening');
          }
        } else {
          quiet += samples.length;
          if (!speech && chunks.length > 6) chunks.shift();
          // Predict only a short digital-silence tail. The worker compares every
          // byte against the completed utterance before reusing recognition.
          if (!prepared && !discarded && speech > rate * 0.2 && quiet >= rate * 0.16 &&
              quiet <= rate * 0.3 && chunks.length * samples.length < rate * 12 &&
              chunks.at(-1).every(x => x === 0)) {
            prepared = true;
            const remaining = Math.floor((rate * 0.52 - quiet) / samples.length) + 1;
            const predicted = new Int16Array((chunks.length + remaining) * samples.length);
            chunks.forEach((c, i) => predicted.set(c, i * samples.length));
            api.prepare?.(new Uint8Array(predicted.buffer), rate).catch(() => {});
          }
        }
        if ((speech && quiet > rate * 0.52) || chunks.length * samples.length > rate * 150) {
          if (!discarded && speech > rate * 0.2) {
            const pcm = new Int16Array(chunks.length * samples.length);
            chunks.forEach((c, i) => pcm.set(c, i * samples.length));
            root.dataset.state = 'thinking';
            status('Working');
            api
              .utterance(new Uint8Array(pcm.buffer), rate, capturedSteer?.task ?? null, capturedFocus)
              .catch(() => status('Audio was not accepted'));
            if (steer === capturedSteer) steer = null;
          }
          capturedSteer = null;
          prepared = false;
          chunks = [];
          discarded = false;
          speech = quiet = 0;
        }
      };
      ctx.createMediaStreamSource(stream).connect(processor);
      processor.connect(ctx.destination);
      stream.getAudioTracks()[0].onended = end;
      root.dataset.state = 'listening';
      status('Listening');
    } catch (e) {
      if (generation !== gen) return;
      await end();
      status(e.name === 'NotAllowedError' ? 'Microphone access denied' : 'Voice setup unavailable');
    } finally {
      if (generation === gen) starting = false;
    }
  }
  orb.onclick = () => (stream || starting || muted ? end() : begin());
  controls();
  q('.mute').title = 'Mute and release microphone';
  q('.mute').onclick = () => {
    if (muted) return begin();
    if (!stream && !starting) return;
    muted = true;
    release();
    api.release();
    status('Muted');
  };
  q('.pause').title = 'Pause and stop tasks';
  q('.pause').onclick = () => (ctx || stream || starting || muted ? end() : undefined);
  q('.close').hidden = false;
  q('.close').onclick = end;
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') end();
  });
  window.addEventListener('pagehide', release);
  function disarm(id) {
    if (!id) return;
    if (steer?.task === id || capturedSteer?.task === id) discardCorrection?.(id);
    if (capturedSteer?.task === id) capturedSteer = null;
    if (steer?.task === id) {
      steer = null;
      if (stream && !output) status('Listening');
    }
  }
  function focus(tasks) {
    return steer
      ? tasks.find((t) => t.id === steer.task)
      : tasks.find((t) => ['running', 'attempted', 'checking'].includes(t.state));
  }
  api.subscribe(({ tasks }) => {
    const previous = focus(visibleTasks);
    const next = focus(tasks);
    if (previous?.id !== next?.id || previous?.revision !== next?.revision) discardCorrection?.();
    visibleTasks = tasks;
    for (const direction of [steer, capturedSteer]) {
      if (!direction) continue;
      const target = tasks.find((t) => t.id === direction.task);
      if (!target || !['queued', 'running', 'attempted', 'checking'].includes(target.state))
        disarm(direction.task);
    }
  });
  document.addEventListener('click', async (e) => {
    const { command, task } = e.target.dataset;
    if (command === 'steer') {
      if (!stream || starting) return status(muted ? 'Unmute to change direction' : 'Wait for microphone');
      if (steer?.task !== task) discardCorrection?.();
      steer = { task };
      status('Listening for a correction');
    }
    if (command === 'cancel') {
      disarm(task);
      api.cancel(task);
    }
    if (command === 'repeat') {
      if (starting) return status('Wait for microphone before replaying');
      if (muted) return status('Unmute to replay');
      silence(true);
      const gen = generation;
      try {
        ctx ??= new AudioContext();
        controls();
        await ctx.resume();
        if (gen !== generation) return;
        if (!(await api.repeat(task))) throw Error('Unavailable');
      } catch {
        if (gen !== generation) return;
        if (!stream) release();
        status('Replay unavailable. The card is still available.');
      }
    }
  });
  api.onVoice((kind, data) => {
    if (kind === 'shortcut-unavailable') {
      shortcutUnavailable = true;
      if (root.dataset.state !== 'error') status('Shortcut busy. Tap the orb to talk.');
      return;
    }
    if (kind === 'ready') {
      root.dataset.ready = 'true';
      if (!stream && !starting && !muted)
        status(shortcutUnavailable ? 'Shortcut busy. Tap the orb to talk.' : 'Ready to talk');
    }
    if (kind === 'toggle') return stream || starting || muted ? end() : begin(data);
    if (kind === 'stopped') {
      muted = false;
      steer = null;
      release();
      root.dataset.ready = 'false';
      root.dataset.state = 'error';
      return status(data);
    }
    if (kind === 'interrupt') return silence();
    if (kind === 'empty' && stream && root.dataset.state === 'thinking') {
      root.dataset.state = 'listening';
      return status("I didn't catch that. Please try again.");
    }
    if (kind === 'error') {
      if (ctx && !stream && !starting) release();
      root.dataset.state = 'error';
      return status(data);
    }
    // Tracking desktop progress belongs to its task. The microphone is ready for another turn.
    if (kind === 'heard' && stream && root.dataset.state === 'thinking') {
      root.dataset.state = 'listening';
      status('Listening');
    }
    if (kind === 'heard' || kind === 'dialogue') {
      q('.heard-line').textContent = data;
      q('.heard-line').hidden = false;
    }
    if (kind === 'synthesizing' && ctx && !muted) authorized.add(data);
    if (kind === 'audio' && ctx && !muted && authorized.has(data.speech)) {
      pending.push(data);
      play();
    }
  });
  status('Tap to talk');
})();
