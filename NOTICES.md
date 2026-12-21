# Redistribution inventory v1

Windows foreground capture uses Koffi 3.5.1 (MIT, copyright 2026 Niels Martignène). The package includes its license. Only the host reads window identity at activation.

New source in this repository is MIT. The owner explicitly authorized MIT publication of the selected hosted bubble and orb source on 2026-12-20. No server code, legacy profile, recordings or model weights are included.

Development dependencies: Electron 45.8.2 (MIT, with Chromium and other third-party notices in its distribution), electron-builder 26.18.0 (MIT), esbuild 0.28.2 (MIT). Preserve dependency notices when packaging.

Private Windows test packages include Freefall at the commit in models.json and its license. Upstream license is MIT, copyright 2026 Freefall contributors. Its Python runtime and transitive binary/model licenses require a separate inventory before shipping. Clanker is an MIT macOS design reference only. No code or assets copied.

Selected source: bubble markup and CSS, orb-entry.ts and orb-renderer.ts, from reference revision `0ef9a3009fa061fd05612488a65cdb4c4695b7c4`. See source-provenance.json for exact source digests. The renderer adapter is new and has no old server connections. Geist font is SIL OFL 1.1, copyright 2024 The Geist Project Authors. Its full notice ships as src/geist-license.txt. OGL 1.0.11 declares Unlicense in its published package metadata. The full Unlicense text ships as src/ogl-license.txt. The generated orb.js contains OGL and must ship with that notice.

Private development builds stage the CPython 3.12 runtime and Windows packages pinned in worker/requirements-win.txt, including ONNX Runtime, Kokoro ONNX and an eSpeak NG loader. The release inventory and source obligations for these dependencies are still under review. Models and runtimes stay out of Git and public CI artifacts. The development observer uses playwright-core 1.66.1 (Apache-2.0).
