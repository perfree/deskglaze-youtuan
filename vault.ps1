# Runs only for explicit key entry or an authenticated chat request.
# The API key is never supplied on the command line. DeskGlaze captures stdout
# in a private pipe. Do not log the result, the form value, or exception details.
param(
    [Parameter(Mandatory)][ValidateSet('Prompt','Verify','Unlock')][string] $Mode,
    [Parameter(Mandatory)][string] $Site,
    [string] $Blob = '',
    [ValidateSet('zh','en')][string] $Language = 'zh'
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Read-YoutuanKey {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    [System.Windows.Forms.Application]::EnableVisualStyles()
    $zh = $Language -eq 'zh'
    $form = New-Object System.Windows.Forms.Form
    $timer = New-Object System.Windows.Forms.Timer
    $font = New-Object System.Drawing.Font('Microsoft YaHei UI',9)
    try {
        $form.Font = $font
        $form.Text = if ($zh) { '釉团 · 保存 API 密钥' } else { 'Youtuan · Save API key' }
        $form.StartPosition = 'CenterScreen'
        $form.FormBorderStyle = 'FixedDialog'
        $form.MaximizeBox = $false
        $form.MinimizeBox = $false
        $form.TopMost = $true
        $form.AutoScaleMode = 'Dpi'
        $form.ClientSize = [Drawing.Size]::new(464,249)
        $label = [Windows.Forms.Label]::new()
        $label.SetBounds(20,16,424,23)
        $label.Text = if ($zh) { '请核对接收密钥的接口地址' } else { 'Check the destination before entering your key' }
        $url = [Windows.Forms.TextBox]::new()
        $url.Multiline = $true
        $url.ReadOnly = $true
        $url.ScrollBars = 'Vertical'
        $url.Text = $Site
        $url.TabStop = $false
        $url.SetBounds(20,42,424,52)
        $key = [Windows.Forms.TextBox]::new()
        $key.UseSystemPasswordChar = $true
        $key.MaxLength = 2049
        $key.SetBounds(20,106,424,28)
        $key.TabIndex = 0
        $notice = [Windows.Forms.Label]::new()
        $notice.SetBounds(20,143,424,48)
        $notice.Text = if ($zh) { '使用当前 Windows 账户加密。保存后，下次启动自动连接此地址。' } else { 'Encrypted for this Windows account. Reconnects to this address on startup.' }
        $save = [Windows.Forms.Button]::new()
        $save.Text = if ($zh) { '加密保存' } else { 'Save' }
        $save.DialogResult = 'OK'
        $save.Enabled = $false
        $save.SetBounds(232,196,102,34)
        $cancel = [Windows.Forms.Button]::new()
        $cancel.Text = if ($zh) { '取消' } else { 'Cancel' }
        $cancel.DialogResult = 'Cancel'
        $cancel.SetBounds(342,196,102,34)
        $key.add_TextChanged({ $save.Enabled = $key.Text.Trim() -cmatch '^[\x21-\x7E]{1,2048}$' })
        $form.Controls.AddRange(@($label,$url,$key,$notice,$save,$cancel))
        $form.AcceptButton = $save
        $form.CancelButton = $cancel
        $form.ActiveControl = $key
        $timer.Interval = 52000
        $timer.add_Tick({ $form.DialogResult = 'Cancel' })
        $timer.Start()
        if ($form.ShowDialog() -eq 'OK') { return $key.Text.Trim() }
    } finally {
        $timer.Dispose()
        $form.Dispose()
        $font.Dispose()
    }
}

# stdout and stderr share a pipe in the host. Mark only the final protocol line.
function Write-YoutuanResult([string]$Result) {
    [Console]::Out.WriteLine()
    [Console]::Out.WriteLine('YT1:' + $Result)
}
$failure = 'SYSTEM'
$plain = $null
try {
    Add-Type -AssemblyName System.Security
    $uri = [Uri] $Site
    if (!$uri.IsAbsoluteUri -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or
        ($uri.Scheme -ne 'https' -and !($uri.Scheme -eq 'http' -and $uri.Host -in @('localhost','127.0.0.1')))) {
        throw 'Invalid service'
    }
    $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
    $binding = [Text.Encoding]::UTF8.GetBytes('DeskGlaze/Youtuan/1|' + $Site)
    if ($Mode -eq 'Prompt') {
        $key = Read-YoutuanKey
        if (!$key) { Write-YoutuanResult 'CANCEL'; return }
        if ($key -cnotmatch '^[\x21-\x7E]{1,2048}$') { throw 'Invalid input' }
        $plain = [Text.Encoding]::ASCII.GetBytes($key)
        $key = $null
        $data = [Security.Cryptography.ProtectedData]::Protect($plain, $binding, $scope)
        Write-YoutuanResult ('DPAPI:' + [Convert]::ToBase64String($data))
    } else {
        $failure = 'UNLOCK'
        $data = [Convert]::FromBase64String($Blob)
        $plain = [Security.Cryptography.ProtectedData]::Unprotect($data, $binding, $scope)
        if ($plain.Length -lt 1 -or $plain.Length -gt 2048) { throw 'Invalid size' }
        foreach ($byte in $plain) { if ($byte -lt 33 -or $byte -gt 126) { throw 'Invalid credential' } }
        if ($Mode -eq 'Verify') { Write-YoutuanResult 'OK' }
        else { Write-YoutuanResult ('KEY:' + [Text.Encoding]::ASCII.GetString($plain)) }
    }
} catch {
    Write-YoutuanResult $failure
} finally {
    if ($plain) { [Array]::Clear($plain, 0, $plain.Length) }
}
