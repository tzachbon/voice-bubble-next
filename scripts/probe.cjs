'use strict';
// External observer. The fixture reports its own selection and visible text over stdout.
const { spawn, execFileSync } = require('node:child_process');
const { createInterface } = require('node:readline');
const { copyFileSync, existsSync, mkdtempSync, writeFileSync, readFileSync } = require('node:fs');
const path = require('node:path'),
  os = require('node:os'),
  assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const revision =
  execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() +
  (execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim() ? '-dirty' : '');
function identity(comparison) {
  const exe = process.env.VBN_EXE;
  const files = {};
  if (exe) {
    const receipt = comparison?.build ?? JSON.parse(readFileSync('artifacts/installed.json', 'utf8'));
    assert.equal(exe, receipt.executable);
    const stamp = JSON.parse(
      readFileSync(path.join(path.dirname(exe), 'resources/artifacts/build.json'), 'utf8'),
    );
    assert.equal(stamp.revision, receipt.revision);
    assert.equal(stamp.freefall, require('../models.json').freefall.revision);
    assert.ok(!stamp.revision.endsWith('-dirty'), 'Use a clean commit for installed proof');
    if (comparison) {
      if (stamp.runtimeVersion) assert.equal(stamp.runtimeVersion, receipt.runtime);
    } else assert.equal(receipt.revision, revision, 'Repackage this checkout before testing an installed build');
    for (const name of Object.keys(receipt.files)) {
      files[name] = createHash('sha256')
        .update(readFileSync(path.join(path.dirname(exe), name)))
        .digest('hex');
      assert.equal(files[name], receipt.files[name].toLowerCase(), name);
    }
  }
  return { revision: comparison?.build.revision ?? revision, mode: 'offscreen', packaged: !!exe, files, platform: os.release() };
}
async function trial(layout, comparison) {
  const redirect = ['steer', 'combined'].includes(layout);
  const question = ['overlap', 'combined'].includes(layout);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'vbn-probe-'));
  writeFileSync(path.join(dir, 'build.json'), JSON.stringify({ ...identity(comparison), layout }, null, 2));
  const target = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-STA',
      '-File',
      path.resolve(__dirname, layout === 'list' ? 'inbox.ps1' : 'discussion.ps1'),
      dir,
      layout,
    ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const events = [];
  let app;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Probe timeout')), 120000);
      const finish = (code) => {
        clearTimeout(timer);
        code ? reject(Error('Child exited ' + code)) : resolve();
      };
      target.once('exit', () => finish(1));
      createInterface({ input: target.stdout }).on('line', (line) => {
        const e = JSON.parse(line);
        events.push(e);
        if (!e.handle || app) return;
        if (comparison) {
          const request = path.join(dir, 'request.wav');
          try {
            if (existsSync(comparison.speech)) copyFileSync(comparison.speech, request);
            else copyFileSync(request, comparison.speech);
          } catch (error) {
            clearTimeout(timer);
            reject(error);
            return;
          }
        }
        const env = { ...process.env, VBN_PROBE: dir, APPDATA: dir, VBN_SCENARIO: layout };
        delete env.ELECTRON_RUN_AS_NODE;
        app = spawn(
          process.execPath,
          [
            path.resolve(__dirname, 'observe.cjs'),
            '--target-window=' + e.handle,
            '--trace-operator',
            '--no-shortcut',
            '--use-fake-device-for-media-stream',
            '--use-file-for-fake-audio-capture=' + path.join(dir, 'request.wav') + '%noloop',
            '--mute-audio',
          ],
          { env, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] },
        );
        createInterface({ input: app.stdout }).on('line', (line) => {
          if (line.startsWith('OBS ')) events.push(JSON.parse(line.slice(4)));
        });
        app.once('exit', (code) => finish(code ?? 1));
      });
    });
    assert.equal(events[0].index, 0);
    const trace = readFileSync(path.join(dir, 'profile', 'operator.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    if (layout === 'stop') {
      assert.ok(trace.some((e) => e.kind === 'speech-accepted'));
      assert.ok(events.some((e) => e.release));
      assert.deepEqual(
        events.filter((e) => Number.isInteger(e.index)).map((e) => e.index),
        [0],
      );
      assert.ok(!trace.some((e) => ['submitted', 'dispatch', 'audio'].includes(e.kind)));
      return;
    }
    const bound = trace.filter((e) => e.kind === 'bound');
    assert.ok(bound.length && bound.every((e) => e.live && e.owner === 'freefall.brain.loop'));
    const submission = trace.find((e) => e.kind === 'submitted');
    const fixture = events.find((e) => e.handle);
    assert.equal(submission.pid, fixture.pid);
    assert.equal(Number(submission.target), fixture.handle);
    assert.ok(
      trace.some(
        (e) =>
          e.kind === 'decision' && e.model === require('../models.json').artifacts[1].name && e.tokens > 0,
      ),
    );
    assert.ok(!trace.some((e) => e.kind === 'geometry'), 'Offscreen target received an overlay');
    assert.equal(trace.filter((e) => e.kind === 'submitted').length, 1);
    assert.equal(trace.filter((e) => e.kind === 'dispatch').length, redirect ? 2 : 1);
    assert.deepEqual(
      events.filter((e) => Number.isInteger(e.index)).map((e) => e.index),
      redirect ? [0, 1, 2] : [0, 1],
    );
    if (layout === 'lost') {
      assert.ok(events.some((e) => e.work === 'Task unknown' && !e.card));
      return;
    }
    const end = events.find((e) => e.card);
    if (layout === 'mute') {
      const effect = events.find((e) => e.index === 1);
      const dispatch = trace.find((e) => e.kind === 'dispatch');
      assert.ok(dispatch.at <= end.mutedAt && end.mutedAt < effect.at);
      assert.ok(end.release && end.status === 'Muted' && end.samples === 0);
      assert.equal(end.copied, effect.body);
      assert.equal(end.card, effect.body);
      assert.equal(trace.filter((e) => e.kind === 'answer').length, 1);
      assert.ok(!trace.some((e) => ['synthesizing', 'audio'].includes(e.kind)));
      return;
    }
    const speechEnd = end.turns[redirect ? 1 : 0].end;
    assert.ok(end.release);
    const answers = trace.filter((e) => e.kind === 'answer');
    assert.equal(answers.length, 1);
    const transcribe = (file) =>
      execFileSync(
        path.resolve('artifacts/runtime/Scripts/python.exe'),
        [
          '-c',
          "from freefall.audio.local_speech import Model; import sys, pathlib; print(Model('whisper:small').transcribe(pathlib.Path(sys.argv[1]).read_bytes(), int(sys.argv[2])))",
          path.join(dir, file),
          String(end.rate),
        ],
        {
          windowsHide: true,
          encoding: 'utf8',
          timeout: 45000,
          env: {
            ...process.env,
            PYTHONPATH: path.resolve('artifacts/freefall/src'),
            FREEFALL_MODELS_DIR: path.resolve('artifacts/models'),
          },
        },
      );
    const output = readFileSync(path.join(dir, 'output.pcm'));
    const offset = end.blocks.filter((b) => !b.finding).at(-1)?.end || 0;
    writeFileSync(path.join(dir, 'finding.pcm'), output.subarray(offset * 2));
    const replaying = process.env.VBN_REPLAY === '1';
    const original = replaying ? trace.filter((e) => e.call === answers[0].call) : trace;
    const audio = original.filter((e) => e.kind === 'audio' && e.task === answers[0].task);
    assert.equal(audio.filter((e) => e.final).length, 1);
    assert.deepEqual(
      audio.map((e) => e.part),
      audio.map((_, i) => i),
    );
    assert.ok(audio.every((e) => e.revision === answers[0].revision && e.at >= answers[0].at));
    if (question) {
      const spoken = trace.find((e) => e.kind === 'dialogue-audio');
      assert.ok(spoken && spoken.at < events.find((e) => e.index === 1).at);
      assert.ok(end.first < events.find((e) => e.index === 1).at);
    }
    if (redirect) {
      const steer = trace.find((e) => e.kind === 'steer');
      const pending = events.find((e) => e.index === 1);
      assert.ok(steer.at > pending.started && steer.at < pending.at);
      assert.equal(answers[0].revision, 1);
      assert.equal(answers[0].task, steer.task);
      const settle = trace.findIndex((e) => e.kind === 'settled');
      const fresh = trace.findIndex((e) => e.kind === 'observed' && e.revision === 1);
      assert.ok(
        settle > trace.indexOf(steer) &&
          fresh > settle &&
          fresh < trace.findIndex((e) => e.kind === 'dispatch' && e.revision === 1),
      );
    }
    assert.ok(trace.some((e) => e.kind === 'readback' && e.match && e.revision === answers[0].revision));
    events.push({
      speechEnd,
      firstEffect: events.filter((e) => Number.isInteger(e.index)).at(-1).at - speechEnd,
      verified: answers[0].at - speechEnd,
      firstAudio: end.first - speechEnd,
      answerAudio: end.finding - speechEnd,
    });
    assert.ok(end.finding >= answers[0].at);
    assert.equal(end.card, events.find((e) => e.index === (redirect ? 2 : 1)).body);
    assert.equal(end.copied, end.card);
    assert.ok(end.voiced > 1000);
    const transcript = transcribe('output.pcm').trim();
    const finding = offset ? transcribe('finding.pcm').trim() : transcript;
    let early;
    if (question) {
      const boundary = events.find((e) => e.index === 1).at;
      const last = end.blocks.filter((b) => b.at < boundary).at(-1);
      assert.ok(last);
      writeFileSync(
        path.join(dir, 'early.pcm'),
        readFileSync(path.join(dir, 'output.pcm')).subarray(0, last.end * 2),
      );
      early = transcribe('early.pcm').trim();
    }
    delete end.blocks;
    events.push({ transcript, early, finding });
    const evidence = require('./evidence.cjs');
    evidence.validate(layout, events, original);
    if (replaying) {
      const replay = trace.filter((e) => e.kind === 'audio' && e.call !== answers[0].call);
      assert.ok(replay[0]?.call);
      assert.ok(
        replay.every(
          (e, i) =>
            e.call === replay[0].call &&
            e.task === answers[0].task &&
            e.revision === answers[0].revision &&
            e.part === i,
        ),
      );
      assert.equal(replay.filter((e) => e.final).length, 1);
      const replayed = transcribe('replay.pcm').trim();
      assert.equal(evidence.normalize(replayed), evidence.normalize(end.card));
      events.at(-1).replayed = replayed;
      return;
    }
    writeFileSync(path.join(dir, 'observer.json'), JSON.stringify(events, null, 2));
    evidence.complete(dir);
    return { dir, card: end.copied };
  } finally {
    app?.kill();
    target.kill();
    writeFileSync(path.join(dir, 'observer.json'), JSON.stringify(events, null, 2));
    console.log(
      dir,
      events.map(({ blocks, ...event }) => event),
    );
  }
}
async function main() {
  if (process.argv[2]) return trial(process.argv[2]);
  const first = await trial('tabs'),
    second = await trial('list');
  const facts = [first, second].flatMap(({ card }) => [
    card.match(/\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/)?.[0],
    card.match(/^\w+/)?.[0],
  ]);
  const file = path.join(first.dir, '40.json');
  writeFileSync(
    file,
    JSON.stringify(
      {
        mode: 'offscreen',
        revision,
        runId: path.basename(first.dir),
        sources: [first.dir, second.dir],
        observed: { facts },
      },
      null,
      2,
    ),
  );
  console.log('Projection', file);
}
module.exports = { trial, revision };
if (require.main === module) main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
