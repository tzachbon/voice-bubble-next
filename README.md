# Voice Bubble Next

Early, incomplete successor. **This is a local renderer and activity-projection preview, not a working voice operator.** It cannot hear speech, execute goals or operate your desktop. The selected original bubble styling and orb source are included under owner-authorized MIT terms, with third-party notices preserved.

## Run

Node 24+, `npm ci`, `npm test`, `npm run test:ui`, `npm start`.

The UI test uses an isolated temporary profile and an invisible Electron window. It exercises the actual renderer with synthetic operator and observer events. Screenshots and observations go to ignored `artifacts/`. They are not native operator, microphone, model or voice proof.

## Implemented

- Task histories stay separate. Duplicate and stale events are discarded.
- The display retains at most 100 tasks and 100 history entries per task. Old terminal tasks are evicted first. A fully active 100-task display rejects new entries until space exists. The future transport must surface that refusal.
- Steering immediately invalidates the displayed revision. Cancelled in-flight actions remain uncertain.
- The operator cannot set verified status. A separate observation call binds the current action, target and revision to readback.
- Display geometry handles per-display scale and negative origins. Hidden/obscured targets have no guide. Marks expire and clear on steering, cancellation or permission opt-out.
- Settings replay is non-destructive. Features default enabled, permission readiness starts untested. No permission is silently granted.

The native overlay is not wired. The renderer deliberately does not draw desktop coordinates inside its own window. The exported projection is not an authentication boundary and must remain inside the host. A future worker transport must never expose `observe` to the model or renderer.

## Remaining release gates

Freefall-owned durable tasks and steering, generic native adapters and independent observer, local model installation and voice, actual permission probes, full bubble controls, debug retention, installer acceptance and both Mac architectures remain incomplete. No contract row is claimed passed from the checker examples or these synthetic tests.

See [STATUS.md](STATUS.md) for upstream findings and current evidence. No legacy installation, private profile, private asset or live service is modified by this project.
