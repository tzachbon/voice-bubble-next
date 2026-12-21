# Developer setup, requires Git, uv and an installed local Ollama.
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$spec=Get-Content -Raw models.json | ConvertFrom-Json
$pin=$spec.freefall.revision
New-Item -ItemType Directory -Force artifacts/models | Out-Null
if(!(Test-Path artifacts/freefall)){
  git clone --no-checkout --filter=blob:none https://github.com/walidboulanouar/freefall.git artifacts/freefall
  if($LASTEXITCODE){throw 'Freefall clone failed'}
  git -C artifacts/freefall checkout --detach $pin
}
if((git -C artifacts/freefall rev-parse HEAD) -ne $pin -or (git -C artifacts/freefall status --porcelain)){
  throw 'Expected a clean, pinned Freefall checkout'
}
if(!(Test-Path artifacts/runtime)){
  uv venv --python 3.12.13 artifacts/runtime
  if($LASTEXITCODE){throw 'Python setup failed'}
}
$python='artifacts/runtime/Scripts/python.exe'
uv pip sync --python $python --only-binary :all: worker/requirements-win.txt
if($LASTEXITCODE){throw 'Runtime setup failed'}
$env:FREEFALL_MODELS_DIR="$PWD/artifacts/models"
$env:PYTHONPATH="$PWD/artifacts/freefall/src"
& $python -B -c "from freefall.audio.local_speech import install; install('whisper:small',copies=[])"
if($LASTEXITCODE){throw 'Speech model verification failed'}
$voice=$spec.artifacts[2]
foreach($file in $voice.files.PSObject.Properties){
  $dest=Join-Path $env:FREEFALL_MODELS_DIR $file.Name
  if(!(Test-Path -LiteralPath $dest)){
    curl.exe -fsSL ($voice.source+$file.Name) -o "$dest.part"
    if($LASTEXITCODE -or (Get-FileHash "$dest.part").Hash -ne $file.Value){throw 'Voice model download failed verification'}
    Move-Item -LiteralPath "$dest.part" -Destination $dest
  }
  if((Get-FileHash $dest).Hash -ne $file.Value){throw 'Voice model verification failed'}
}
$port=if($env:VBN_PORT){[int]$env:VBN_PORT}else{11434}
$models=(Invoke-RestMethod "http://127.0.0.1:$port/api/tags").models
if(!($models | Where-Object {$_.name -eq $spec.artifacts[1].name -and $_.digest -eq $spec.artifacts[1].sha256})){
  throw 'Install the pinned qwen3-vl:4b-instruct model in your local Ollama instance first.'
}
& $python -B worker/verify_models.py
if($LASTEXITCODE){throw 'Local model verification failed'}
& $python -B -c "import freefall.brain.loop, uiautomation, kokoro_onnx; print('Windows operator imports OK')"
if($LASTEXITCODE){throw 'Operator import failed'}
