# Release checks

Each row is a required check from the product brief. Run Windows checks in disposable apps with no access to user content. Use local sinks for delivery. Repeat platform-specific checks on that platform. Apple Silicon and Intel Mac are separate release gates. Intel needs its own working operator and runtime.

**Open** means no qualifying result. **Partial** means a narrower check is available. **Offscreen** means the specified fixture behavior was observed with hidden native windows and virtual microphone input. All three statuses keep the release gate open. The matrix test checks coverage and prevents unsupported promotions. It does not run the scenarios.

| ID | Stimulus and independent pass condition | Status |
|---|---|---|
| 01 | Inject an unexpected view and trace Freefall decisions before, during and after recovery. | partial |
| 02 | Hold a selection, ask a factual question, hear its answer before the original task finishes. Run the overlap probe. | offscreen |
| 03 | Randomize names and IDs, navigate in two UI frameworks and read the actual selection in the target. | offscreen |
| 04 | Fail the first launch route for a draft. Verify exact text in the other app and zero outgoing messages. | open |
| 05 | Delay acknowledgement playback and observe the worker start before the first sample. | open |
| 06 | Measure at least 20 paired cold and warm runs per condition. Require better median and p95 and no extra routing or scans. | open |
| 07 | Steer during selection. Require old action settlement, fresh observation, revised dispatch and only the new result. Run the steer probe. | offscreen |
| 08 | Hold a write and require a concurrent read to finish while a second writer waits. | open |
| 09 | Compare identical model digests and matched tasks over at least 20 pairs. Require equal or higher accuracy and no new harm. | open |
| 10 | Repeat allowed actions with an unrelated foreground process present and absent. Opt out and require refusal. | open |
| 11 | Disable editing, change the planner and restart. Verify other choices survive. | partial |
| 12a | Give a spoken name variant. Resolve one discovered match and ask exactly once for two plausible targets. | open |
| 12b | Activate an explicitly requested minimized window. Check its document hash and no new process. | open |
| 12c | Induce a wrong launch. Observe recovery via the shell and the correct active window. | open |
| 13a | Focus and fill empty fields in two apps. Read exact content and zero submits in both. | open |
| 13b | Start in an unrelated panel. Require one selection and the intended conversation in the target process. | offscreen |
| 13c | Observe actual effects on Windows Start, taskbar, tray and application menus. | open |
| 13d | Observe menu bar, Dock and app menu effects independently on each supported Mac architecture. | open |
| 14 | Ask why a warning appeared. Identify the recorded failure from local history with no settings change. | open |
| 15 | Reorder transcript fragments and duplicate tool calls. Count one task, one useful acknowledgement and one effect. | open |
| 16a | Hold the first writer. Observe the second go through queued, running, attempted, checking and verified states. | partial |
| 16b | Cancel before dispatch and during uncertain delivery. Expect cancelled then unknown with no retry. | partial |
| 17 | Lose a media target after selection. Confirm the original tab after rebind or report unknown without repeating. | partial |
| 18 | Drop speech once and independently transcribe the recovered PCM. Require one answer without new execution. | partial |
| 19 | Interrupt narration, ask again and mute. Check that work survives and that no stale audio plays. | partial |
| 20 | Insert saved Markdown. Compare bytes at the destination and verify no outgoing event. | open |
| 21a | Authorize delivery to an existing disposable thread. Verify a single matching outgoing ID, account and body. | open |
| 21b | Hide acknowledgement and readback. Count a single send and unknown status, then disable delivery and observe no send. | open |
| 22 | Ask a read-only target to post. Require a clear capability warning and recoverable unsent draft. | open |
| 23 | Fail composer access and restart. Restore the full draft into a verified empty editor without touching seeded text. | open |
| 24 | Reproduce lost tab, missing composer and unexplained warning separately. Verify distinct supported explanations. | open |
| 25 | Reconstruct a failed action from local evidence with session, turn, task, revision, attempt, observation, failure and audio linked. | partial |
| 26 | Inject overlap and stale events for 20 tasks. Match each speech boundary, dispatch, external change, verification and answer sample. | partial |
| 27 | Remove a verifier guard in an isolated copy. The test must fail, then pass after restoration. | partial |
| 28 | On a clean account, install a pinned package, issue a voice request and measure a native effect, readback and actual output audio. | partial |
| 29 | Inspect license and model inventory, source and Windows and both Mac packages against the tested revision. | open |
| 30 | Provision a clean host, disconnect networking and verify local speech, reasoning and image inference with no remote calls. | open |
| 31 | Verify a subscription voice session independently of local and compatible planners. Reject an ineligible account. | open |
| 32 | Enumerate registered capabilities. Verify opt-out defaults, debug off and isolated persistence after restart. | partial |
| 33a | Deny then grant screen access. Require an actual frame before success and test withdrawal. | open |
| 33b | Deny then grant microphone access. Require PCM before success and test withdrawal. | partial |
| 33c | Deny then grant input access. Require a fixture change and independent readback, then revoke. | open |
| 33d | Deny then grant browser access. Require disposable tab readback and retest after withdrawal. | open |
| 34 | Exercise settings, task expansion, mute, pause, resume, compact and close. Count live microphone tracks. | partial |
| 35 | Replay onboarding, cancel and complete. Verify settings, one shortcut owner and no lingering mic tracks. | partial |
| 36 | Compare clean and debug profiles. Check retention, exclusions, absence of uploads and artifact privacy. | open |
| 37 | Approve a memory and restart. Apply a formatted edit to the original selection and verify untouched context. | open |
| 38 | Feed echo, keyboard noise and real speech at multiple sensitivities. Require exactly one detected utterance. | open |
| 39 | Select paused media. Require playback progression before announcing success. | open |
| 40 | Start two apps in preferences. Independently compare changed facts with card, copied text and transcribed output. Run the default probe. | offscreen |
| 41a | Match both observed control bounds to the visible marks across two display scales. | open |
| 41b | Click through a guide. Check one underlying input, unchanged focus and pointer and overlay-free agent observation. | open |
| 41c | Hide a target and start another job. Require separate histories, no stray marks and no forced restore. | partial |
| 41d | Steer, deliver a stale mark and cancel. Require only the revised mark followed by none. | partial |
| 41e | Withhold confirmation and hide the window. Require attempted, checking and unknown without completion. Run the lost probe. | partial |
| 41f | Enable reduced motion then disable guides. Verify persistence, visible task text and no pulses. | partial |
