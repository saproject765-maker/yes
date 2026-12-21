@echo off
setlocal
cd /d "%~dp0"
set "HQ_ACTION=%~1"
set "HQ_PROJECT=%~2"
rem Login sessions may have neither Node nor the desktop app on PATH.
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command ^
 "$runtime=Get-AppxPackage OpenAI.CodexPrimaryRuntime* | Sort-Object Version -Descending | Where-Object {Test-Path (Join-Path $_.InstallLocation 'dependencies\node\bin\node.exe')} | Select-Object -First 1;" ^
 "$app=Get-AppxPackage OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1;" ^
 "if ($runtime) {$deps=Join-Path $runtime.InstallLocation 'dependencies'; $env:Path=$deps+'\node\bin;'+$deps+'\native\git\cmd;'+$env:Path};" ^
 "if ($app) {$env:Path=(Join-Path $app.InstallLocation 'app\resources')+';'+$env:Path};" ^
 "$node=Get-Command node.exe -CommandType Application -ErrorAction Ignore | Select-Object -First 1;" ^
 "if (!$node) {Write-Error 'Studio HQ needs Node.js 22 or later.'; exit 1};" ^
 "& $node.Source 'service.cjs' $env:HQ_ACTION; exit $LASTEXITCODE"
exit /b %errorlevel%
