# Wakes up Disha: starts the Disha app server if it isn't running, then opens it in its own window.
$ErrorActionPreference = 'SilentlyContinue'
$url = 'http://127.0.0.1:4310'

function Test-Disha { try { (Invoke-WebRequest "$url/health" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { $false } }

if (-not (Test-Disha)) {
  $node = (Get-Command node).Source
  Start-Process $node -ArgumentList "`"$PSScriptRoot\app\server.mjs`"" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
  for ($i = 0; $i -lt 40 -and -not (Test-Disha); $i++) { Start-Sleep -Milliseconds 250 }
}

$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
$chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
$browser = if (Test-Path $edge) { $edge } elseif (Test-Path $chrome) { $chrome } else { $null }
if ($browser) { Start-Process $browser -ArgumentList "--app=$url", '--window-size=1200,820' }
else { Start-Process $url }
