# Image helper of qa-lances.py. find: prints "x y w h" of the game view (the client shows a full-screen magenta gui).
# shot: one capture of that -Rect of the Studio window to -Out. sheet: labelled grid from a "label|path" list.
param([string]$Mode, [string]$List, [string]$Out, [string]$Rect, [int]$Cols = 2)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
if ($Mode -ne 'sheet') {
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
    # A minimized window paints nothing: bring it back without taking the focus.
    Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class Win { [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); }'
    if ([Win]::IsIconic($hwnd)) { [void][Win]::ShowWindow($hwnd, 4); Start-Sleep -Milliseconds 1500 }
    $outer = New-Object R; [void][W]::GetWindowRect($hwnd, [ref]$outer)
    $full = New-Object System.Drawing.Bitmap ($outer.Rt - $outer.L), ($outer.B - $outer.T)
    $g = [System.Drawing.Graphics]::FromImage($full)
    $hdc = $g.GetHdc()
    $ok = [W]::PrintWindow($hwnd, $hdc, 2)
    $g.ReleaseHdc($hdc); $g.Dispose()
    if (-not $ok) { throw 'PrintWindow failed' }
    if ($Mode -eq 'find') {
        function M($x, $y) { $c = $full.GetPixel($x, $y); $c.R -gt 235 -and $c.G -lt 25 -and $c.B -gt 235 }
        $cx = -1
        foreach ($fy in 0.5, 0.4, 0.6, 0.3, 0.7) { foreach ($fx in 0.5, 0.4, 0.6, 0.3, 0.7) {
            $x = [int]($full.Width * $fx); $y = [int]($full.Height * $fy)
            if ($cx -lt 0 -and (M $x $y)) { $cx = $x; $cy = $y }
        } }
        if ($cx -lt 0) {
            $full.Save((Join-Path $env:TEMP 'qa-lances-full.png'), [System.Drawing.Imaging.ImageFormat]::Png)
            $n = 0; $lit = 0
            for ($y = 0; $y -lt $full.Height; $y += 16) { for ($x = 0; $x -lt $full.Width; $x += 16) { if (M $x $y) { $n++ }; $c = $full.GetPixel($x, $y); if ($c.R + $c.G + $c.B -gt 30) { $lit++ } } }
            $p = $full.GetPixel([int]($full.Width / 2), [int]($full.Height / 2))
            throw "no magenta found: window $($full.Width)x$($full.Height) magenta=$n lit=$lit centre=$($p.R),$($p.G),$($p.B)"
        }
        $l = $cx; while ($l -gt 0 -and (M ($l - 1) $cy)) { $l-- }
        $r = $cx; while ($r -lt $full.Width - 1 -and (M ($r + 1) $cy)) { $r++ }
        $t = $cy; while ($t -gt 0 -and (M $cx ($t - 1))) { $t-- }
        $b = $cy; while ($b -lt $full.Height - 1 -and (M $cx ($b + 1))) { $b++ }
        Write-Output "$l $t $($r - $l + 1) $($b - $t + 1)"
    } else {
        $v = $Rect.Split(' ') | ForEach-Object { [int]$_ }
        $bmp = $full.Clone((New-Object System.Drawing.Rectangle $v[0], $v[1], $v[2], $v[3]), $full.PixelFormat)
        $bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
    }
    $full.Dispose()
} else {
    $items = @(Get-Content -LiteralPath $List -Encoding UTF8)
    $first = New-Object System.Drawing.Bitmap $items[0].Split('|')[1]
    $w = [math]::Max(900, $first.Width); $h = [int]($first.Height * $w / $first.Width)
    $first.Dispose()
    $lab = 36
    $rows = [math]::Ceiling($items.Count / $Cols)
    $sheet = New-Object System.Drawing.Bitmap ($w * $Cols), (($h + $lab) * $rows)
    $g = [System.Drawing.Graphics]::FromImage($sheet)
    $g.Clear([System.Drawing.Color]::Black)
    $font = New-Object System.Drawing.Font 'Arial', 22
    for ($i = 0; $i -lt $items.Count; $i++) {
        $label, $p = $items[$i].Split('|')
        $src = New-Object System.Drawing.Bitmap $p
        $x = ($i % $Cols) * $w; $y = [math]::Floor($i / $Cols) * ($h + $lab)
        $g.DrawString($label, $font, [System.Drawing.Brushes]::White, $x + 8, $y + 2)
        $g.DrawImage($src, (New-Object System.Drawing.Rectangle $x, ($y + $lab), $w, $h))
        $g.DrawRectangle([System.Drawing.Pens]::White, $x, $y, $w - 1, $h + $lab - 1)
        $src.Dispose()
    }
    $g.Dispose()
    $sheet.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
    $sheet.Dispose()
}
