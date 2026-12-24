# Installs the full version silently, runs the small update over it, then removes the app,
# and checks the files after each step. Used by the GitHub workflow on a clean Windows.
$ErrorActionPreference = "Stop"
$Out = "build\release"
$Dir = "$env:RUNNER_TEMP\LittleSoundTest"
function Run($exe, $list) {
  $p = Start-Process $exe -ArgumentList $list -PassThru -Wait
  if ($p.ExitCode -ne 0) { throw "$exe $list ended with $($p.ExitCode)" }
}
function Need($path) { if (-not (Test-Path "$Dir\$path")) { throw "missing after this step: $path" } }

$full = Get-ChildItem "$Out\*setup.exe" | Select-Object -First 1
$small = Get-ChildItem "$Out\*update.exe" | Select-Object -First 1
Write-Host ("full {0:N0} MB, update {1:N0} MB" -f ($full.Length / 1MB), ($small.Length / 1MB))

Run $full.FullName @("/S", "/D=$Dir")
$models = (Get-ChildItem "$Dir\models" -Recurse -File).Count
Need "little-sound.exe"; Need "engine\littlesound-engine.exe"; Need "ffmpeg\ffmpeg.exe"; Need "models\pack.txt"
$size = (Get-ChildItem $Dir -Recurse -File | Measure-Object Length -Sum).Sum
Write-Host ("installed: {0:N0} MB, {1} model files" -f ($size / 1MB), $models)

Set-Content "$Dir\engine\old-file.txt" "left over from an older engine"
Run $small.FullName @("/S", "/UPDATE", "/D=$Dir")
if ((Get-ChildItem "$Dir\models" -Recurse -File).Count -ne $models) { throw "the update changed the models" }
if (Test-Path "$Dir\engine\old-file.txt") { throw "old engine files stayed" }
Need "little-sound.exe"; Need "engine\littlesound-engine.exe"; Need "ffmpeg\ffmpeg.exe"
Write-Host "updated: models and FFmpeg stayed, engine replaced"

# the uninstaller copies itself away and returns at once, so give it time
Start-Process "$Dir\uninstall.exe" -ArgumentList "/S" -Wait
for ($i = 0; $i -lt 60 -and (Test-Path "$Dir\models"); $i++) { Start-Sleep 1 }
Start-Sleep 3
$left = @(Get-ChildItem $Dir -Recurse -File -ErrorAction SilentlyContinue)
if ($left.Count) { $left | Select-Object -First 10 | ForEach-Object { Write-Host $_.FullName }; throw "$($left.Count) files left after removing the app" }
Write-Host "removed: nothing left"
