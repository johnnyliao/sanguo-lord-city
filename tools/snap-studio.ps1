param(
    [string]$OutDir = (Join-Path $PSScriptRoot '..\scratch-shots'),
    [string]$Name,
    [switch]$WindowOnly, [switch]$Front
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential)]
public struct NativeRect { public int Left; public int Top; public int Right; public int Bottom; }

public static class NativeWin {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out NativeRect rect);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out NativeRect rect, int size);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdc, uint flags);
    [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@

# Physical-pixel coordinates: must run before any rect is read.
try {
    [void][NativeWin]::SetProcessDpiAwarenessContext([IntPtr]::new(-4))
} catch {
    [void][NativeWin]::SetProcessDPIAware()
}

function Get-WindowBounds([IntPtr]$hwnd) {
    $rect = New-Object NativeRect
    $size = [System.Runtime.InteropServices.Marshal]::SizeOf([type][NativeRect])
    $hr = [NativeWin]::DwmGetWindowAttribute($hwnd, 9, [ref]$rect, $size)   # DWMWA_EXTENDED_FRAME_BOUNDS
    if ($hr -ne 0) {
        $rect = New-Object NativeRect
        if (-not [NativeWin]::GetWindowRect($hwnd, [ref]$rect)) { return $null }
    }
    return $rect
}

if (-not $Name) { $Name = Get-Date -Format 'yyyyMMdd-HHmmss' }

$procs = @(Get-Process -Name 'RobloxStudioBeta' -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle.ToInt64() -ne 0 })
if ($procs.Count -eq 0) {
    [Console]::Error.WriteLine('ERROR: Roblox Studio (RobloxStudioBeta) is not running or has no main window.')
    exit 1
}

# Choose the largest visible main window; hidden ones only as a fallback.
$hwnd = [IntPtr]::Zero
$bestScore = [long]::MinValue
foreach ($p in $procs) {
    $h = $p.MainWindowHandle
    $b = Get-WindowBounds $h
    if ($null -eq $b) { continue }
    $area = [long]($b.Right - $b.Left) * [long]($b.Bottom - $b.Top)
    if ([NativeWin]::IsWindowVisible($h)) { $score = $area } else { $score = $area - 1000000000 }
    if ($score -gt $bestScore) { $bestScore = $score; $hwnd = $h }
}
if ($hwnd.ToInt64() -eq 0) {
    [Console]::Error.WriteLine('ERROR: could not read any Roblox Studio window rectangle.')
    exit 1
}

$usePrint = $false
if ($Front) {
    [void][NativeWin]::ShowWindow($hwnd, 9)   # SW_RESTORE
    # Windows may refuse SetForegroundWindow; a synthetic ALT press lifts the foreground lock. Verify before capturing,
    # because a screen copy of a covered window silently captures whatever is on top.
    for ($try = 0; $try -lt 5 -and [NativeWin]::GetForegroundWindow() -ne $hwnd; $try++) {
        [NativeWin]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
        [NativeWin]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
        [void][NativeWin]::SetForegroundWindow($hwnd)
        Start-Sleep -Milliseconds 250
    }
    Start-Sleep -Milliseconds 400
    if ([NativeWin]::GetForegroundWindow() -ne $hwnd) {
        # The user is working in another window: do not fight for focus, ask Studio to paint itself instead.
        $usePrint = $true
    }
} elseif ([NativeWin]::IsIconic($hwnd)) {
    [Console]::Error.WriteLine('ERROR: Roblox Studio window is minimized. Re-run with -Front to restore it.')
    exit 1
}
if (-not $Front -and [NativeWin]::GetForegroundWindow() -ne $hwnd) { $usePrint = $true }

$rect = Get-WindowBounds $hwnd
$x = $rect.Left
$y = $rect.Top
$w = $rect.Right - $rect.Left
$h = $rect.Bottom - $rect.Top
if ($w -le 0 -or $h -le 0) {
    [Console]::Error.WriteLine("ERROR: invalid window size ${w}x${h}.")
    exit 1
}

if (-not (Test-Path -LiteralPath $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}
$outPath = Join-Path $OutDir ($Name + '.png')

if ($WindowOnly -or $usePrint) {
    # PrintWindow renders the whole window (GetWindowRect, including the invisible resize border); crop to the DWM bounds.
    $outer = New-Object NativeRect
    [void][NativeWin]::GetWindowRect($hwnd, [ref]$outer)
    $ow = $outer.Right - $outer.Left
    $oh = $outer.Bottom - $outer.Top
    $full = New-Object System.Drawing.Bitmap $ow, $oh
    $fg = [System.Drawing.Graphics]::FromImage($full)
    $hdc = $fg.GetHdc()
    $ok = [NativeWin]::PrintWindow($hwnd, $hdc, 2)   # PW_RENDERFULLCONTENT: includes DirectX content
    $fg.ReleaseHdc($hdc)
    $fg.Dispose()
    if (-not $ok) { $full.Dispose(); [Console]::Error.WriteLine('ERROR: PrintWindow failed.'); exit 1 }
    $bmp = $full.Clone((New-Object System.Drawing.Rectangle ($x - $outer.Left), ($y - $outer.Top), $w, $h), $full.PixelFormat)
    $full.Dispose()
    # A covered DirectX surface can come back black: refuse to save a blank frame.
    $lit = 0
    for ($sy = 0; $sy -lt 10; $sy++) { for ($sx = 0; $sx -lt 10; $sx++) {
        $c = $bmp.GetPixel([int](($sx + 0.5) * $w / 10), [int](($sy + 0.5) * $h / 10))
        if (($c.R + $c.G + $c.B) -gt 30) { $lit++ }
    } }
    if ($lit -lt 10) { $bmp.Dispose(); [Console]::Error.WriteLine('ERROR: PrintWindow returned a blank frame.'); exit 1 }
    try { $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $bmp.Dispose() }
} else {
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
        $g.CopyFromScreen($x, $y, 0, 0, $bmp.Size)
        $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $g.Dispose()
        $bmp.Dispose()
    }
}

$fullPath = (Resolve-Path -LiteralPath $outPath).Path
Write-Output ("Saved: {0}  ({1}x{2})" -f $fullPath, $w, $h)
exit 0
