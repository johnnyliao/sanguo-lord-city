# Same sheet as qa-siege-sheet.py, for a machine without Pillow.
Add-Type -AssemblyName System.Drawing
$d = Join-Path $PSScriptRoot '..\scratch-shots'
function magenta($c) { $c.R -gt 230 -and $c.G -lt 40 -and $c.B -gt 230 }
$m = [System.Drawing.Bitmap]::FromFile("$d\siege-mark.png")
$cx = 0; $cy = [int]($m.Height / 2)
for ($x = 0; $x -lt $m.Width; $x++) { if (magenta $m.GetPixel($x, $cy)) { $cx = $x; break } }
$x1 = $cx; while ($x1 + 1 -lt $m.Width -and (magenta $m.GetPixel($x1 + 1, $cy))) { $x1++ }
$y0 = $cy; while ($y0 -gt 0 -and (magenta $m.GetPixel($cx, $y0 - 1))) { $y0-- }
$y1 = $cy; while ($y1 + 1 -lt $m.Height -and (magenta $m.GetPixel($cx, $y1 + 1))) { $y1++ }
$m.Dispose()
$box = New-Object System.Drawing.Rectangle $cx, $y0, ($x1 - $cx + 1), ($y1 - $y0 + 1)
$names = 'prompt fight swing down clear carry phone' -split ' '
$W = 900; $H = [int]($box.Height * $W / $box.Width)
$sheet = New-Object System.Drawing.Bitmap ($W * 2), (($H + 34) * 4)
$g = [System.Drawing.Graphics]::FromImage($sheet)
$g.Clear([System.Drawing.Color]::FromArgb(24, 24, 24))
$g.InterpolationMode = 'HighQualityBicubic'
$font = New-Object System.Drawing.Font 'Arial', 18
for ($i = 0; $i -lt $names.Count; $i++) {
    $im = [System.Drawing.Image]::FromFile("$d\siege-$($names[$i]).png")
    $src = if ($names[$i] -eq 'phone') { New-Object System.Drawing.Rectangle 0, 0, $im.Width, $im.Height } else { $box }
    $k = [Math]::Min($W / $src.Width, $H / $src.Height)
    $tw = [int]($src.Width * $k); $th = [int]($src.Height * $k)
    $x = ($i % 2) * $W; $y = [Math]::Floor($i / 2) * ($H + 34)
    $dst = New-Object System.Drawing.Rectangle ($x + [int](($W - $tw) / 2)), ($y + 34), $tw, $th
    $g.DrawImage($im, $dst, $src, [System.Drawing.GraphicsUnit]::Pixel)
    $g.DrawString("siege-$($names[$i])", $font, [System.Drawing.Brushes]::Khaki, ($x + 10), ($y + 4))
    $im.Dispose()
}
$g.Dispose()
$sheet.Save("$d\siege-overview.png", [System.Drawing.Imaging.ImageFormat]::Png)
"box $box sheet $($sheet.Width)x$($sheet.Height)"
