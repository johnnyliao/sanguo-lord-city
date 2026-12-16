<#
  anim-check 畫面擷取（Windows + ffmpeg）

  still ：擷取 Roblox Studio 視窗一張圖（殘影圖）        -> <OutDir>\<Name>\ghost.png
  record：錄影後拼成帶格數的連續格圖                     -> <OutDir>\<Name>\rec.mp4, sheet.png

  範例：
    powershell -ExecutionPolicy Bypass -File capture.ps1 -Mode still  -Name SpearThrust
    powershell -ExecutionPolicy Bypass -File capture.ps1 -Mode record -Name SpearThrust -Seconds 3 -Tiles 24
    （畫面含 Studio 側邊面板時，用 -Crop "w:h:x:y" 只留下 viewport）
#>
param(
    [ValidateSet("still", "record")][string]$Mode = "still",
    [string]$OutDir = "anim-check-out",
    [string]$Name = "anim",
    [double]$Seconds = 4,
    [int]$Tiles = 24,
    [int]$Cols = 6,
    [int]$Width = 1600,
    [string]$Crop = "",
    [switch]$FullScreen
)

$ErrorActionPreference = "Stop"
$inv = [Globalization.CultureInfo]::InvariantCulture

$ffmpeg = (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source
if (-not $ffmpeg -and (Test-Path "$env:USERPROFILE\Documentsfmpeg.exe")) { $ffmpeg = "$env:USERPROFILE\Documentsfmpeg.exe" }
if (-not $ffmpeg) {
    throw "找不到 ffmpeg，請先執行：winget install ffmpeg（裝完要重開終端機）"
}

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class AnimCheckWin {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@
[AnimCheckWin]::SetProcessDPIAware() | Out-Null

$grab = @("-f", "gdigrab", "-draw_mouse", "0")
if ($Mode -eq "record") { $grab += @("-framerate", "30") }

if ($FullScreen) {
    $grab += @("-i", "desktop")
} else {
    $proc = Get-Process RobloxStudioBeta -ErrorAction SilentlyContinue |
        Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if (-not $proc) { throw "找不到 Roblox Studio 視窗（RobloxStudioBeta）" }
    $h = $proc.MainWindowHandle
    if ([AnimCheckWin]::IsIconic($h)) { [AnimCheckWin]::ShowWindow($h, 9) | Out-Null }
    [AnimCheckWin]::SetForegroundWindow($h) | Out-Null
    Start-Sleep -Milliseconds 500

    $r = New-Object AnimCheckWin+RECT
    [AnimCheckWin]::GetWindowRect($h, [ref]$r) | Out-Null
    $x = [Math]::Max(0, $r.Left)
    $y = [Math]::Max(0, $r.Top)
    $w = $r.Right - $x; $w -= $w % 2
    $hh = $r.Bottom - $y; $hh -= $hh % 2
    $grab += @("-offset_x", $x, "-offset_y", $y, "-video_size", "${w}x${hh}", "-i", "desktop")
}

$pre = if ($Crop) { "crop=$Crop," } else { "" }
$dir = Join-Path $OutDir $Name
New-Item -ItemType Directory -Force -Path $dir | Out-Null

if ($Mode -eq "still") {
    $out = Join-Path $dir "ghost.png"
    & $ffmpeg -hide_banner -loglevel error -y @grab -frames:v 1 -vf "${pre}scale=${Width}:-2" $out
    if ($LASTEXITCODE -ne 0) { throw "ffmpeg 擷取失敗" }
    Write-Output $out
    exit 0
}

# record
$rec = Join-Path $dir "rec.mp4"
$sec = $Seconds.ToString("0.###", $inv)
& $ffmpeg -hide_banner -loglevel error -y @grab -t $sec -c:v libx264 -preset veryfast -pix_fmt yuv420p $rec
if ($LASTEXITCODE -ne 0) { throw "ffmpeg 錄影失敗" }

$rows = [Math]::Ceiling($Tiles / $Cols)
$fps = ($Tiles / $Seconds).ToString("0.####", $inv)
$tileW = [Math]::Floor($Width / $Cols); $tileW -= $tileW % 2
$sheet = Join-Path $dir "sheet.png"
& $ffmpeg -hide_banner -loglevel error -y -i $rec -vf "${pre}fps=${fps},scale=${tileW}:-2,tile=${Cols}x${rows}" -frames:v 1 $sheet
if ($LASTEXITCODE -ne 0) { throw "ffmpeg 拼圖失敗" }
Write-Output $rec
Write-Output $sheet
