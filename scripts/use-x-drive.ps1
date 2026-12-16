# Script utilitário para isolar 100% de caches, temporários e binários no Disco X:
$ErrorActionPreference = "Stop"

$SamRoot = "X:\sam"
$env:TEMP = "$SamRoot\.cache\temp"
$env:TMP = "$SamRoot\.cache\temp"
$env:NPM_CONFIG_CACHE = "$SamRoot\.cache\npm"
$env:NPM_CONFIG_TMP = "$SamRoot\.cache\temp"
$env:PNPM_HOME = "$SamRoot\.cache\pnpm"
$env:XDG_CACHE_HOME = "$SamRoot\.cache"
$env:NEXT_TELEMETRY_DISABLED = "1"

if (Test-Path "$SamRoot\.tools\node") {
  $env:PATH = "$SamRoot\.tools\node;$env:PATH"
}

Write-Host "[SAM] Ambiente configurado exclusivamente no Disco X: ($SamRoot)" -ForegroundColor Cyan
