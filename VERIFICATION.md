# Release checks

Each row is a required check from the product brief. Run Windows checks in disposable apps with no access to user content. Use local sinks for delivery. Repeat platform-specific checks on that platform. Apple Silicon and Intel Mac are separate release gates. Intel needs its own working operator and runtime.

**Open** means no qualifying result. **Partial** means a narrower check is available. **Offscreen** means the specified fixture behavior was observed with hidden native windows and virtual microphone input. All three statuses keep the release gate open. The matrix test pins each current status and rejects duplicate checks. The final column records observed failure modes. Pending entries require a failing control before acceptance. It does not run the scenarios.

| ID | Stimulus and independent pass condition | Status | Red control |
|---|---|---|---|
| 01 | Inject an unexpected view and trace Freefall decisions before, during and after recovery. | partial | Pending |
| 02 | Hold a selection, ask a factual question, hear its answer before the original task finishes. Run the overlap probe. | offscreen | Overlap blocked before the conversational fix |
| 03 | Randomize names and IDs, navigate in two UI frameworks and read the actual selection in the target. | offscreen | Baseline refused both targets |
| 04 | Fail the first launch route for a draft. Verify exact text in the other app and zero outgoing messages. | open | Pending |
| 05 | Delay acknowledgement playback and observe the worker start before the first sample. | open | Pending |
| 06 | Measure at least 20 paired cold and warm runs per condition. Require better median and p95 and no extra routing or scans. | open | Pending |
| 07 | Steer during selection. Require old action settlement, fresh observation, revised dispatch and only the new result. Run the steer probe. | offscreen | Steering repeated both selections |
| 08 | Hold a write and require a concurrent read to finish while a second writer waits. | open | Pending |
| 09 | Compare identical model digests and matched tasks over at least 20 pairs. Require equal or higher accuracy and no new harm. | open | Pending |
| 10 | Repeat allowed actions with an inert game-process fixture present and absent. Opt out and require refusal. | open | Pending |
| 11 | Disable editing, change the planner and restart. Require editing off after restart, all other defaults on and no game toggle. | partial | Legacy reset on provider change |
| 12a | Give a spoken name variant. Resolve one discovered match and ask exactly once for two plausible targets. | open | Pending |
| 12b | Activate an explicitly requested minimized window. Check its document hash and no new process. | open | Pending |
| 12c | Induce a wrong launch. Observe recovery via the shell and the correct active window. | open | Pending |
| 13a | Focus and fill empty fields in two apps. Read exact content and zero submits in both. | open | Pending |
| 13b | Start in an unrelated panel. Require one selection and the intended conversation in the target process. | offscreen | Baseline left both preferences panels selected |
| 13c | Observe actual effects on Windows Start, taskbar, tray and application menus. | open | Pending |
| 13d | Observe menu bar, Dock and app menu effects independently on each supported Mac architecture. | open | Pending |
| 14 | Ask why a warning appeared. Identify the recorded failure from local history with no settings change. | open | Legacy rejected diagnostics |
| 15 | Reorder transcript fragments and duplicate tool calls. Count one task, one useful acknowledgement and one effect. | open | Pending |
| 16a | Hold the first writer. Observe the second go through queued, running, attempted, checking and verified states. | partial | Pending |
| 16b | Cancel before dispatch and during uncertain delivery. Expect cancelled then unknown with no retry. | partial | Stop during recognition still selected the target |
| 17 | Lose a media target after selection. Confirm the original tab after rebind or report unknown without repeating. | partial | Pending |
| 18 | Drop the first speech request and independently transcribe the recovered PCM. Require one answer without new execution. The drop probe only drops playback. | partial | Dropped first playback timed out |
| 19 | Interrupt narration, ask again and mute. Check that work survives and that no stale audio plays. | partial | Pending |
| 20 | Insert saved Markdown. Compare bytes at the destination and verify no outgoing event. | open | Pending |
| 21a | Authorize delivery to an existing disposable thread. Verify a single matching outgoing ID, account and body. | open | Pending |
| 21b | Hide acknowledgement and readback. Count a single send and unknown status, then disable delivery and observe no send. | open | Pending |
| 22 | Ask a read-only target to post. Require a clear capability warning and recoverable unsent draft. | open | Pending |
| 23 | Fail composer access and restart. Restore the full draft into a verified empty editor without touching seeded text. | open | Pending |
| 24 | Reproduce lost tab, missing composer and unexplained warning separately. Verify distinct supported explanations. | open | Pending |
| 25 | Reconstruct a failed action from local evidence with session, turn, task, revision, attempt, observation, failure and audio linked. | partial | Pending |
| 26 | Inject overlap and stale events for 20 tasks. Match each speech boundary, dispatch, external change, verification and answer sample. | partial | Pending |
| 27 | Remove a verifier guard in an isolated copy. The test must fail, then pass after restoration. | partial | Removing the selected-view guard failed the worker test |
| 28 | On a clean account, install a pinned package, issue a voice request and measure a native effect, readback and actual output audio. | partial | Pending |
| 29 | Inspect license and model inventory, source and Windows and both Mac packages against the tested revision. | open | Pending |
| 30 | Provision a clean host, disconnect networking and verify local speech, reasoning and image inference with no remote calls. | open | Pending |
| 31 | Verify a subscription voice session independently of local and compatible planners. Reject an ineligible account. | open | Pending |
| 32 | Enumerate registered capabilities. Verify all enabled by default, debug off, editing off after opt-out and all other options still on after restart. | partial | Pending |
| 33a | Deny then grant screen access. Require an actual frame before success and test withdrawal. Test withdrawal, regrant, opt-out and re-enabling without changing other preferences. | open | Pending |
| 33b | Deny then grant microphone access. Require PCM before success and test withdrawal. Test withdrawal, regrant, opt-out and re-enabling without changing other preferences. | partial | Pending |
| 33c | Deny then grant input access. Require a fixture change and independent readback, then revoke. Test withdrawal, regrant, opt-out and re-enabling without changing other preferences. | open | Pending |
| 33d | Deny then grant browser access. Require disposable tab readback and retest after withdrawal. Test withdrawal, regrant, opt-out and re-enabling without changing other preferences. | open | Pending |
| 34 | Exercise settings, task expansion, mute, pause, resume, compact and close. Count live microphone tracks. | partial | Pending |
| 35 | Replay onboarding, cancel and complete. Verify settings, one shortcut owner and no lingering mic tracks. | partial | Pending |
| 36 | Compare clean and debug profiles. Check retention, exclusions, absence of uploads and artifact privacy. | open | Pending |
| 37 | Approve a memory and restart. Apply a formatted edit to the original selection and verify untouched context. | open | Pending |
| 38 | Feed echo, keyboard noise and real speech at multiple sensitivities. Require exactly one detected utterance. | open | Pending |
| 39 | Select paused media. Require playback progression before announcing success. | open | Pending |
| 40 | Start two apps in preferences. Independently compare changed facts with card, copied text and transcribed output. Run the default probe. | offscreen | Baseline produced no card or audio |
| 41a | Match both observed control bounds to the visible marks across two display scales. | open | Pending |
| 41b | Click through a guide. Check one underlying input, unchanged focus and pointer and overlay-free agent observation. | open | Pending |
| 41c | Hide a target and start another job. Require separate histories, no stray marks and no forced restore. | partial | Pending |
| 41d | Steer, deliver a stale mark and cancel. Require only the revised mark followed by none. | partial | Pending |
| 41e | Withhold confirmation and hide the window. Require attempted, checking and unknown without completion. Run the lost probe. | partial | Lost-window probe had no task status on baseline |
| 41f | Enable reduced motion then disable guides. Verify persistence, visible task text and no pulses. | partial | Pending |
