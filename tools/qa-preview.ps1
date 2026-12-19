param(
    [Parameter(Mandatory)][string]$Manifest,
    [ValidateSet('normal','detail','preserve')][string]$Mode='normal',
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$job = Get-Content -LiteralPath $Manifest -Raw -Encoding UTF8 | ConvertFrom-Json
$limit = @{normal=384;detail=640;preserve=[int]::MaxValue}[$Mode]
$tiles = @()
$items = @()
$seen = @{}
$sha = [Security.Cryptography.SHA256]::Create()
try {
    foreach ($frame in $job.frames) {
        $source = [Drawing.Bitmap]::new([string]$frame.path)
        try {
            $raw = @($source.Width,$source.Height)
            $b = $frame.box
            if ($null -eq $b) {
                $rect = [Drawing.Rectangle]::new(0,0,$source.Width,$source.Height)
            } else {
                # Existing Studio layout from qa-view. Refuse other layouts.
                if ($source.Width -ne 1543 -or $source.Height -ne 1020 -or
                    "$( $b[4] )x$( $b[5] )" -notin @("1236x583","1237x585")) { throw 'Viewport mismatch' }
                $rect = [Drawing.Rectangle]::new(($b[0]+3),($b[1]+197),($b[2]-$b[0]),($b[3]-$b[1]))
            }
            $tile = $source.Clone($rect,[Drawing.Imaging.PixelFormat]::Format24bppRgb)
        } finally { $source.Dispose() }
        $stream = [IO.MemoryStream]::new()
        try {
            $tile.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
            $hash = [BitConverter]::ToString($sha.ComputeHash($stream.ToArray())).Replace('-','')
            $bytes = $stream.Length
        } finally { $stream.Dispose() }
        $h = [Math]::Min([int]$limit,$tile.Height)
        $w = [Math]::Max(1,[int][Math]::Round($tile.Width*$h/$tile.Height))
        $key = "$hash-$w-$h"
        $state = if ($seen.ContainsKey($key)) { 'duplicate' }
                 elseif (!$Force -and $key -in $job.accepted) { 'accepted' }
                 else { 'generated' }
        $items += @{view=$frame.view;raw=$raw;rawBytes=(Get-Item -LiteralPath $frame.path).Length
                    crop=@($tile.Width,$tile.Height);cropBytes=$bytes;size=@($w,$h);key=$key;state=$state}
        $seen[$key] = $true
        if ($state -ne 'generated') { $tile.Dispose(); continue }
        $tiles += @{image=$tile;w=$w;h=$h}
    }
    $width = 0
    $height = 0
    $length = 0
    if ($tiles.Count) {
        foreach ($t in $tiles) { $width += $t.w; $height = [Math]::Max($height,$t.h) }
        $sheet = [Drawing.Bitmap]::new([int]$width,[int]$height)
        try {
            $canvas = [Drawing.Graphics]::FromImage($sheet)
            try {
                $canvas.InterpolationMode = 'HighQualityBicubic'
                $x = 0
                foreach ($t in $tiles) {
                    if ($t.h -eq $t.image.Height) { $canvas.DrawImageUnscaled($t.image,$x,0) }
                    else { $canvas.DrawImage($t.image,[int]$x,0,[int]$t.w,[int]$t.h) }
                    $x += $t.w
                }
            } finally { $canvas.Dispose() }
            $path = [IO.Path]::ChangeExtension($Manifest,'png')
            $sheet.Save($path,[Drawing.Imaging.ImageFormat]::Png)
            $length = (Get-Item -LiteralPath $path).Length
        } finally { $sheet.Dispose() }
    }
    @{images=$items;previewSize=@($width,$height);previewBytes=$length} |
        ConvertTo-Json -Depth 6 -Compress
} finally {
    foreach ($t in $tiles) { $t.image.Dispose() }
    $sha.Dispose()
}
