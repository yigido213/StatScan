[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$localData = [Environment]::GetFolderPath('LocalApplicationData')
$root = Join-Path $localData 'Kovan\MalwareSandbox'
$tools = Join-Path $root 'Tools'
$staging = Join-Path $root ('setup-' + [Guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $staging -Force

function Save-OfficialArchive($Url, $Path) {
    $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
    & $curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 180 --output $Path $Url
    if ($LASTEXITCODE -ne 0) { throw "Could not download $Url (curl exit code $LASTEXITCODE)." }
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash
}

try {
    $suiteUrl = 'https://download.sysinternals.com/files/SysinternalsSuite.zip'
    $fakeNetUrl = 'https://github.com/mandiant/flare-fakenet-ng/releases/download/v3.5/fakenet3.5.zip'
    $fakeNetReleaseTag = 'v3.5'
    $fakeNetReleaseCommit = '82c01b00f8da2f29fc4ae77c6f5546bb26dd8904'
    # No publisher checksum is available. Pin the archive first obtained from this release.
    $fakeNetArchivePin = '89D85290A570EF509B40137B6CF61895DA1CEBFE8B5CBE2882639461149EF7BC'
    $suiteZip = Join-Path $staging 'SysinternalsSuite.zip'
    $fakeNetZip = Join-Path $staging 'fakenet3.5.zip'
    $suiteHash = Save-OfficialArchive $suiteUrl $suiteZip
    $fakeNetHash = Save-OfficialArchive $fakeNetUrl $fakeNetZip
    if ($fakeNetHash -ne $fakeNetArchivePin) {
        throw 'FakeNet-NG v3.5 archive SHA-256 does not match the local pin.'
    }

    $suite = Join-Path $staging 'Microsoft'
    $fakeNet = Join-Path $staging 'FakeNet'
    Expand-Archive -LiteralPath $suiteZip -DestinationPath $suite
    Expand-Archive -LiteralPath $fakeNetZip -DestinationPath $fakeNet

    $verifiedTools = foreach ($fileName in @('Procmon64.exe', 'Autorunsc64.exe', 'Sysmon64.exe')) {
        $path = Join-Path $suite $fileName
        $signature = Get-AuthenticodeSignature -LiteralPath $path
        if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(?:^|, )O=Microsoft Corporation(?:,|$)') {
            throw "Authenticode verification failed for $fileName ($($signature.Status))."
        }
        [ordered]@{
            name = $fileName
            version = (Get-Item -LiteralPath $path).VersionInfo.FileVersion
            sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash
            signer = $signature.SignerCertificate.Subject
        }
    }

    $fakeNetExe = @(Get-ChildItem -LiteralPath $fakeNet -Recurse -File -Filter 'fakenet.exe')
    if ($fakeNetExe.Count -ne 1) { throw 'The FakeNet archive must contain exactly one fakenet.exe.' }
    $fakeNetSignature = Get-AuthenticodeSignature -LiteralPath $fakeNetExe[0].FullName
    $manifest = [ordered]@{
        sysinternals = [ordered]@{ url = $suiteUrl; archiveSha256 = $suiteHash; tools = @($verifiedTools) }
        fakeNet = [ordered]@{
            url = $fakeNetUrl
            version = '3.5'
            releaseTag = $fakeNetReleaseTag
            releaseCommit = $fakeNetReleaseCommit
            archiveSha256 = $fakeNetHash
            archiveSha256Verification = 'local-pin'
            publisherArchiveSha256 = $null
            exeSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $fakeNetExe[0].FullName).Hash
            signatureStatus = [string]$fakeNetSignature.Status
        }
    }

    $null = New-Item -ItemType Directory -Path $tools -Force
    $install = Join-Path $tools ([Guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path $install
    $null = New-Item -ItemType Directory -Path (Join-Path $install 'Microsoft')
    foreach ($tool in $verifiedTools) {
        Copy-Item -LiteralPath (Join-Path $suite $tool.name) -Destination (Join-Path $install 'Microsoft')
    }
    Copy-Item -LiteralPath $fakeNetExe[0].DirectoryName -Destination (Join-Path $install 'FakeNet') -Recurse
    $manifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $install 'provenance.json') -Encoding UTF8
    Write-Output $install
} finally {
    $resolved = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($staging)
    $prefix = [IO.Path]::GetFullPath($root).TrimEnd('\') + '\setup-'
    if ($resolved.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
