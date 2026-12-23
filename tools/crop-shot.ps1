# Cuts the middle of saved Studio screenshots and enlarges it, so small phone text can be read: <name>.png -> <name>-zoom.png
param([string[]]$Name, [double]$Left = 0.12, [double]$Top = 0.1, [double]$Width = 0.76, [double]$Height = 0.68, [double]$Zoom = 1.6)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$dir = Join-Path $PSScriptRoot '..\scratch-shots'
foreach ($n in ($Name -split ',')) {
    $src = [System.Drawing.Image]::FromFile((Resolve-Path (Join-Path $dir "$n.png")).Path)
    $w = [int]($src.Width * $Width); $h = [int]($src.Height * $Height)
    $out = New-Object System.Drawing.Bitmap ([int]($w * $Zoom)), ([int]($h * $Zoom))
    $g = [System.Drawing.Graphics]::FromImage($out)
    $g.InterpolationMode = 'HighQualityBicubic'
    $from = New-Object System.Drawing.Rectangle ([int]($src.Width * $Left)), ([int]($src.Height * $Top)), $w, $h
    $to = New-Object System.Drawing.Rectangle 0, 0, $out.Width, $out.Height
    $g.DrawImage($src, $to, $from, [System.Drawing.GraphicsUnit]::Pixel)
    $g.Dispose(); $src.Dispose()
    $out.Save((Join-Path $dir "$n-zoom.png"), [System.Drawing.Imaging.ImageFormat]::Png); $out.Dispose()
    Write-Output "$n-zoom.png"
}
