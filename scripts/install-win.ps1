# Install an immutable, private Windows test build without registering a login item,
# replacing an existing installation, or taking ownership of shortcuts.
param([Parameter(Mandatory)][string]$Archive,[Parameter(Mandatory)][string]$Sha256)
$ErrorActionPreference='Stop'
$archivePath=(Resolve-Path -LiteralPath $Archive).Path
if($Sha256 -notmatch '^[a-fA-F0-9]{64}$' -or (Get-FileHash -LiteralPath $archivePath).Hash -ne $Sha256){
  throw 'Unexpected package digest'
}
$base=Join-Path $env:LOCALAPPDATA 'Programs/Voice Bubble Next Preview'
$destination=Join-Path $base ($Sha256.Substring(0,16)+'-'+[guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $destination | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::ExtractToDirectory($archivePath,$destination)
$exe=Join-Path $destination 'Voice Bubble Next Preview.exe'
if(!(Test-Path -LiteralPath $exe -PathType Leaf)){throw 'Invalid installation layout'}
$exe
