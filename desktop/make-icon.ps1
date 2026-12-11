# Draws the Lookout radar logo (same design as public/logo.svg) into desktop\lookout.ico
# with 16/24/32/48/64/128/256 px images, so Windows has a crisp icon at every size.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$out = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'lookout.ico'

function Draw-Logo([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'; $g.Clear([System.Drawing.Color]::Transparent)
    $k = $size / 64.0
    $S = { param($v) [single]($v * $k) }

    # The one Lookout mark (public/logo.svg): a flat green-black tile with a faint cream edge, soft-green radar,
    # the orange signal. Strokes are 3 units of 64, never under 1 px, so the 16 px icon stays crisp.
    $rr = { param($x, $y, $wd, $ht, $rad) $p = New-Object System.Drawing.Drawing2D.GraphicsPath; $d = 2*$rad
        $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x+$wd-$d, $y, $d, $d, 270, 90); $p.AddArc($x+$wd-$d, $y+$ht-$d, $d, $d, 0, 90); $p.AddArc($x, $y+$ht-$d, $d, $d, 90, 90); $p.CloseFigure(); $p }
    $C = { param($a, $hex) [System.Drawing.Color]::FromArgb([int]($a * 255), [Convert]::ToInt32($hex.Substring(0,2),16), [Convert]::ToInt32($hex.Substring(2,2),16), [Convert]::ToInt32($hex.Substring(4,2),16)) }
    $g.FillPath((New-Object System.Drawing.SolidBrush (& $C 1 '18241b')), (& $rr 0 0 $size $size (& $S 15)))
    if ($size -ge 24) { $g.DrawPath((New-Object System.Drawing.Pen (& $C .13 'ece8da'), ([Math]::Max(1, (& $S 2)))), (& $rr (& $S 1) (& $S 1) (& $S 62) (& $S 62) (& $S 14))) }

    $cx = & $S 30; $cy = & $S 34
    $w = [Math]::Max(1, (& $S 3))
    # radar rings
    $g.DrawEllipse((New-Object System.Drawing.Pen (& $C .36 'a6dcae'), $w), $cx-(& $S 19.5), $cy-(& $S 19.5), (& $S 39), (& $S 39))
    $g.DrawEllipse((New-Object System.Drawing.Pen (& $C .6 'a6dcae'), $w), $cx-(& $S 10.5), $cy-(& $S 10.5), (& $S 21), (& $S 21))
    # sweep wedge (from 12 o'clock, 67 degrees clockwise) and its leading edge
    $wedge = New-Object System.Drawing.Drawing2D.GraphicsPath
    $wedge.AddPie($cx-(& $S 19.5), $cy-(& $S 19.5), (& $S 39), (& $S 39), -90, 67)
    $g.FillPath((New-Object System.Drawing.SolidBrush (& $C .3 'a6dcae')), $wedge)
    $edge = New-Object System.Drawing.Pen (& $C 1 'cdeccd'), ([Math]::Max(1.2, (& $S 3.6))); $edge.StartCap = 'Round'; $edge.EndCap = 'Round'
    $g.DrawLine($edge, $cx, $cy, (& $S 47.95), (& $S 26.38))
    $g.FillEllipse((New-Object System.Drawing.SolidBrush (& $C 1 'cdeccd')), $cx-(& $S 4.4), $cy-(& $S 4.4), (& $S 8.8), (& $S 8.8))
    # the signal: a new opening, just detected
    $g.FillEllipse((New-Object System.Drawing.SolidBrush (& $C .3 'ff7a45')), (& $S 35.9), (& $S 10.9), (& $S 17.2), (& $S 17.2))
    $g.FillEllipse((New-Object System.Drawing.SolidBrush (& $C 1 'ff7a45')), (& $S 39.3), (& $S 14.3), (& $S 10.4), (& $S 10.4))
    $g.Dispose()
    return $bmp
}

# 32-bit DIB frame (BITMAPINFOHEADER + bottom-up BGRA + 1-bit AND mask): what .NET's Icon class
# and the notification area read reliably. Only the 256px frame is PNG-compressed.
function To-Dib([System.Drawing.Bitmap]$b) {
    $n = $b.Width; $ms = New-Object System.IO.MemoryStream; $w = New-Object System.IO.BinaryWriter $ms
    $maskRow = [int]([Math]::Ceiling($n / 32.0) * 4)
    $w.Write([uint32]40); $w.Write([int32]$n); $w.Write([int32]($n * 2)); $w.Write([uint16]1); $w.Write([uint16]32)
    $w.Write([uint32]0); $w.Write([uint32]($n * $n * 4 + $maskRow * $n)); $w.Write([int32]0); $w.Write([int32]0); $w.Write([uint32]0); $w.Write([uint32]0)
    for ($y = $n - 1; $y -ge 0; $y--) { for ($x = 0; $x -lt $n; $x++) { $c = $b.GetPixel($x, $y); $w.Write([byte]$c.B); $w.Write([byte]$c.G); $w.Write([byte]$c.R); $w.Write([byte]$c.A) } }
    $w.Write((New-Object byte[] ($maskRow * $n))) # alpha channel carries transparency; mask all-opaque
    $w.Flush(); return ,$ms.ToArray()
}
$sizes = 16, 24, 32, 48, 64, 128, 256
$preview = Join-Path $env:TEMP 'lookout-icon-preview.png'
$pngs = foreach ($s in $sizes) {
    $b = Draw-Logo $s
    if ($s -ge 256) { $b.Save($preview, [System.Drawing.Imaging.ImageFormat]::Png); $ms = New-Object System.IO.MemoryStream; $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bytes = $ms.ToArray() }
    else { $bytes = To-Dib $b }
    $b.Dispose(); ,$bytes
}
$fs = [System.IO.File]::Create($out); $bw = New-Object System.IO.BinaryWriter $fs
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
    $d = if ($sizes[$i] -ge 256) { 0 } else { $sizes[$i] }
    $bw.Write([byte]$d); $bw.Write([byte]$d); $bw.Write([byte]0); $bw.Write([byte]0)
    $bw.Write([uint16]1); $bw.Write([uint16]32); $bw.Write([uint32]$pngs[$i].Length); $bw.Write([uint32]$offset)
    $offset += $pngs[$i].Length
}
foreach ($p in $pngs) { $bw.Write($p) }
$bw.Close()
Write-Host "Wrote $out"
