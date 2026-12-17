$root = Split-Path -Parent $PSScriptRoot
Set-Location (Join-Path $root 'frontend')
Write-Output 'Starting Vite on http://127.0.0.1:5173 ...'
& 'C:\Users\zhou.yubing\node\npm.cmd' run dev