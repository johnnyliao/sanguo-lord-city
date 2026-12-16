# 一鍵啟動 Roblox 開發：rojo serve（埠 34873）＋ rbxtsc watch，已在跑的就不重開。
$ErrorActionPreference = 'Stop'
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
$root = Join-Path $PSScriptRoot '..' | Resolve-Path

$serveUp = Get-NetTCPConnection -LocalPort 34873 -State Listen -ErrorAction SilentlyContinue
if ($serveUp) {
    Write-Host "[serve] 已在跑（埠 34873），不重開。"
} else {
    Start-Process powershell -WorkingDirectory $root -ArgumentList '-NoExit', '-Command', "`$host.UI.RawUI.WindowTitle='rojo serve (lord-city)'; npm run serve"
    Write-Host "[serve] 已開新視窗。"
}

$watchUp = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'sanguo-lord-city' -and $_.CommandLine -match 'npm-cli\.js.* run watch|rbxtsc.* -w' }
if ($watchUp) {
    Write-Host "[watch] 已在跑，不重開。"
} else {
    Start-Process powershell -WorkingDirectory $root -ArgumentList '-NoExit', '-Command', "`$host.UI.RawUI.WindowTitle='rbxtsc watch (lord-city)'; npm run watch"
    Write-Host "[watch] 已開新視窗。"
}

Write-Host "好了：Studio 開 lord-city.rbxl，切到『編輯模式』→ 外掛程式 → Rojo → Connect（埠 34873）。"
