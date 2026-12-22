[CmdletBinding()]
param(
    [string]$Pi = 'forestguard.local'
)
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion.Major -lt 7) { throw 'Run this launcher with pwsh (PowerShell 7 or later).' }

$env:FG_SUPABASE_URL = 'https://dnummaeggulwxmdnnrbj.supabase.co'
# Local Windows credentials are encrypted for this user and machine.
$credentialPath = Join-Path $env:LOCALAPPDATA 'ForestGuard/demo-credentials.xml'
if (Test-Path -LiteralPath $credentialPath) {
    $saved = Import-Clixml -LiteralPath $credentialPath
    if (!$env:FG_SUPABASE_PUBLIC_KEY) {
        $env:FG_SUPABASE_PUBLIC_KEY = $saved.Supabase.UserName
    }
    if (!$env:FG_SUPABASE_SERVICE_KEY) {
        $env:FG_SUPABASE_SERVICE_KEY = $saved.Supabase.GetNetworkCredential().Password
    }
    if (!$env:FG_SIM_TOKEN) {
        $env:FG_SIM_TOKEN = [System.Net.NetworkCredential]::new('', $saved.SimToken).Password
    }
}
if (!$env:FG_SUPABASE_PUBLIC_KEY) {
    $env:FG_SUPABASE_PUBLIC_KEY = Read-Host 'Supabase publishable key'
}
if (!$env:FG_SUPABASE_SERVICE_KEY) {
    $env:FG_SUPABASE_SERVICE_KEY = Read-Host 'Supabase secret key' -MaskInput
}
if (!$env:FG_SIM_TOKEN) {
    $env:FG_SIM_TOKEN = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
}
if (!$env:FG_SUPABASE_PUBLIC_KEY -or !$env:FG_SUPABASE_SERVICE_KEY) {
    throw 'Both Supabase keys are required.'
}

$dashboard = Join-Path $PSScriptRoot 'Dashboard'
if (!(Test-Path "$dashboard/node_modules/.bin/ng.cmd")) {
    Push-Location $dashboard
    try { npm ci; if ($LASTEXITCODE) { throw 'npm ci failed' } }
    finally { Pop-Location }
}
Push-Location $dashboard
try { npm run build; if ($LASTEXITCODE) { throw 'Dashboard build failed' } }
finally { Pop-Location }

& (Join-Path $PSScriptRoot 'Start-Local.ps1') -Shared -Mic -Pi $Pi -OpenDashboard
