# Stop the Docker Compose stack.
# Usage:  .\scripts\docker-down.ps1           (keep MySQL/Redis volumes)
#         .\scripts\docker-down.ps1 -Volumes  (also delete MySQL/Redis data)
param([switch]$Volumes)

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$dockerExe = 'C:\Program Files\Docker\Docker\resources\bin\docker.exe'
if (-not (Test-Path $dockerExe)) {
    $cmd = Get-Command docker -ErrorAction SilentlyContinue
    if ($cmd) { $dockerExe = $cmd.Source } else { Write-Host 'docker not found' -ForegroundColor Red; exit 1 }
}

if ($Volumes) {
    & $dockerExe compose down -v
} else {
    & $dockerExe compose down
}