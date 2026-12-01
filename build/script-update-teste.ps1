$ErrorActionPreference='Stop'
$alvo = 'C:\Users\Matheus\Radar\espelha\.teste\v321\Espelha-win32-x64'
$zip = 'C:\Users\Matheus\Radar\espelha\dist\Espelha-3.2.2-win64.zip'
$tmp = Join-Path $env:TEMP "espelha-extraido-teste"
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Path $tmp | Out-Null
Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force
$sub = Get-ChildItem $tmp -Directory | Select-Object -First 1
if ($sub -and (Test-Path (Join-Path $sub.FullName "Espelha.exe"))) { $origem = $sub.FullName } else { $origem = $tmp }
Copy-Item -Path (Join-Path $origem "*") -Destination $alvo -Recurse -Force
Remove-Item $tmp -Recurse -Force
Write-Output "script concluido"