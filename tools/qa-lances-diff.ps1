# Per frame of qa-lances-live.py: share and box of pixels that changed since the third frame, and of those that turned near-white.
param([string]$Dir, [int]$Step = 2)
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing @'
using System; using System.Drawing; using System.Drawing.Imaging; using System.Runtime.InteropServices;
public static class D { static byte[] G(Bitmap b,out int st){var d=b.LockBits(new Rectangle(0,0,b.Width,b.Height),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
 var a=new byte[d.Stride*b.Height];Marshal.Copy(d.Scan0,a,0,a.Length);st=d.Stride;b.UnlockBits(d);return a;}
 public static string Run(Bitmap r,Bitmap b){int s;var p=G(r,out s);var q=G(b,out s);int c=0,w=0,x0=9999,y0=9999,x1=0,y1=0,u0=9999,v0=9999,u1=0,v1=0,t=b.Width*b.Height;
 for(int y=0;y<b.Height;y++)for(int x=0;x<b.Width;x++){int i=y*s+x*4;int e=Math.Abs(p[i]-q[i])+Math.Abs(p[i+1]-q[i+1])+Math.Abs(p[i+2]-q[i+2]);if(e<40)continue;c++;
 x0=Math.Min(x0,x);x1=Math.Max(x1,x);y0=Math.Min(y0,y);y1=Math.Max(y1,y);if(q[i]>225&&q[i+1]>225&&q[i+2]>225){w++;u0=Math.Min(u0,x);u1=Math.Max(u1,x);v0=Math.Min(v0,y);v1=Math.Max(v1,y);}}
 return string.Format("chg {0:0.0}% [{1},{2}-{3},{4}] white {5:0.0}% [{6},{7}-{8},{9}]",100.0*c/t,x0,y0,x1,y1,100.0*w/t,u0,v0,u1,v1);}}
'@
$f = Get-ChildItem $Dir -Filter *.png | Sort-Object Name
$ref = New-Object Drawing.Bitmap $f[2].FullName
for ($i = 3; $i -lt $f.Count; $i += $Step) { $b = New-Object Drawing.Bitmap $f[$i].FullName; $f[$i].BaseName + " " + [D]::Run($ref, $b); $b.Dispose() }
