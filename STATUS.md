# Windows development evidence

**Partial.** Windows x64 now has a local voice and navigation path. The bundle uses the original bubble. The public CI build is still a shell preview. Neither Mac runtime nor any release is accepted. Intel remains an independent release gate.

## What runs

The companion opens a single Chromium microphone stream after call activation. Local Freefall speech recognition produces a final transcript. Freefall's SQLite TaskStore allocates and activates goals, retains corrections and records dispatch before the native operation. A private process runs the upstream Brain loop with a pinned local model, dry run disabled and a live executor. Its provider receives the whole goal and the current accessibility table. It can choose the next observed destination and return a literal finding. No fixture names or answers are embedded in the worker.

The Windows adapter addresses an exact HWND, PID, process creation time and UIA path. The upstream client examined for this integration used a topmost application binding. That could select another document. The adapter uses SelectionItem instead of global pointer input. A second UIA query must find the same selected control and stable, newly visible unique text. The verifier confirms that text was observed. It cannot prove arbitrary semantic relevance or delivery. The model does not have a renderer IPC channel.

A correction invalidates the old generation, cancels interruptible work, waits for any pending native operation to settle and starts a new Brain run on the same goal with fresh evidence. An independent spoken question can be answered during that wait. Ambiguous navigation, unavailable evidence or a missing model cannot produce verified status. An interrupted database item is logged as unknown and closed on restart without automatic replay. Resumption and post-crash reconciliation are incomplete.

## Observations and limitations

The baseline failed to act in either fixture. A steering trial selected both views twice, so the adapter now remembers visited controls within a revision. Another trial turned a factual question into a second desktop task. A later close-during-transcription trial changed the target after call termination. The overlap and stop probes guard those failures. The UIA tests reject duplicate labels, stale selections and actions outside named navigation groups.

An intermediate private installation on Windows build 26200 completed the two-app, steering, concurrent question, combined and lost-window probes. The combined test delayed native settlement deliberately. The captured audio contained the answer to a general question followed by the revised discussion's two facts. The two separate warm calls observed the following times in milliseconds from the last detected speech block.

| Fixture | Selection / content event | Confirmed text | First finding audio |
|---|---:|---:|---:|
| WPF tabs | 2331 | 2672 | 5049 |
| Windows Forms list | 1914 | 2236 | 4629 |

A second Windows installation at `a0d3259` passed all eight offscreen scenarios. The archive SHA-256 was `8EEDBB4161E9C7F2062055005535C5B902CA3C2B3F452E21126E008D6C1221DD`. These are the two ordinary warm calls from that run, also in milliseconds.

| Fixture | Selection / content event | Confirmed text | First finding audio |
|---|---:|---:|---:|
| WPF tabs | 4034 | 4267 | 6390 |
| Windows Forms list | 3131 | 3400 | 5759 |

The WPF call took 1720 ms to produce a transcript, then reached the first planner decision at 1950 ms. The selection took another 2084 ms. Audio began 2123 ms after verification. On Windows Forms, speech synthesis and playback startup took 2359 ms after verification. The observer recorded speech in the browser's output graph, before OS mute.

On the same build, separate runs exercised a correction during selection, a concurrent question, both in one call, dropped playback, closing during transcription and losing the target after dispatch. The delayed runs intentionally held selection for 11 to 19 seconds. The lost target produced an unknown outcome with no card. Closing prevented submission and released the microphone. The stricter observer was also replayed against the sealed recordings. It rejects an observation that predates selection, a missing planner identity, a decision from another model, zero generated tokens and premature findings during the unrelated reply.

These single samples used Whisper small quantized, Qwen3-VL 4B Instruct and Kokoro af_heart. They carry no metered API cost. Hardware and energy costs were not measured. No 20-pair performance or quality comparison is available.

Independent observations come from disposable targets, virtual microphone input, a second transcription process using the same recognizer model and a tap before muted OS output. The observer records the requested clipboard write in memory. No real recipient, desktop document, physical speaker, hotkey owner or existing media session participates. This is installed **offscreen** evidence. It establishes neither clean-account acceptance nor audible hardware delivery. The production guide is wired to observed geometry with display, visibility and expiry guards. Visible multi-monitor behavior and focus preservation remain unverified.

## Open gates

See [all 56 checks](VERIFICATION.md). The current evidence excludes general desktop and browser operation, delivery, controlled selection edits, long dictation, user memory, provider switching, permission onboarding, complete diagnostic capture, physical input and output, clean automated provisioning and macOS. Dependency and binary redistribution review remains open. Keep builds private until those gates are addressed.

### Review controls

![Synthetic conversation result in the Windows bubble after steering](docs/combined-call.png)

This 540 × 400 development capture is from the combined probe. The second spoken question was answered before the original native operation settled. The copied result shows the revised discussion. Capture uses the application window only. The final package needs independent confirmation after any changes.

The observer also checks the selected-view event precedes readback, compares speech after verification to the card, and transcribes the pre-settlement segment separately. A dropped playback start tests the local PCM watchdog. Dropping the upstream speech request remains a separate case. Call IDs, model decisions and observations are checked at the host boundary. Mute preserves the existing call binding.

Development dependency audit still reports 12 moderate findings and one high finding in the build tree. The production npm audit reported no findings. Python, binaries and model redistribution remain separate gates.
