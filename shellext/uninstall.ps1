# Kovan sag tik uzantisini kaldirir (paket, dosyalar, HKCU yolu, sertifika).
$ErrorActionPreference = 'Continue'
Get-AppxPackage -Name 'Kovan.StatScanMenu' | Remove-AppxPackage
Remove-Item -Recurse -Force (Join-Path $env:LOCALAPPDATA 'Kovan\ShellExt') -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force 'HKCU:\Software\Kovan\StatScanMenu' -ErrorAction SilentlyContinue
$cer = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'StatScanMenu.cer'
if (Test-Path $cer) {
  $thumb = (New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 $cer).Thumbprint
  if (Test-Path "Cert:\LocalMachine\TrustedPeople\$thumb") { Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile', '-Command', "Remove-Item 'Cert:\LocalMachine\TrustedPeople\$thumb'" }
}
Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 800
if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer.exe }
Write-Host 'Kaldirildi.'
