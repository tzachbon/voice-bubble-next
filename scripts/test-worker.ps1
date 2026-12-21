$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$env:PYTHONPATH="$PWD/artifacts/freefall/src;$PWD/worker"
& artifacts/runtime/Scripts/python.exe -B test/worker_test.py
exit $LASTEXITCODE
