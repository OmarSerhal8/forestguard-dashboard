$ErrorActionPreference='Stop'
$p=(Resolve-Path "$PSScriptRoot/../..").Path
$cli="$env:LOCALAPPDATA/Programs/Arduino IDE/resources/app/lib/backend/resources/arduino-cli.exe"
$local="$p/.local"
$lib="$local/lib/ForestGuard_LMIC"
New-Item -Force -Type Directory "$local/lib" | Out-Null
if (!(Test-Path $lib)){Copy-Item "$p/Libraries/ForestGuard_LMIC" $lib -Recurse}
$header="$lib/src/lmic/lmic.h"
$content=[IO.File]::ReadAllText($header)
if ($content -notmatch 'TXCONF_ATTEMPTS\s*=\s*[28] ') {throw 'Unexpected LMIC retry limit'}
[IO.File]::WriteAllText($header,($content -replace 'TXCONF_ATTEMPTS\s*=\s*8 ', 'TXCONF_ATTEMPTS = 2 '))
if ((Get-Content $header -Raw) -notmatch 'TXCONF_ATTEMPTS\s*=\s*2 ') {throw 'retry cap not verified'}
& $cli compile --config-file "$p/Arduino/Tools/cli.yaml" --fqbn arduino:avr:uno --library "$lib" --build-property "compiler.cpp.extra_flags=-I$p/Arduino/ForestGuard_LinkTest" --build-path "$local/avr" "$p/Arduino/ForestGuard_Node_V2" *> "$p/Documentation/V2/build.log"
exit $LASTEXITCODE

