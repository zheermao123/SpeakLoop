# scripts/start-all.ps1 —— SpeakLoop 语音双服务启动器（无窗口）
# 用法：由 Electron 桌面端自动调用，或手动运行以启动语音双服务
param([switch]$Silent, [string]$PidsFile)
$ErrorActionPreference = "Continue"
$root = if ($env:SPEAKLOOP_REPO_ROOT) { $env:SPEAKLOOP_REPO_ROOT } else { Split-Path $PSScriptRoot -Parent }
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$actionLog = Join-Path $logDir "start-all.log"
function Log($m) {
  Add-Content -Path $actionLog -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $m)
}
Log ("start-all invoked (Silent=$Silent)")

# Record service PIDs so the Electron main process can stop them by PID on quit.
if (-not $PidsFile) {
  $PidsFile = if ($env:APPDATA) { Join-Path $env:APPDATA "SpeakLoop\pids.json" } else { Join-Path $logDir "pids.json" }
}
$recordedPids = $null
if (Test-Path $PidsFile) {
  try {
    $recordedPids = Get-Content -Path $PidsFile -Raw | ConvertFrom-Json
  } catch {
    $recordedPids = $null
  }
}
$startedPids = @{}

function Test-Url($u) {
  try { return (Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { return $false }
}

$asrPy = "E:\miniconda3\envs\speakloop-asr\python.exe"
$ttsPy = "E:\miniconda3\envs\speakloop-tts\python.exe"
$ocrPy = "E:\miniconda3\envs\speakloop-ocr\python.exe"
$serverDir = Join-Path $root "ai-server"

if (-not (Test-Url "http://127.0.0.1:8100/health")) {
  Log "starting asr-server"
  $env:AI_ROLE = "asr"
  $asrProc = Start-Process -FilePath $asrPy `
    -ArgumentList "-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", "8100" `
    -WorkingDirectory $serverDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $logDir "asr.log") `
    -RedirectStandardError (Join-Path $logDir "asr.err")
  if ($asrProc) { $startedPids["asr"] = $asrProc.Id }
}

if (-not (Test-Url "http://127.0.0.1:8101/health")) {
  Log "starting tts-server"
  $env:AI_ROLE = "tts"
  $ttsProc = Start-Process -FilePath $ttsPy `
    -ArgumentList "-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", "8101" `
    -WorkingDirectory $serverDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $logDir "tts.log") `
    -RedirectStandardError (Join-Path $logDir "tts.err")
  if ($ttsProc) { $startedPids["tts"] = $ttsProc.Id }
}

if ((Test-Path $ocrPy) -and -not (Test-Url "http://127.0.0.1:8102/health")) {
  Log "starting ocr-server"
  $env:AI_ROLE = "ocr"
  $ocrProc = Start-Process -FilePath $ocrPy `
    -ArgumentList "-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", "8102" `
    -WorkingDirectory $serverDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $logDir "ocr.log") `
    -RedirectStandardError (Join-Path $logDir "ocr.err")
  if ($ocrProc) { $startedPids["ocr"] = $ocrProc.Id }
}

# Merge the PIDs started in this run into the recorded store; keep PIDs of services
# that were already healthy and therefore not started.
$pidStore = @{}
if ($recordedPids -is [System.Management.Automation.PSCustomObject]) {
  foreach ($prop in $recordedPids.PSObject.Properties) {
    if ($prop.Name) { $pidStore[$prop.Name] = $prop.Value }
  }
}
foreach ($svc in $startedPids.Keys) { $pidStore[$svc] = $startedPids[$svc] }
try {
  New-Item -ItemType Directory -Path (Split-Path $PidsFile -Parent) -Force | Out-Null
  [System.IO.File]::WriteAllText($PidsFile, ($pidStore | ConvertTo-Json))
  $pidsSummary = ($pidStore.Keys | ForEach-Object { "{0}={1}" -f $_, $pidStore[$_] }) -join ", "
  Log ("pids recorded: {0} ({1})" -f $PidsFile, $pidsSummary)
} catch {
  Log ("failed to write pids file: {0}" -f $_.Exception.Message)
}

$voiceDeadline = (Get-Date).AddSeconds(90)
do {
  Start-Sleep -Seconds 2
  $asrUp = Test-Url "http://127.0.0.1:8100/health"
  $ttsUp = Test-Url "http://127.0.0.1:8101/health"
} until (($asrUp -and $ttsUp) -or (Get-Date) -gt $voiceDeadline)

# Fire-and-forget warmups: never block the launcher on model loading (GPU may be busy with other apps).
foreach ($u in @("http://127.0.0.1:8100/warmup", "http://127.0.0.1:8101/warmup", "http://127.0.0.1:8102/warmup")) {
  Start-Process -FilePath "powershell" `
    -ArgumentList "-NoProfile", "-Command", "try { Invoke-WebRequest -Uri $u -Method POST -UseBasicParsing -TimeoutSec 120 | Out-Null } catch {}" `
    -WindowStyle Hidden
}
