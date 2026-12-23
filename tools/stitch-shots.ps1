# Crops <Tag>-01..10.png to the game view (the area that differs between shots) and tiles them 2x5 into <Tag>.png.
param([string]$Dir, [string[]]$Tags, [int]$Cell = 900)
Add-Type -AssemblyName System.Drawing
foreach ($tag in $Tags) {
  $im = 1..10 | ForEach-Object { New-Object System.Drawing.Bitmap (Join-Path (Resolve-Path $Dir) ('{0}-{1:d2}.png' -f $tag, $_)) }
  $x0 = 99999; $y0 = 99999; $x1 = 0; $y1 = 0
  for ($y = 0; $y -lt $im[0].Height; $y += 4) { for ($x = 0; $x -lt $im[0].Width; $x += 4) {
    $c = $im[0].GetPixel($x, $y).ToArgb()
    if ($c -ne $im[3].GetPixel($x, $y).ToArgb() -and $c -ne $im[7].GetPixel($x, $y).ToArgb()) {
      if ($x -lt $x0) { $x0 = $x }; if ($x -gt $x1) { $x1 = $x }; if ($y -lt $y0) { $y0 = $y }; if ($y -gt $y1) { $y1 = $y } } } }
  $w = $x1 - $x0 + 4; $h = $y1 - $y0 + 4; $ch = [int]($Cell * $h / $w)
  $o = New-Object System.Drawing.Bitmap (2 * $Cell), (5 * $ch)
  $g = [System.Drawing.Graphics]::FromImage($o); $g.InterpolationMode = 'HighQualityBicubic'
  for ($i = 0; $i -lt 10; $i++) {
    $to = New-Object System.Drawing.Rectangle (($i % 2) * $Cell), ([math]::Floor($i / 2) * $ch), $Cell, $ch
    $g.DrawImage($im[$i], $to, $x0, $y0, $w, $h, 'Pixel')
  }
  $g.Dispose(); $o.Save((Join-Path (Resolve-Path $Dir) "$tag.png")); "$tag crop $x0,$y0 ${w}x$h of $($im[0].Width)x$($im[0].Height) -> $($o.Width)x$($o.Height)"
  $o.Dispose(); $im | ForEach-Object { $_.Dispose() }
}
