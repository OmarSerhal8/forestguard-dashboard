param(
    [switch]$Mic,
    [switch]$Shared,
    [switch]$OpenDashboard,
    [ValidateRange(-1,99)][int]$Device = -1,
    [ValidateRange(0,86400)][int]$Seconds = 0,
    [string]$Pi = 'forestguard.local'
)
$ErrorActionPreference = 'Stop'
$dashboard = Join-Path $PSScriptRoot 'Dashboard'
$state = Join-Path $dashboard 'data/shared-integration'
New-Item -ItemType Directory -Path $state -Force | Out-Null
if (!(Test-Path "$dashboard/dist/browser/index.html")) {
    Push-Location $dashboard
    try {
        npm ci
        if ($LASTEXITCODE) { throw 'npm ci failed' }
        npm run build
        if ($LASTEXITCODE) { throw 'Angular build failed' }
    } finally { Pop-Location }
}
$tokenPath = Join-Path $state 'token.txt'
if ($Shared) {
    if (!$env:FG_SUPABASE_URL -or !$env:FG_SUPABASE_PUBLIC_KEY -or !$env:FG_SUPABASE_SERVICE_KEY -or !$env:FG_SIM_TOKEN) { throw 'Shared mode requires the private cloud configuration' }
    $token = $env:FG_SIM_TOKEN
    if ($token -notmatch '^[0-9A-Fa-f]{64}$') { throw 'Use a 64-hex-character simulation token in the private configuration' }
} else {
    if ($env:FG_SUPABASE_URL) { throw 'Use -Shared for the configured cloud project, or a clean terminal for local mode' }
    if (!(Test-Path -LiteralPath $tokenPath)) {
        [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)) | Set-Content -LiteralPath $tokenPath -NoNewline
    }
    $token = (Get-Content -LiteralPath $tokenPath -Raw).Trim()
    if ($token -notmatch '^[0-9A-Fa-f]{64}$') { throw 'Invalid local integration token' }
    $env:FG_WEBHOOK_TOKEN = $token
    $env:FG_DEVICE_EUI = '0000000000000001'
    $env:FG_ESIB_GATEWAY_ID = ''
}
$env:FG_PORT = '4219'
$env:FG_LEDGER = Join-Path $state 'deliveries.sqlite'
$env:FG_DATA_FILE = Join-Path $state 'legacy.json'
$env:FG_BENCH_FILE = ''
$env:FG_HOST = '127.0.0.1'
$env:FG_LOCAL_DEMO = if ($Shared) { '1' } else { '0' }
$endpoint = 'http://127.0.0.1:4219'
if (!(Get-NetTCPConnection -LocalPort 4219 -State Listen -ErrorAction SilentlyContinue)) {
    Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'server/index.mjs' -WorkingDirectory $dashboard -WindowStyle Hidden -RedirectStandardOutput (Join-Path $state 'server.log') -RedirectStandardError (Join-Path $state 'server-error.log')
}
try {
    $ready = $false
    for ($attempt=0; $attempt -lt 25; $attempt++) {
        try {
            $r = Invoke-RestMethod "$endpoint/api/config" -TimeoutSec 2
            if (($Shared -and $r.localDemo -and $r.cloud.url -eq $env:FG_SUPABASE_URL) -or (!$Shared -and !$r.cloud)) { $ready = $true; break }
        } catch {}
        Start-Sleep -Milliseconds 250
    }
    if (!$ready) { throw 'Matching delivery service failed to start; close other servers on port 4219' }
    $probe = Invoke-WebRequest "$endpoint/api/sim/up" -Method POST -ContentType 'application/json' -Headers @{'X-ForestGuard-Token'=$token} -Body '{}' -SkipHttpErrorCheck -TimeoutSec 5
    if ($probe.StatusCode -ne 403) { throw 'Unexpected simulation receiver configuration' }

    $monitor = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $dashboard 'tools/pi_monitor.py')))
    $transport = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'Raspberry_Pi/transport.py')))
    $argsForMonitor = '--wav samples/C2_chainsaw_Rcfed2b18.wav'
    if ($Mic) {
        $argsForMonitor = '--mic --debug'
        if ($Device -ge 0) { $argsForMonitor += " --device $Device" }
        if ($Seconds -gt 0) { $argsForMonitor += " --seconds $Seconds" }
    }
    $remote = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'Raspberry_Pi/run_sim.sh') -Raw
    $remote = $remote.Replace('__MONITOR__',$monitor).Replace('__TRANSPORT__',$transport).Replace('__TOKEN__',$token).Replace('__ARGS__',$argsForMonitor)
    $remote = $remote.Replace([string][char]13,'')
    $log = Join-Path $state ('capture-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.log')
    Write-Host "Dashboard: $endpoint/#alerts"
    Write-Host 'SIMULATION ONLY. Enter the Pi SSH password if prompted.'
    if ($OpenDashboard) { Start-Process "$endpoint/#alerts" }
    $remote | & ssh.exe -T -o StrictHostKeyChecking=yes -o ConnectTimeout=10 -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -R 127.0.0.1:14219:127.0.0.1:4219 "forestguard@$Pi" 'tr -d "\015" | bash -s' 2>&1 | Tee-Object -FilePath $log
    if ($LASTEXITCODE -ne 0) { throw "Remote SIM failed (see $log)" }
    Write-Host 'SIM monitor completed. The dashboard remains available.'
} finally {
    Remove-Item Env:FG_WEBHOOK_TOKEN -ErrorAction SilentlyContinue
}
