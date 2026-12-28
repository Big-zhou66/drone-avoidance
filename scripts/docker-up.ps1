# Start the project with Docker Compose (MySQL + Redis + API + worker + web).
# Usage:  .\scripts\docker-up.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$dockerExe = 'C:\Program Files\Docker\Docker\resources\bin\docker.exe'
if (-not (Test-Path $dockerExe)) {
    $cmd = Get-Command docker -ErrorAction SilentlyContinue
    if ($cmd) { $dockerExe = $cmd.Source } else {
        Write-Host 'Docker CLI not found. Install Docker Desktop first.' -ForegroundColor Red
        exit 1
    }
}

if (-not (Test-Path (Join-Path $root '.env'))) {
    Copy-Item (Join-Path $root '.env.example') (Join-Path $root '.env')
    Write-Host 'Created .env from .env.example'
}

$desktop = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'
& $dockerExe info *> $null
if ($LASTEXITCODE -ne 0) {
    if (Test-Path $desktop) {
        Write-Host 'Starting Docker Desktop (waiting for the engine, up to 4 min)...'
        Start-Process -FilePath $desktop
    } else {
        Write-Host 'Docker Desktop is not installed at C:\Program Files\Docker\Docker.' -ForegroundColor Red
        exit 1
    }
    $ready = $false
    for ($i = 0; $i -lt 120; $i++) {
        Start-Sleep -Seconds 2
        & $dockerExe info *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    }
    if (-not $ready) {
        Write-Host 'Docker engine is not ready yet. Open Docker Desktop, wait until it says "Engine running", then rerun this script.' -ForegroundColor Yellow
        exit 1
    }
}

Write-Host 'Building and starting containers (first run may take several minutes)...'
& $dockerExe compose up -d --build
if ($LASTEXITCODE -ne 0) {
    Write-Host 'docker compose failed. Run "docker compose logs" to inspect.' -ForegroundColor Red
    exit $LASTEXITCODE
}

& $dockerExe compose ps
Write-Host ''
Write-Host 'Frontend : http://localhost:5173/'
Write-Host 'Console  : http://localhost:5173/console'
Write-Host 'Lab      : http://localhost:5173/lab'
Write-Host 'API docs : http://localhost:8000/docs'
Write-Host 'Health   : http://localhost:8000/api/health'
Write-Host ''
Write-Host 'Logs: docker compose logs -f api web    Stop: .\scripts\docker-down.ps1'