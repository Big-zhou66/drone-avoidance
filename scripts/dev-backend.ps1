$root = Split-Path -Parent $PSScriptRoot
Set-Location (Join-Path $root 'backend')
Write-Output 'Starting FastAPI on http://127.0.0.1:8000 ...'
& (Join-Path $PWD '.venv\Scripts\python.exe') -m uvicorn app.main:app --reload --port 8000