<#
.SYNOPSIS
  Start DepthForge (backend + built frontend on one port).

.EXAMPLE
  .\scripts\start.ps1                 # CPU inference (downloads ~100 MB of weights per model on first use)
  .\scripts\start.ps1 -Mode demo      # no model weights; bundled sample images only
  .\scripts\start.ps1 -Dev            # also run the Vite dev server (hot reload) on :5173
#>
param(
  [ValidateSet("cpu", "cuda", "auto", "demo")] [string]$Mode = "cpu",
  [int]$Port = 8000,
  [switch]$Dev,
  [switch]$NoBrowser,
  [switch]$Rebuild
)
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$Py = Join-Path $Root "backend\.venv\Scripts\python.exe"

function Fail($msg) { Write-Host $msg -ForegroundColor Red; exit 1 }
# Native tools write notices (e.g. pip) to stderr; treat only exit codes as failures.
$ErrorActionPreference = "Continue"

if (-not (Test-Path $Py)) {
  Write-Host "Creating virtual environment (backend\.venv)..." -ForegroundColor Cyan
  python -m venv backend\.venv
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $Py)) { Fail "Could not create a virtual environment. Is Python 3.10+ on PATH?" }
}

# Install whenever the imports fail (fresh venv OR a previously interrupted install).
& $Py -c "import fastapi, uvicorn, trimesh, cv2, PIL, multipart" 2>$null
if ($LASTEXITCODE -ne 0) {
  $req = if ($Mode -eq "demo") { "backend\requirements-demo.txt" } else { "backend\requirements.txt" }
  Write-Host "Installing $req (first run can take several minutes)..." -ForegroundColor Cyan
  & $Py -m pip install --disable-pip-version-check -r $req
  if ($LASTEXITCODE -ne 0) { Fail "pip install failed. Re-run this script to retry, or install manually: backend\.venv\Scripts\python -m pip install -r $req" }
}
if ($Mode -ne "demo") {
  & $Py -c "import torch, transformers" 2>$null
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Installing inference dependencies (torch, transformers)..." -ForegroundColor Cyan
    & $Py -m pip install --disable-pip-version-check -r backend\requirements.txt
    if ($LASTEXITCODE -ne 0) { Fail "Could not install torch/transformers. Use -Mode demo to run without model weights." }
  }
}

if ($Rebuild -or -not (Test-Path "frontend\dist\index.html")) {
  Write-Host "Building frontend..." -ForegroundColor Cyan
  Push-Location frontend
  if (-not (Test-Path node_modules)) { npm install --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "npm install failed (Node 18+ required)." } }
  npm run build
  if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "Frontend build failed." }
  Pop-Location
}

$env:DEPTHFORGE_MODE = $Mode
$env:HF_HUB_DISABLE_SYMLINKS_WARNING = "1"
$url = "http://127.0.0.1:$Port"
Write-Host "DepthForge ($Mode mode) -> $url" -ForegroundColor Green

if ($Dev) {
  Start-Process powershell -ArgumentList "-NoProfile", "-Command", "cd '$Root\frontend'; npm run dev" | Out-Null
  $url = "http://localhost:5173"
}
if (-not $NoBrowser) { Start-Job { Start-Sleep 3; Start-Process $using:url } | Out-Null }
Set-Location "$Root\backend"
& $Py -m uvicorn depthforge.api:app --host 127.0.0.1 --port $Port
