# Implementation status

## Reference checks, 2026-12-20

Handoff source check: 117 files passed. Profile check passed. Archive check confirmed public archived source and tag. Positive controls: 56/56 accepted. Negative controls: 56/56 rejected with expected exit 1. Legacy baseline: exactly 07, 11 and 14 failed. Legacy reference suites: 72/72 passed. These establish reference integrity only.

## Upstream evaluation

Freefall upstream main inspected at `67d375713405aab12cea4bc5eadab121d822af71`. The previously bundled 0.3.0 source was read in place, never modified or copied into this repository. Its `Brain.run` owns planning, dispatch, next observation and verification. Its session exposes `input.text.append`, `run_task`, `task_status`, `stop` and task activation. The inspected session stop marks the current task done. It does not establish the required durable same-goal revision/steer API. A Python wrapper constraining the model to host-picked actions would repeat the legacy defect and is not implemented.

The upstream README states Windows/Linux preview and macOS Apple Silicon only. Intel macOS cannot be claimed supported from this package. The new host's build configuration alone does not establish runtime compatibility.

Design references: https://openskydive.ai/ecosystem/ distinguishes background execution, live steering and guidance. https://github.com/kaanarici/clanker uses a native macOS background driver and a shared visual layer. Neither is evidence of equivalent Windows capability. No code copied from either.

## Product evidence

See `npm test` for event projection regressions and `npm run test:ui` for actual renderer interaction with synthetic task events. No live model inference, native action, output audio, clean install, two-monitor overlay or independent target readback has passed yet. All 56 full product checks remain unaccepted.

## Publication and remaining work

The owner explicitly authorized MIT publication of the selected bar/orb source on 2026-12-20. This resolves the rights hold in the original handoff. Only selected presentation sources were imported. Server code and local-only material remain excluded.

19 projection/preference/overlay tests pass. A mutation removing the observation revision check was initially missed, exposing insufficient test isolation. Added a direct mismatched-revision test: the isolated mutation now fails with exit 1 and restored code passes with exit 0. Electron UI tests exercise the settings prototype and original bubble with synthetic events, capture both, and check task history selection and result copying. These are renderer checks, not the requested end-to-end slice.

Dependency audit currently reports 13 development dependency findings (12 moderate, 1 high) in electron-builder's transitive tree. The compatible audit fix did not resolve them. Production dependencies have no reported findings. Packaging is not accepted until build dependency risk is resolved or explicitly evaluated.

No actual voice, native operator, click-through overlay, independent target observer, installed build, or model performance result is claimed. These require substantial implementation, not merely additional testing.

Windows x64 unpacked preview packaging completed with `npm run dist -- --win --dir`. It was not installed or operated. No release was published.
