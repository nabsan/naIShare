param(
  [string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
)

$ErrorActionPreference = "Stop"

$logsDir = Join-Path $ProjectRoot "data\logs"
$runtimeDir = Join-Path $ProjectRoot "data\runtime"
$lockFile = Join-Path $runtimeDir "ingest.lock"
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$logFile = Join-Path $logsDir "ingest-$timestamp.log"

New-Item -ItemType Directory -Force -Path $logsDir | Out-Null
New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null

if (Test-Path $lockFile) {
  $lockAgeMinutes = ((Get-Date) - (Get-Item $lockFile).LastWriteTime).TotalMinutes
  $message = "[{0}] ingest skipped: lock file exists at {1} (age: {2:N1} min)" -f (Get-Date -Format s), $lockFile, $lockAgeMinutes
  $message | Tee-Object -FilePath $logFile -Append
  exit 0
}

New-Item -ItemType File -Path $lockFile -Force | Out-Null

try {
  Set-Location $ProjectRoot

  "[{0}] ingest start" -f (Get-Date -Format s) | Tee-Object -FilePath $logFile -Append
  "[{0}] project root: {1}" -f (Get-Date -Format s), $ProjectRoot | Tee-Object -FilePath $logFile -Append

  & npm.cmd run ingest 2>&1 | Tee-Object -FilePath $logFile -Append
  $exitCode = $LASTEXITCODE

  "[{0}] ingest finish: exitCode={1}" -f (Get-Date -Format s), $exitCode | Tee-Object -FilePath $logFile -Append

  if ($exitCode -ne 0) {
    exit $exitCode
  }
} finally {
  Remove-Item -LiteralPath $lockFile -Force -ErrorAction SilentlyContinue
}
