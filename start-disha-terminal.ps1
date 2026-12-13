# Wakes up Disha: makes sure Ollama is running, then opens OpenCode in this folder.
$ErrorActionPreference = 'SilentlyContinue'
# Arabic shows as "????" without UTF-8 output
chcp 65001 | Out-Null
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$host.UI.RawUI.WindowTitle = 'Disha Agent'
$ollama = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"

try { Invoke-RestMethod http://127.0.0.1:11434/api/version -TimeoutSec 2 | Out-Null }
catch {
  Write-Host 'Waking up Ollama...' -ForegroundColor DarkYellow
  Start-Process $ollama -ArgumentList 'serve' -WindowStyle Hidden
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    try { Invoke-RestMethod http://127.0.0.1:11434/api/version -TimeoutSec 2 | Out-Null; break } catch {}
  }
}

Write-Host ''
Write-Host '  *  Disha is awake' -ForegroundColor Magenta
Write-Host ''
Set-Location $PSScriptRoot
opencode
