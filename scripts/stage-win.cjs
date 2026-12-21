'use strict';
// Private acceptance builds only. Never include profiles, test inputs or build logs.
const fs = require('node:fs'),
  path = require('node:path');
const { execFileSync } = require('node:child_process');
const manifest = require('../models.json');
const root = path.resolve(__dirname, '..');
process.chdir(root);
const run = (exe, args) => execFileSync(exe, args, { windowsHide: true, encoding: 'utf8' }).trim();
if (
  run('git', ['-C', 'artifacts/freefall', 'rev-parse', 'HEAD']) !== manifest.freefall.revision ||
  run('git', ['-C', 'artifacts/freefall', 'status', '--porcelain'])
)
  throw Error('Freefall pin mismatch');
const home = run('artifacts/runtime/Scripts/python.exe', ['-c', 'import sys; print(sys.base_prefix)']);
execFileSync('artifacts/runtime/Scripts/python.exe', ['-B', 'worker/verify_models.py'], {
  windowsHide: true,
  env: {
    ...process.env,
    PYTHONPATH: path.resolve('artifacts/freefall/src'),
    FREEFALL_MODELS_DIR: path.resolve('artifacts/models'),
    PYTHONNOUSERSITE: '1',
  },
});
const runtimeVersion = run('artifacts/runtime/Scripts/python.exe', [
  '-B', '-c', 'import onnxruntime; print(onnxruntime.__version__)',
]);
if (!fs.readFileSync('worker/requirements-win.txt', 'utf8').split(/\r?\n/).includes('onnxruntime==' + runtimeVersion))
  throw Error('Stale voice runtime. Run npm run setup:win before packaging.');
const dest = fs.mkdtempSync(path.resolve('artifacts', 'stage-'));
async function stage() {
  const revision =
    run('git', ['rev-parse', 'HEAD']) + (run('git', ['status', '--porcelain']) ? '-dirty' : '');
  fs.writeFileSync(
    path.join(dest, 'build.json'),
    JSON.stringify({ revision, freefall: manifest.freefall.revision, runtimeVersion }),
  );
  function copy(from, to) {
    fs.cpSync(from, path.join(dest, to), {
      recursive: true,
      filter: (name) =>
        path.resolve(name) !== path.join(home, 'Lib', 'site-packages') &&
        !['__pycache__', '.git', 'pip', 'test', 'tests'].includes(path.basename(name)) &&
        !/\.(pyc|pyo|log|wav|jsonl)$/.test(name),
    });
  }
  for (const name of [
    'python.exe',
    'python3.dll',
    'python312.dll',
    'vcruntime140.dll',
    'vcruntime140_1.dll',
    'Lib',
    'DLLs',
    'LICENSE.txt',
  ]) {
    copy(path.join(home, name), 'runtime/' + name);
  }
  copy('artifacts/runtime/Lib/site-packages', 'runtime/Lib/site-packages');
  copy('artifacts/freefall/src/freefall', 'freefall/src/freefall');
  copy('artifacts/freefall/LICENSE', 'freefall/LICENSE');
  for (const name of [...Object.keys(manifest.artifacts[2].files), 'whisper-small-quantized']) {
    copy('artifacts/models/' + name, 'models/' + name);
  }
  const builder = require('electron-builder');
  const config = {
    ...require('../package.json').build,
    extraResources: [
      { from: dest, to: 'artifacts' },
      { from: 'worker', to: 'worker', filter: ['*.py', 'requirements-win.txt'] },
      { from: 'models.json', to: 'models.json' },
    ],
  };
  await builder.build({
    targets: builder.Platform.WINDOWS.createTarget(['dir'], builder.Arch.x64),
    config,
    publish: 'never',
  });
}
stage()
  .finally(() => fs.rmSync(dest, { recursive: true, force: true, maxRetries: 3 }))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
