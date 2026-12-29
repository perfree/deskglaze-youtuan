# Run with PowerShell 7. Exercise the real Windows PowerShell / WinForms
# controls with a transparent test form. No plugin data or model is used.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$src = [IO.File]::ReadAllText((Join-Path $root 'dialog.ps1'))
$probe = @'
$timer.Start()
    $form.Opacity = 0
    $form.add_Shown({
        if ($form.Bounds -ne $row -or !$form.ClientRectangle.Contains($inputBox.Bounds) -or
            !$form.ClientRectangle.Contains($send.Bounds) -or $inputBox.Right -gt $send.Left) {
            $form.DialogResult = 'Cancel'
            return
        }
        $inputBox.Text = '喵'
        $send.PerformClick()
    })
'@
if (!$src.Contains('$timer.Start()')) { throw 'Missing insertion point' }
$dir = New-Item -ItemType Directory -Path (Join-Path $root 'dist') -Force
$file = Join-Path $dir.FullName 'dialog-test.ps1'
[IO.File]::WriteAllText($file,$src.Replace('$timer.Start()',$probe),[Text.UTF8Encoding]::new($true))
foreach ($width in 150,210,246) {
    $id = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $skin = @{150='cat';210='midnight';246='fox'}[$width]
    $out = & powershell.exe -NoProfile -NoLogo -NonInteractive -STA -File $file 240 1230 $width 25 2048 1280 zh -SessionId $id -MonitorX 0 -MonitorY 0 -Skin $skin
    $res = $out | ConvertFrom-Json
    if ($LASTEXITCODE -or $res.action -ne 'send' -or $res.text -ne '喵') { throw "Editor failed for width $width" }
    Write-Output "Verified $skin $width x 25 row, textbox, button and Chinese input."
}
