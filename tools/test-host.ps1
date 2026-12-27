# Exercise the real QuickJS host using two test-owned Win32 windows.
# Run from PowerShell 7, with a path to DeskGlaze supporting API 5.
param([Parameter(Mandatory)][string] $Exe)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PetCheckRect {
    [StructLayout(LayoutKind.Sequential)]
    public struct R { public int l, t, r, b; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
}
'@
$root = Split-Path $PSScriptRoot
$data = Join-Path $root 'dist/test-data'
New-Item -ItemType Directory -Path $data -Force | Out-Null
$child = [Diagnostics.Process]::new()
$start = $child.StartInfo
$start.FileName = (Resolve-Path -LiteralPath $Exe).Path
$start.Arguments = '--plugin-host'
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.RedirectStandardInput = $true
$start.RedirectStandardOutput = $true
$start.StandardInputEncoding = [Text.UTF8Encoding]::new($false)
$start.StandardOutputEncoding = [Text.Encoding]::UTF8
function Send-HostPacket($body) {
    $child.StandardInput.WriteLine(($body | ConvertTo-Json -Compress -Depth 10))
    $child.StandardInput.Flush()
}
function Send-PetEvent($name,$payload) {
    Send-HostPacket @{t='event';id='youtuan';name=$name;data=$payload}
}
function Read-PetUpdate([scriptblock]$when) {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    while ($timer.ElapsedMilliseconds -lt 5000) {
        $task=$child.StandardOutput.ReadLineAsync()
        if (-not $task.Wait(5000) -or -not $task.Result) {throw 'No host response'}
        $msg=ConvertFrom-Json -InputObject $task.Result
        if ($msg.t -eq 'error') {throw $task.Result}
        if ($msg.t -eq 'layer' -and $msg.name -eq 'kitten' -and (& $when $msg.v)) {return $msg.v}
    }
    throw 'Timed out awaiting kitten'
}
function Get-TestBox($win) {
    $r=[PetCheckRect+R]::new()
    if (-not [PetCheckRect]::GetWindowRect($win.Handle,[ref]$r)) {throw 'No test HWND'}
    return @{id=$win.Handle.ToInt64().ToString('x');x=$r.l;y=$r.t;w=$r.r-$r.l;h=$r.b-$r.t}
}
function Send-Layout($forms) {
    $boxes=@(foreach($win in $forms){Get-TestBox $win})
    Send-PetEvent 'space' @{w=1800;h=1150;scale=1;windows=$boxes}
}
$windows = @()
$started = $false
try {
    foreach ($left in 210,1000) {
        $win=[System.Windows.Forms.Form]::new()
        $windows+=$win
        $win.FormBorderStyle='None'
        $win.StartPosition='Manual'
        $win.ShowInTaskbar=$false
        $win.SetBounds($left,300,450,360)
        # Create an HWND without showing or activating it.
        $null=$win.Handle
    }
    $started=$child.Start()
    Send-HostPacket @{t='load';id='youtuan';dir=$root;data=$data;file='main.js';sets=@{};lang='zh';api=5;perms=@('layer','layout','media')}
    Send-Layout $windows
    $boot=Read-PetUpdate {param($v) $v.draw[0] -like 'sprite *'}
    if ($boot.w -ne 128) {throw 'Unexpected initial size'}
    Send-PetEvent 'act' @{act='game'}
    $seen=Read-PetUpdate {param($v) $v.draw[0] -like 'sprite *'}
    $which=if ($seen.x -lt 805) {0} else {1}
    $windows[$which].Left+=46
    $windows[$which].Top+=25
    Send-Layout $windows
    $moved=Read-PetUpdate {param($v) [Math]::Abs($v.x-$seen.x-46) -lt .2 -and [Math]::Abs($v.y-$seen.y-25) -lt .2}
    Write-Output "Followed HWND $which by 46,25"
    $windows[$which].Dispose()
    Send-Layout @($windows[1-$which])
    $null=Read-PetUpdate {param($v) $v.w -eq 0}
    $next=Read-PetUpdate {param($v) $v.w -eq 128}
    if ([Math]::Abs($next.x-$moved.x) -lt 180) {throw 'Window handoff failed'}
    Write-Output 'Closed target. Reattached to remaining HWND.'
    Send-PetEvent 'layer' @{name='kitten';type='down';button=0;x=350;y=300}
    Send-PetEvent 'layer' @{name='kitten';type='move';button=0;x=640;y=290}
    $null=Read-PetUpdate {param($v) $v.x -eq 576 -and [Math]::Abs($v.y-276.8) -lt .1}
    Send-PetEvent 'layer' @{name='kitten';type='up';button=0;x=640;y=290}
    Send-PetEvent 'space' @{w=1800;h=1150;full=$true}
    $null=Read-PetUpdate {param($v) $v.w -eq 0}
    Write-Output 'Drag, release and full-screen suppression passed.'
    $layout=@{
        w=1800;h=1150;scale=1;windows=@()
        bar=@{x=50;y=4;w=1700;h=30;items=@(@{x=0;w=290},@{x=1380;w=320})}
        island=@{x=800;y=4;w=200;h=30;open=$false}
        dock=@{x=500;y=1075;w=800;h=75;pos=0}
    }
    Send-PetEvent 'space' $layout
    Send-PetEvent 'act' @{act='home'}
    # Idle anchor is 304/320. At x=1368 this lands beside the Dock.
    $null=Read-PetUpdate {param($v) $v.w -eq 128 -and [Math]::Abs($v.y-1025.4) -lt .1}
    Send-PetEvent 'act' @{act='top'}
    $bar=Read-PetUpdate {param($v) $v.w -eq 28}
    if ($bar.x -lt 347 -or $bar.x+28 -gt 1423 -or ($bar.x -lt 1012 -and $bar.x+28 -gt 788)) {throw 'Top bar collision'}
    $layout.bar.items=@(@{x=0;w=1700})
    Send-PetEvent 'space' $layout
    $null=Read-PetUpdate {param($v) $v.w -eq 128 -and [Math]::Abs($v.y-1025.4) -lt .1}
    Write-Output 'Dock edge, top bar visit and icon avoidance passed.'
    Send-PetEvent 'media' @{playing=$true}
    $null=Read-PetUpdate {param($v) $v.draw[0] -like 'sprite * cat6.png'}
    Send-PetEvent 'media' @{playing=$false}
    $null=Read-PetUpdate {param($v) $v.draw[0] -like 'sprite * 0 cat0.png'}
    Send-PetEvent 'layer' @{name='kitten';type='near';x=1392;y=1065}
    $null=Read-PetUpdate {param($v) $v.draw[0] -like 'sprite * 6 cat0.png'}
    Send-PetEvent 'layer' @{name='kitten';type='wheel';delta=-1}
    $null=Read-PetUpdate {param($v) $v.draw[0] -like 'sprite * 15 cat0.png'}
    Write-Output 'Playback, pause, pointer and wheel events passed.'
    Send-HostPacket @{t='unload';id='youtuan'}
} finally {
    foreach ($win in $windows) {$win.Dispose()}
    if ($started -and -not $child.HasExited) {
        $child.StandardInput.Close()
        if (-not $child.WaitForExit(3000)) {$child.Kill()}
    }
    $child.Dispose()
}
