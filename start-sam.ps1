$ErrorActionPreference = "Stop"
$SamRoot = "X:\sam"
Set-Location $SamRoot

. "$SamRoot\scripts\use-x-drive.ps1"

Write-Host "[SAM] Iniciando aplicação em http://localhost:3000 ..." -ForegroundColor Green
& "$SamRoot\.tools\node\npm.cmd" run dev
