$ErrorActionPreference='Stop'
Set-Location "$PSScriptRoot/../.."
$env:Path="$HOME/Downloads/quartus/bin64/cygwin/bin;"+$env:Path
g++.exe -std=c++11 -IArduino/ForestGuard_Node_V2 -ITests/native Tests/V2/host.cpp -o .local/mock.exe
if($LASTEXITCODE){exit 1}
& .local/mock.exe test
exit $LASTEXITCODE
