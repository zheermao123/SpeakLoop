# ai-server/setup-ocr-env.ps1 - create conda env "speakloop-ocr" and install OCR deps (run once)
param([string]$CondaRoot = "E:\miniconda3")
$ErrorActionPreference = "Stop"
$condaExe = Join-Path $CondaRoot "Scripts\conda.exe"
if (-not (Test-Path $condaExe)) { throw "conda not found at $condaExe" }
$py = Join-Path $CondaRoot "envs\speakloop-ocr\python.exe"
if (-not (Test-Path $py)) {
  & $condaExe create -y -n speakloop-ocr python=3.12
  if ($LASTEXITCODE -ne 0) { throw "conda create failed" }
}
& $py -m pip install -r (Join-Path $PSScriptRoot "requirements-ocr.txt")
if ($LASTEXITCODE -ne 0) { throw "pip install failed" }
Write-Host "speakloop-ocr ready: $py"
