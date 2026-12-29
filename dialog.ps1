# The desktop layer paints the bubble. Only the editable row is a real window.
# A local event lets the plugin cancel this specific editor on a layout change.
param(
    [int]$Left, [int]$Top, [int]$Width, [int]$Height,
    [int]$ScreenWidth, [int]$ScreenHeight,
    [ValidateSet('zh','en')][string]$Language = 'zh',
    [Parameter(Mandatory)][long]$SessionId,
    [int]$MonitorX, [int]$MonitorY,
    [ValidateSet('cat','midnight','fox')][string]$Skin = 'cat',
    [switch]$Close
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$result = @{action='cancel'}
$eventName = "Local\DeskGlaze.Youtuan.Close.$SessionId"
if ($Close) {
    # The cancellation request may race the first process's startup.
    for ($i=0; $i -lt 20; $i++) {
        try {
            $signal = [Threading.EventWaitHandle]::OpenExisting($eventName)
            [void]$signal.Set()
            $signal.Dispose()
            break
        } catch [Threading.WaitHandleCannotBeOpenedException] { Start-Sleep -Milliseconds 50 }
    }
    return
}
try {
    $signal = [Threading.EventWaitHandle]::new($false,'ManualReset',$eventName)
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $point = [Windows.Forms.Cursor]::Position
    if ($PSBoundParameters.ContainsKey('MonitorX') -and $PSBoundParameters.ContainsKey('MonitorY')) {
        # DeskGlaze sends the physical origin of the pet's own display.
        Add-Type -Namespace Youtuan -Name Display -MemberDefinition @'
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        public static extern System.IntPtr SetThreadDpiAwarenessContext(System.IntPtr context);
'@
        [void][Youtuan.Display]::SetThreadDpiAwarenessContext([IntPtr](-4))
        $point = [Drawing.Point]::new(($MonitorX+1), ($MonitorY+1))
    }
    [Windows.Forms.Application]::EnableVisualStyles()
    $bounds = [Windows.Forms.Screen]::FromPoint($point).Bounds
    if (!$bounds.Contains($point)) { throw 'Display disconnected' }
    # Screen coordinates use the same DPI virtualization as this process.
    $sx = $bounds.Width / $ScreenWidth
    $sy = $bounds.Height / $ScreenHeight
    $w = [int]($Width * $sx)
    $h = [int]($Height * $sy)
    $zh = $Language -eq 'zh'
    $form = [Windows.Forms.Form]::new()
    $timer = [Windows.Forms.Timer]::new()
    $font = [Drawing.Font]::new('Microsoft YaHei UI',[single](13*$sy),[Drawing.FontStyle]::Regular,[Drawing.GraphicsUnit]::Pixel)
    $form.Text = if ($zh) { '回复釉团' } else { 'Reply to Youtuan' }
    $form.FormBorderStyle = 'None'
    $form.ShowInTaskbar = $false
    $form.StartPosition = 'Manual'
    $form.AutoScaleMode = 'None'
    $palette = @{
        cat = @('#FFE7DA','#563832','#B65155')
        midnight = @('#DBE5FF','#232D51','#475CCA')
        fox = @('#FFE3C7','#513327','#AF461C')
    }[$Skin]
    $form.BackColor = [Drawing.ColorTranslator]::FromHtml($palette[0])
    $form.Font = $font
    # SetBounds alone may impose the system minimum tracking height (54 px
    # for a 25 px row). Limit the native window AND clip its painted region.
    $row = [Drawing.Rectangle]::new($bounds.Left+[int]($Left*$sx), $bounds.Top+[int]($Top*$sy), $w, $h)
    $form.MinimumSize = [Drawing.Size]::new(1,1)
    $form.MaximumSize = $row.Size
    $form.Bounds = $row
    $form.Region = [Drawing.Region]::new([Drawing.Rectangle]::new(0,0,$w,$h))
    $inputBox = [Windows.Forms.TextBox]::new()
    $inputBox.AccessibleName = $form.Text
    $inputBox.BorderStyle = 'None'
    $inputBox.BackColor = $form.BackColor
    $inputBox.ForeColor = [Drawing.ColorTranslator]::FromHtml($palette[1])
    $inputBox.MaxLength = 240
    $inputBox.Font = $font
    $send = [Windows.Forms.Button]::new()
    $send.Text = if ($zh) { '发送' } else { 'Send' }
    $send.FlatStyle = 'Flat'
    $send.FlatAppearance.BorderSize = 0
    $send.BackColor = [Drawing.ColorTranslator]::FromHtml($palette[2])
    $send.ForeColor = [Drawing.Color]::White
    $send.Cursor = [Windows.Forms.Cursors]::Hand
    $send.DialogResult = 'OK'
    $buttonWidth = [int](49*$sx)
    $send.SetBounds($w-$buttonWidth,0,$buttonWidth,$h)
    $pill = [Drawing.Drawing2D.GraphicsPath]::new()
    $pill.AddArc(0,0,$h,$h,90,180)
    $pill.AddArc($buttonWidth-$h,0,$h,$h,270,180)
    $pill.CloseFigure()
    $send.Region = [Drawing.Region]::new($pill)
    $pill.Dispose()
    $inputBox.SetBounds([int](5*$sx),[int](($h-$inputBox.PreferredHeight)/2),$w-$buttonWidth-[int](9*$sx),$inputBox.PreferredHeight)
    $form.Controls.Add($inputBox)
    $form.Controls.Add($send)
    $form.AcceptButton = $send
    $form.KeyPreview = $true
    $form.add_KeyDown({
        if ($_.KeyCode -eq 'Escape') {
            $_.SuppressKeyPress = $true
            $form.DialogResult = 'Cancel'
        }
    })
    $form.add_Shown({
        $form.Bounds = $row
        $form.Activate()
        [void]$inputBox.Focus()
    })
    $form.add_Deactivate({
        if ($form.DialogResult -eq 'None') { $form.DialogResult = 'Cancel' }
    })
    # desk.run has a 60-second limit. Warn before closing and never auto-send.
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $timer.Interval = 250
    $timer.add_Tick({
        $leftSec = 54 - [Math]::Floor($clock.Elapsed.TotalSeconds)
        if ($signal.WaitOne(0) -or $leftSec -le 0) { $form.DialogResult = 'Cancel' }
        elseif ($leftSec -le 10) { $send.Text = "↑ $leftSec" }
    })
    $timer.Start()
    if (!$signal.WaitOne(0) -and $form.ShowDialog() -eq 'OK' -and $inputBox.Text.Trim().Length) {
        $result = @{action='send';text=$inputBox.Text.Trim()}
    }
} catch {
    $result = @{action='failed'}
} finally {
    if ($timer) { $timer.Dispose() }
    if ($form) { $form.Dispose() }
    if ($font) { $font.Dispose() }
    if ($signal) { $signal.Dispose() }
}
[Console]::Out.WriteLine(($result | ConvertTo-Json -Compress))
