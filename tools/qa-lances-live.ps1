# Films the whole Studio window (covered or not) for -Seconds and prints the near-white share of every frame. Frames go to -Dir at half size.
param([string]$Dir, [double]$Seconds = 4.4)
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing @'
using System; using System.Drawing; using System.Drawing.Imaging; using System.Runtime.InteropServices;
public static class W { [StructLayout(LayoutKind.Sequential)] public struct R{public int L,T,Ri,B;}
 [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h,IntPtr d,uint f); [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out R r); [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
 public static double Share(Bitmap b) {
 var d=b.LockBits(new Rectangle(0,0,b.Width,b.Height),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
 var a=new byte[d.Stride*b.Height]; Marshal.Copy(d.Scan0,a,0,a.Length); b.UnlockBits(d); int n=0,t=0;
 for(int i=0;i+3<a.Length;i+=12){t++; if(a[i]>225&&a[i+1]>225&&a[i+2]>225)n++;} return 100.0*n/t; } }
'@
[void][W]::SetProcessDpiAwarenessContext([IntPtr]::new(-4))
$hw = (Get-Process RobloxStudioBeta | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle
$wr = New-Object W+R; [void][W]::GetWindowRect($hw, [ref]$wr)
"window:$($wr.L),$($wr.T),$($wr.Ri),$($wr.B)"
$r = @(0, 0, ($wr.Ri - $wr.L), ($wr.B - $wr.T))
New-Item -ItemType Directory -Force $Dir | Out-Null
$shots = @(); $sw = [Diagnostics.Stopwatch]::StartNew()
while ($sw.Elapsed.TotalSeconds -lt $Seconds) {
  $f = New-Object Drawing.Bitmap ($wr.Ri - $wr.L), ($wr.B - $wr.T)
  $g = [Drawing.Graphics]::FromImage($f); $at = [int]$sw.ElapsedMilliseconds
  $dc = $g.GetHdc(); [void][W]::PrintWindow($hw, $dc, 2); $g.ReleaseHdc($dc); $g.Dispose()
  $shots += , @($at, $f)
  Start-Sleep -Milliseconds 5
}
foreach ($s in $shots) {
  "{0}:{1:0.0}" -f $s[0], [W]::Share($s[1])
  $h = New-Object Drawing.Bitmap $s[1], ([int]($r[2] / 2)), ([int]($r[3] / 2)); $h.Save((Join-Path $Dir ("{0:0000}.png" -f $s[0]))); $h.Dispose(); $s[1].Dispose()
}
