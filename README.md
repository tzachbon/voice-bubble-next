# Voice Bubble Next

Windows development preview. Ask about a discussion in an app with accessible navigation, redirect the question while the selection is pending and copy or replay the observed text. The companion uses local speech recognition and synthesis. Freefall runs the decision loop. The original bubble, task circles and orb remain in the app.

The tested path is narrow. It reads one newly visible text label after a selection. It cannot yet verify arbitrary summaries, compose or send messages, edit documents, perform shell actions or interpret pixels. Use disposable windows for testing. A navigation item can have app-defined side effects. Do not use this preview with sensitive content.

## Set up Windows x64

Use Node 24+, Git, uv, PowerShell 7, Windows PowerShell, and a local Ollama instance with the exact model in [models.json](models.json). The setup downloads Freefall, Python dependencies and speech models. It checks the local planner digest and never falls back to a hosted service. The test profile needs several GB of disk space. Setup assumes an existing local inference server on port 11434. Set `VBN_PORT` to use a different loopback port.

```powershell
npm ci
npm run setup:win
npm test
npm run test:worker
npm run test:ui
npm start
```

Focus a disposable app and press Ctrl+Shift+Space. The shortcut captures the foreground window immediately and starts or ends a call. Clicking the orb alone starts a conversation without choosing a desktop target. On Windows, UI Automation must expose a uniquely named tab or list item in an accessible navigation group. The companion binds the window, process and process creation time for the call. It skips passwords, offscreen elements and text entry fields. A change of focus outside the target and bubble prevents selection. Each planner response is checked against the local server's loaded model digest before use. This assumes a trusted local server.

Opening the preview again shows the existing bubble without starting a call. If the shortcut is busy the bubble reports it. Launching loads the local models and leaves the microphone closed. On supported systems the idle worker primes Whisper's encoder with zero input. A real utterance interrupts this optimization. Only final audio enters transcription.

Use the task history to change direction or stop. Mute releases the microphone. **End the call** to stop work. Speak again on a retained result plays it without reopening the microphone after the call. While muted, unmute first or end the call. Settings contains the guides preference and a prototype onboarding flow. Permission readiness and the other access toggles are incomplete.

The application keeps the Freefall database in its local profile. It contains spoken goals, corrections and action history. Debug timing events are opt-in with `--trace-operator`. There is no automatic upload or retention manager. Keep the entire profile private.

## Compare installed voice latency

Before updating a private installation, save a copy of its `artifacts/installed.json` receipt as `artifacts/baseline.json`. Keep that installation. Run setup again after a dependency change, then install the current clean revision. Use only trusted receipts from your own builds.

```powershell
node scripts/compare.cjs artifacts/baseline.json ready 20
node scripts/compare.cjs artifacts/baseline.json startup 20
node scripts/launch-test.cjs
```

Each pair alternates build order and uses one identical prerecorded request in a fresh WPF fixture starting at Settings. Ready waits for the models to load. Startup begins talking as soon as the bubble opens. The local planner service is shared, so startup measures application startup with a running service. Keep the same hardware, local server, model manifest and observer throughout. The command records all attempts under the printed local directory. It reports speech-end offsets in milliseconds. Failed attempts count as infinite latency (null if a percentile lands on a failure). A spoken latency improvement requires at least 20 pairs, complete and correct evidence on both sides, and lower median and 95th percentile time to the spoken finding. Each Settings trial must have two planning requests, one dispatch and three observed frames. The worker also checks the target again just before selection. That makes four native reads. For older baselines without read counters, the report leaves the count unknown. It can report a spoken improvement but exits nonzero because the full read budget is unverified. Check the separate first effect and verification timings for regressions. The observer still requires the native selection, fresh readback, full spoken answer, clipboard result and mic release.

Both modes require faster median and 95th percentile times to first effect, verified result and spoken finding. Startup also requires improvement from process launch to the renderer's ready state. The separate launch test starts the installed preview hidden, intercepts the reveal request and checks that relaunch leaves one worker with the mic idle.

## Run the Windows acceptance probes

```powershell
npm run install:preview
$env:VBN_EXE = (Get-Content -Raw artifacts/installed.json | ConvertFrom-Json).executable
$env:VBN_WARM = '1'
npm run probe
npm run probe -- nested
npm run probe -- steer
npm run probe -- overlap
npm run probe -- combined
npm run probe -- drop
npm run probe -- mute
npm run probe -- lost
npm run probe -- stop
$env:VBN_REPLAY = '1'
try { npm run probe -- tabs } finally { Remove-Item Env:VBN_REPLAY }
```

The mute probe releases capture during a pending selection. It requires the verified card and copy to survive with no synthesis request or output. The replay trial checks the spoken answer again after ending the call, with the microphone closed.

The private installer creates a hashed ZIP and extracts it to a unique per-user directory. It registers no shortcut, service or startup item. To remove it, close the preview and remove only that installation directory. The inference server remains a prerequisite. Public CI packages the preview shell without the private runtime. Do not redistribute the development archive.

The probes create disposable WPF and Windows Forms processes. They start the normal app with an isolated profile, an explicit target window, a prerecorded virtual microphone and no global shortcut. An external observer taps the output before OS mute, transcribes it in another process and checks the native fixture events, copied result, rendered card and microphone release. The test intercepts the clipboard write so existing contents stay intact. It does not test physical speakers, a live microphone, foreground discovery, an OS permission prompt or a clean account. Running without `VBN_EXE` exercises the source checkout. Remove `VBN_WARM` for startup measurements.

Run directories printed by the observer contain synthetic audio, app and trace data. Keep these local. `node scripts/evidence.cjs <run-directory>` derives case projections from completed successful runs. See [verification](VERIFICATION.md) and [status](STATUS.md) for limitations and release gates.
