# Image helper of qa-storm-stills.py and qa-storm-pose4. shot: one capture of the Studio game view to -Out (PNG).
# burst: captures of the game view for -Seconds, saved as <unix ms>.bmp in -Dir (the ready file is written first).
# crop: cuts the game view out of snap-studio captures, in place. sheet: labelled grid from a "label|path" list,
# each cell the middle -Width pixels of its picture.
# shot and burst ask Studio to paint its own window (PrintWindow flag 2), so the picture can only show Studio, never
# whatever window is on top. A blank paint is retried, then the call fails.
param([string]$Mode, [string]$List, [string]$Dir, [string]$Out, [double]$Seconds = 3.5, [int]$Cols = 3, [int]$Width = 1237)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$view = New-Object System.Drawing.Rectangle 4,196,1237,452
if ($Mode -eq 'crop') {
    foreach ($p in Get-Content -LiteralPath $List -Encoding UTF8) {
        $src = New-Object System.Drawing.Bitmap $p
        if ($src.Width -eq $view.Width -and $src.Height -eq $view.Height) { $src.Dispose(); continue }
        $c = $src.Clone($view, $src.PixelFormat)
        $src.Dispose()
        $c.Save($p, [System.Drawing.Imaging.ImageFormat]::Png)
        $c.Dispose()
    }
} elseif ($Mode -eq 'shot' -or $Mode -eq 'burst') {
    Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public struct R { public int L; public int T; public int Rt; public int B; }
public static class W {
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out R r, int s);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
}
"@
    [void][W]::SetProcessDpiAwarenessContext([IntPtr]::new(-4))
    # The largest main window of Studio (the editor, not a dialog).
    $hwnd = [IntPtr]::Zero; $best = 0
    foreach ($p in Get-Process -Name RobloxStudioBeta -ErrorAction SilentlyContinue) {
        if ($p.MainWindowHandle.ToInt64() -eq 0) { continue }
        $r = New-Object R
        [void][W]::DwmGetWindowAttribute($p.MainWindowHandle, 9, [ref]$r, 16)
        $a = ($r.Rt - $r.L) * ($r.B - $r.T)
        if ($a -gt $best) { $best = $a; $hwnd = $p.MainWindowHandle }
    }
    if ($hwnd.ToInt64() -eq 0) { throw 'Roblox Studio window not found' }
    # One picture of the game view, or $null when the paint came back blank.
    function Grab {
        $outer = New-Object R; [void][W]::GetWindowRect($hwnd, [ref]$outer)
        $dwm = New-Object R; [void][W]::DwmGetWindowAttribute($hwnd, 9, [ref]$dwm, 16)
        $full = New-Object System.Drawing.Bitmap ($outer.Rt - $outer.L), ($outer.B - $outer.T)
        $g = [System.Drawing.Graphics]::FromImage($full)
        $hdc = $g.GetHdc()
        $ok = [W]::PrintWindow($hwnd, $hdc, 2)
        $g.ReleaseHdc($hdc); $g.Dispose()
        $x = $dwm.L - $outer.L + $view.X; $y = $dwm.T - $outer.T + $view.Y
        $bmp = $full.Clone((New-Object System.Drawing.Rectangle $x, $y, $view.Width, $view.Height), $full.PixelFormat)
        $full.Dispose()
        $lit = 0
        for ($sy = 0; $sy -lt 10; $sy++) { for ($sx = 0; $sx -lt 10; $sx++) {
            $c = $bmp.GetPixel([int](($sx + 0.5) * $view.Width / 10), [int](($sy + 0.5) * $view.Height / 10))
            if (($c.R + $c.G + $c.B) -gt 30) { $lit++ }
        } }
        if (-not $ok -or $lit -lt 10) { $bmp.Dispose(); return $null }
        return $bmp
    }
    if ($Mode -eq 'shot') {
        $bmp = $null
        for ($try = 0; $try -lt 3 -and $null -eq $bmp; $try++) { $bmp = Grab; if ($null -eq $bmp) { Start-Sleep -Milliseconds 300 } }
        if ($null -eq $bmp) { throw 'PrintWindow gave a blank frame 3 times' }
        $bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
        Write-Output "Saved: $Out"
    } else {
        Set-Content -LiteralPath (Join-Path $Dir 'ready') -Value 1
        $n = 0; $blank = 0
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        while ($sw.Elapsed.TotalSeconds -lt $Seconds) {
            $ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            $bmp = Grab
            if ($null -eq $bmp) { $blank++; continue }
            $bmp.Save((Join-Path $Dir "$ms.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp); $bmp.Dispose()
            $n++
        }
        Write-Output "burst frames $n blank $blank"
    }
} else {
    $items = @(Get-Content -LiteralPath $List -Encoding UTF8)
    $h = 452; $lab = 36
    $rows = [math]::Ceiling($items.Count / $Cols)
    $sheet = New-Object System.Drawing.Bitmap ($Width * $Cols), (($h + $lab) * $rows)
    $g = [System.Drawing.Graphics]::FromImage($sheet)
    $g.Clear([System.Drawing.Color]::Black)
    $font = New-Object System.Drawing.Font 'Arial', 22
    for ($i = 0; $i -lt $items.Count; $i++) {
        $label, $p = $items[$i].Split('|')
        $src = New-Object System.Drawing.Bitmap $p
        $x = ($i % $Cols) * $Width; $y = [math]::Floor($i / $Cols) * ($h + $lab)
        $g.DrawString($label, $font, [System.Drawing.Brushes]::White, $x + 8, $y + 2)
        $from = New-Object System.Drawing.Rectangle ([int](($src.Width - $Width) / 2)), 0, $Width, $h
        $to = New-Object System.Drawing.Rectangle $x, ($y + $lab), $Width, $h
        $g.DrawImage($src, $to, $from, [System.Drawing.GraphicsUnit]::Pixel)
        $g.DrawRectangle([System.Drawing.Pens]::White, $x, $y, $Width - 1, $h + $lab - 1)
        $src.Dispose()
    }
    $g.Dispose()
    $sheet.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
    $sheet.Dispose()
}
