# Memory watchdog for the multiplayer siege QA. Every 2 s it reads FreeVirtualMemory; below 3 GB it stops only
# RobloxStudioBeta processes that were not in the baseline (started after the test began). Stop it by its pid file.
param([string]$Baseline = "", [string]$Log = "", [string]$PidFile = "", [int]$MaxMinutes = 90)
$base = @{}
foreach ($p in ($Baseline -split ",")) { if ($p -match "^\d+$") { $base[[int]$p] = $true } }
Set-Content -Path $PidFile -Value $PID
$deadline = (Get-Date).AddMinutes($MaxMinutes)
Add-Content -Path $Log -Value ("{0} start pid={1} baseline={2}" -f (Get-Date -Format s), $PID, $Baseline)
while ((Get-Date) -lt $deadline) {
  $free = (Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory
  if ($free -lt 3145728) {
    foreach ($pr in (Get-Process RobloxStudioBeta -ErrorAction SilentlyContinue)) {
      if (-not $base.ContainsKey($pr.Id)) {
        Stop-Process -Id $pr.Id -Force -ErrorAction SilentlyContinue
        Add-Content -Path $Log -Value ("{0} LOW free={1}KB killed new RobloxStudioBeta pid={2}" -f (Get-Date -Format s), $free, $pr.Id)
      }
    }
  }
  Start-Sleep -Seconds 2
}
Add-Content -Path $Log -Value ("{0} timeout exit" -f (Get-Date -Format s))
