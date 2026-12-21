$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
node scripts/stage-win.cjs
if($LASTEXITCODE){throw 'Staging failed'}
# Generate portable checked bytecode from this build's own sources. Do this
# after packaging because the builder strips Python caches.
$resources=Join-Path $PWD 'dist/win-unpacked/resources'
& "$resources/artifacts/runtime/python.exe" -I -B -m compileall -q -j 2 --invalidation-mode checked-hash -s $resources -p resources "$resources/artifacts/runtime/Lib" "$resources/artifacts/freefall/src" "$resources/worker"
if($LASTEXITCODE){throw 'Python precompilation failed'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=Join-Path "$PWD/dist" ("local-"+[guid]::NewGuid().ToString('N')+'.zip')
[IO.Compression.ZipFile]::CreateFromDirectory("$PWD/dist/win-unpacked",$archive,[IO.Compression.CompressionLevel]::Fastest,$false)
$hash=(Get-FileHash -LiteralPath $archive).Hash
$exe=& "$PSScriptRoot/install-win.ps1" -Archive $archive -Sha256 $hash
$installed=Split-Path $exe
$entry=@{archive=$archive;sha256=$hash;executable=$exe;files=@{};revision=(Get-Content -Raw -LiteralPath "$installed/resources/artifacts/build.json" | ConvertFrom-Json).revision}
foreach($name in @('Voice Bubble Next Preview.exe','resources/app.asar','resources/models.json',
                    'resources/worker/companion.py','resources/worker/operator_loop.py','resources/worker/windows_target.py',
                    'resources/worker/verify_models.py','resources/worker/requirements-win.txt',
                    'resources/artifacts/runtime/Lib/asyncio/__pycache__/__init__.cpython-312.pyc',
                    'resources/artifacts/freefall/src/freefall/audio/__pycache__/local_speech.cpython-312.pyc',
                    'resources/artifacts/runtime/Lib/site-packages/onnxruntime/capi/onnxruntime.dll',
                    'resources/artifacts/runtime/Lib/site-packages/onnxruntime/capi/onnxruntime_pybind11_state.pyd',
                    'resources/artifacts/build.json','resources/artifacts/freefall/src/freefall/brain/loop.py')){
  $digest=(Get-FileHash -LiteralPath (Join-Path $installed $name)).Hash
  if($digest -ne (Get-FileHash -LiteralPath (Join-Path "$PWD/dist/win-unpacked" $name)).Hash){throw "Install mismatch $name"}
  $entry.files[$name]=$digest
}
$entry | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath artifacts/installed.json -Encoding UTF8
Write-Output "Installed private candidate $exe"
