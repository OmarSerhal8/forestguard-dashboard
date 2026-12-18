param(
    [switch]$Mic,
    [int]$Device = -1,
    [ValidateRange(0, 86400)][int]$Seconds = 0
)
$ErrorActionPreference = 'Stop'
$dashboard = Split-Path -Parent $PSScriptRoot
$state = Join-Path $dashboard 'data/local-detector'
New-Item -ItemType Directory -Path $state -Force | Out-Null
$endpoint = 'http://127.0.0.1:4220'
$env:FG_PORT = '4220'
$env:FG_BENCH_FILE = Join-Path $state 'alerts.json'
$env:FG_DATA_FILE = Join-Path $state 'unused-uplinks.json'
$env:FG_DEVICE_EUI = '0000000000000001'
$env:FG_ESIB_GATEWAY_ID = ''
$tokenPath = Join-Path $state 'local-token.txt'
if (!(Test-Path -LiteralPath $tokenPath)) {
    [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)) | Set-Content -LiteralPath $tokenPath -NoNewline
}
$env:FG_WEBHOOK_TOKEN = (Get-Content -LiteralPath $tokenPath -Raw).Trim()
if (!(Get-NetTCPConnection -LocalPort 4220 -State Listen -ErrorAction SilentlyContinue)) {
    Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'server/index.mjs' -WorkingDirectory $dashboard -WindowStyle Hidden -RedirectStandardOutput (Join-Path $state 'server.log') -RedirectStandardError (Join-Path $state 'server-error.log')
}
for ($attempt = 0; $attempt -lt 20; $attempt++) {
    try { $null = Invoke-RestMethod "$endpoint/api/detector-alerts" -TimeoutSec 2; break }
    catch { if ($attempt -eq 19) { throw }; Start-Sleep -Milliseconds 250 }
}

$monitor = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $dashboard 'tools/pi_monitor.py')))
$invoke = '.venv/bin/python -u -c ''import base64; exec(base64.b64decode("{0}"))''' -f $monitor
$log = Join-Path $state ('capture-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.log')
$probe = 'if test -e /dev/serial/by-id/usb-1a86_USB_Serial-if00-port0; then echo "Arduino USB detected (serial remains closed)." >&2; else echo "Arduino USB not detected." >&2; fi'
if ($Mic) {
    $options = '--mic --debug'
    if ($Device -ge 0) { $options += " --device $Device" }
    if ($Seconds -gt 0) { $options += " --seconds $Seconds" }
    $run = "$invoke $options"
} else {
    $run = "$invoke --wav samples/C2_chainsaw_Rcfed2b18.wav; $invoke --wav samples/E1_forest_control_Rd11e531c.wav"
}
$remote = "set -eu; cd ~/ForestGuard_AI_Model; $probe; $run"
Write-Host "Dashboard: $endpoint/#alerts"
Write-Host 'Enter the Pi SSH password when prompted.'
& ssh.exe -o StrictHostKeyChecking=yes -o ConnectTimeout=10 forestguard@forestguard.local $remote 2>&1 |
    ForEach-Object {
        $line = [string]$_
        $line | Add-Content -LiteralPath $log
        if (!$line.StartsWith('{')) { Write-Host $line; return }
        $record = $line | ConvertFrom-Json
        $null = Invoke-RestMethod "$endpoint/api/detector-alerts" -Method Post -ContentType 'application/json' -Headers @{ 'X-ForestGuard-Token' = $env:FG_WEBHOOK_TOKEN } -Body $_ -TimeoutSec 5
        $_ | Add-Content -LiteralPath $log
        Write-Host ("Alert from {0}: {1:P1} ({2})" -f $record.deviceId, $record.score, $record.source)
    }
if ($LASTEXITCODE -ne 0) { throw "Pi monitor exited with status $LASTEXITCODE" }
'Monitor completed.' | Add-Content -LiteralPath $log


