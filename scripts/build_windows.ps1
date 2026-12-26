# Builds the 小音 Little Sound installer for Windows (64-bit).
# Needs: Python 3.11 or 3.12, Node.js 20+, Rust (rustup, MSVC toolchain), and the
# "Desktop development with C++" workload from Visual Studio Build Tools.
# Run from the repository root in PowerShell:   .\scripts\build_windows.ps1
# Add -Studio to also bundle the htdemucs model (bigger installer, cleaner split).
param([switch]$Studio)
$ErrorActionPreference = "Stop"
$Root = Resolve-Path "$PSScriptRoot\.."
Set-Location $Root
New-Item -ItemType Directory -Force build\engine, build\models, build\ffmpeg | Out-Null

Write-Host "1/5  Python environment for the engine" -ForegroundColor Magenta
if (-not (Test-Path .venv)) { python -m venv .venv }
& .venv\Scripts\python -m pip install --upgrade pip
& .venv\Scripts\pip install -r engine\requirements.txt pyinstaller
if ($Studio) { & .venv\Scripts\pip install -r engine\requirements-studio.txt torch-directml }

Write-Host "2/5  Models (downloaded once, then bundled)" -ForegroundColor Magenta
if ($Studio) { & .venv\Scripts\python scripts\fetch_models.py --hq --studio } else { & .venv\Scripts\python scripts\fetch_models.py --hq }
if (-not ((Test-Path build\models\demucs\htdemucs_ft_drums.onnx) -and (Test-Path build\models\demucs\htdemucs_ft_bass.onnx) -and (Test-Path build\models\demucs\htdemucs_ft_other.onnx.data) -and (Test-Path build\models\demucs\htdemucs_quick.onnx.data) -and (Test-Path build\models\demucs\htdemucs_6s_gp.onnx.data))) {
  # PyTorch is only needed to convert the Demucs models; it stays out of the app.
  if (-not (Test-Path .venv-export)) { python -m venv .venv-export }
  & .venv-export\Scripts\pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
  & .venv-export\Scripts\pip install demucs onnx onnxruntime
  & .venv-export\Scripts\python scripts\export_demucs_onnx.py --weights build\weights --out build\models\demucs
  if ($LASTEXITCODE -ne 0) { throw "Demucs export failed" }
}

& .venv\Scripts\python scripts\release_files.py pack

Write-Host "3/5  FFmpeg (LGPL, shared DLLs: much smaller than two static .exe files)" -ForegroundColor Magenta
if (-not (Test-Path build\ffmpeg\ffmpeg.exe)) {
  $zip = "$env:TEMP\ffmpeg-lgpl.zip"
  # BtbN replaces its "latest" files daily and they can be missing for a while: ask GitHub for
  # the newest build that has the file, older daily builds included
  $head = @{ "User-Agent" = "LittleSound-build" }
  if ($env:GH_TOKEN) { $head.Authorization = "Bearer $env:GH_TOKEN" }
  for ($i = 1; $i -le 6; $i++) {
    try {
      $found = (Invoke-RestMethod "https://api.github.com/repos/BtbN/FFmpeg-Builds/releases?per_page=10" -Headers $head) |
        ForEach-Object { $_.assets } | Where-Object { $_.name -cmatch '^ffmpeg-(master|N)-.*win64-lgpl-shared\.zip$' } | Select-Object -First 1
      if (-not $found) { throw "no build has the Windows LGPL file" }
      Write-Host "FFmpeg: $($found.name)"
      Invoke-WebRequest $found.browser_download_url -OutFile $zip
      break
    } catch { if ($i -eq 6) { throw }; Write-Host "FFmpeg download failed ($($_.Exception.Message)), retrying in 60 s"; Start-Sleep 60 }
  }
  $tmp = "$env:TEMP\ffmpeg-lgpl"
  if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
  Expand-Archive $zip $tmp
  Get-ChildItem $tmp -Recurse -Include ffmpeg.exe, ffprobe.exe, *.dll | Where-Object { $_.FullName -match '\\bin\\' } | Copy-Item -Destination build\ffmpeg
  Get-ChildItem $tmp -Recurse -Filter LICENSE.txt | Select-Object -First 1 | Copy-Item -Destination build\ffmpeg\LICENSE-ffmpeg.txt
}

Write-Host "4/5  Engine executable" -ForegroundColor Magenta
# the page the tablets open goes inside the engine, which serves it
Push-Location app
npm ci
npm run build:stage
if ($LASTEXITCODE -ne 0) { throw "Building the tablets' page failed" }
Pop-Location
Push-Location engine
& ..\.venv\Scripts\pyinstaller littlesound-engine.spec --noconfirm --distpath ..\build\pyi --workpath ..\build\pyi-work
Pop-Location
Remove-Item -Recurse -Force build\engine
Move-Item build\pyi\engine build\engine

Write-Host "5/5  Desktop app and installer" -ForegroundColor Magenta
Push-Location app
# two installers: the full one, and a small update for PCs that already have the models
$Out = "$Root\build\release"
if (Test-Path $Out) { Remove-Item -Recurse -Force $Out }
New-Item -ItemType Directory -Force $Out | Out-Null
$Nsis = "src-tauri\target\release\bundle\nsis"
npx tauri build
if ($LASTEXITCODE -ne 0) { throw "Building the installer failed" }
$v = (Get-Content src-tauri\tauri.conf.json -Raw | ConvertFrom-Json).version
Move-Item "$Nsis\*_${v}_*.exe" "$Out\LittleSound_${v}_setup.exe"
npx tauri build --config src-tauri\tauri.small.conf.json
if ($LASTEXITCODE -ne 0) { throw "Building the update failed" }
Move-Item "$Nsis\*_${v}_*.exe" "$Out\LittleSound_${v}_update.exe"
Pop-Location
& .venv\Scripts\python scripts\release_files.py latest build\release
if ($LASTEXITCODE -ne 0) { throw "latest.json failed" }
Write-Host "Done. Installers: build\release\" -ForegroundColor Green
