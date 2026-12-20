# Kovan "StatScan ile tara" - Windows 11 ust duzey sag tik menusu kurulumu.
# Normal kullanici olarak calistir (sag tik > PowerShell ile calistir). Yalnizca sertifika adimi icin yonetici izni ister.
# Kovan.exe yolunu kendisi bulur; bulamazsa:  .\install.ps1 -KovanExe "C:\...\Kovan.exe"
param([string]$KovanExe = '')
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if ([Environment]::OSVersion.Version.Build -lt 22000) { Write-Host 'Bu uzanti yalnizca Windows 11 icindir.' -ForegroundColor Yellow; exit 1 }
function Find-Kovan {
  # 1) Kovan'in Ayarlar'dan yazdigi "StatScan ile tara" kaydi en guvenilir kaynak (calisan Kovan'in yolu)
  try {
    $cmd = (Get-ItemProperty 'HKCU:\Software\Classes\SystemFileAssociations\.exe\shell\KovanStatScan\command' -ErrorAction Stop).'(default)'
    if ($cmd -match '^"([^"]+)"') { if (Test-Path $Matches[1]) { return $Matches[1] } }
  } catch { }
  # 2) Kurulu klasorlerde ara (gecici klasorler haric)
  $c = @()
  foreach ($r in @("$env:LOCALAPPDATA\Programs", $env:ProgramFiles, ${env:ProgramFiles(x86)})) { if ($r -and (Test-Path $r)) { $c += Get-ChildItem -Path $r -Filter 'Kovan*.exe' -Recurse -Depth 3 -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch 'unins|Setup|Update' } } }
  $c | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $KovanExe) { $KovanExe = Find-Kovan }
if (-not $KovanExe -or -not (Test-Path $KovanExe)) { Write-Host 'Kovan.exe bulunamadi. Yolu ver:  .\install.ps1 -KovanExe "C:\...\Kovan.exe"' -ForegroundColor Red; exit 1 }
if ($KovanExe -match '^\\\\' -or $KovanExe -match '"') { Write-Host 'Ag yolu veya tirnakli yol desteklenmez.' -ForegroundColor Red; exit 1 }
Write-Host "Kovan: $KovanExe"
# 1) Imza sertifikasini guvenilir yap (yonetici gerekir; yalniz bu .cer, bu paket icin)
$cer = Join-Path $here 'StatScanMenu.cer'
$thumb = (New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 $cer).Thumbprint
if (-not (Test-Path "Cert:\LocalMachine\TrustedPeople\$thumb")) {
  Write-Host 'Sertifika icin yonetici izni isteniyor (yalnizca Kovan sag tik uzantisinin imzasi guvenilir yapilir)...'
  $p = Start-Process powershell -Verb RunAs -Wait -PassThru -ArgumentList '-NoProfile', '-Command', "Import-Certificate -FilePath '$cer' -CertStoreLocation Cert:\LocalMachine\TrustedPeople | Out-Null"
  if (-not (Test-Path "Cert:\LocalMachine\TrustedPeople\$thumb")) { Write-Host 'Sertifika eklenemedi (izin verilmedi?). Kurulum durduruldu.' -ForegroundColor Red; exit 1 }
}
# 2) Dosyalari kalici klasore kopyala (seyrek paketin "dis konumu")
$dir = Join-Path $env:LOCALAPPDATA 'Kovan\ShellExt'
Get-AppxPackage -Name 'Kovan.StatScanMenu' -ErrorAction SilentlyContinue | Remove-AppxPackage -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Copy-Item (Join-Path $here 'StatScanMenu.dll'), (Join-Path $here 'StatScanMenuHost.exe') -Destination $dir -Force
# 3) Kovan.exe yolunu uzantinin okuyacagi yere yaz (yalniz HKCU)
New-Item -Path 'HKCU:\Software\Kovan\StatScanMenu' -Force | Out-Null
Set-ItemProperty -Path 'HKCU:\Software\Kovan\StatScanMenu' -Name 'ExePath' -Value $KovanExe
# 4) Seyrek paketi kaydet
try { Add-AppxPackage -Path (Join-Path $here 'StatScanMenu.msix') -ExternalLocation $dir -ErrorAction Stop }
catch {
  $msg = $_.Exception.Message
  Write-Host ('Paket kaydedilemedi: ' + $msg) -ForegroundColor Red
  if ($msg -match '\[ActivityId\]\s*([0-9a-fA-F-]{36})' -or $msg -match 'ActivityID\s+([0-9a-fA-F-]{36})') {
    Write-Host '--- Ayrintili kayit (Claude ye gonder) ---'
    try { Get-AppPackageLog -ActivityID $Matches[1] | ForEach-Object { $_.Message } | Select-String -Pattern 'error|fail|manifest|schema|invalid|0x' | Select-Object -First 40 | ForEach-Object { Write-Host $_.Line } } catch { Write-Host ('Kayit okunamadi: ' + $_.Exception.Message) }
  }
  exit 1
}
# 5) Gezgini yeniden baslat
Write-Host 'Windows Gezgini yeniden baslatiliyor...'
Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 800
if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer.exe }
Write-Host 'Tamam. Bir exe/jar/zip dosyasina sag tikla: "StatScan ile tara" ust menude gorunmeli.' -ForegroundColor Green
