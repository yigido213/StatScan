$ErrorActionPreference = 'Stop'
if ($PSScriptRoot -ne 'C:\KovanTools' -or $env:USERNAME -ne 'WDAGUtilityAccount') { throw 'Windows Sandbox only.' }

$logs = 'C:\KovanLogs'
$scratch = 'C:\KovanTelemetry'
$procmon = 'C:\KovanTools\Microsoft\Procmon64.exe'
$sysmon = 'C:\KovanTools\Microsoft\Sysmon64.exe'
$utf8 = New-Object Text.UTF8Encoding($false)
$events = Join-Path $logs 'events.ndjson'
$null = New-Item -ItemType Directory -Path $scratch

function Write-ToolStatus([string]$action, [string]$detail) {
    $entry = @{time=[DateTime]::UtcNow.ToString('o'); category='status'; action=$action; detail=$detail; source='bootstrap'}
    [IO.File]::AppendAllText($events, (($entry | ConvertTo-Json -Compress) + "`r`n"), $utf8)
}

# Smart App Control (uygulama denetimi ilkesi) Sandbox imajinda etkin olabilir; imzasiz araclari (FakeNet, DLL yukleyicisi) ve ornegi engeller.
# Sandbox gecici ve cevrimdisidir: ilkeyi burada kapatip CiTool ile yenile (yeniden baslatma gerekmez). collector.ps1 de ayni kontrolu yapar.
try {
    $ciKey = 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy'
    $ciState = $null
    try { $ciState = [int](Get-ItemProperty -Path $ciKey -Name VerifiedAndReputablePolicyState -ErrorAction Stop).VerifiedAndReputablePolicyState } catch { $ciState = $null }
    if ($null -ne $ciState -and $ciState -ne 0) {
        Set-ItemProperty -Path $ciKey -Name VerifiedAndReputablePolicyState -Value 0 -Type DWord -ErrorAction Stop
        $ciTool = Join-Path $env:windir 'System32\CiTool.exe'
        if (Test-Path -LiteralPath $ciTool) { & $ciTool -r 2>&1 | Out-Null }
        Start-Sleep -Milliseconds 700
        Write-ToolStatus 'app-control' ('Smart App Control disabled in guest (was state ' + $ciState + ').')
    }
} catch { Write-ToolStatus 'app-control-incomplete' $_.Exception.Message }

$relay = $null
$fake = $null
$fakeDir = $null
$fakeStop = Join-Path $scratch 'stop-fakenet.flag'
$captureState = @{ Process = $null; Stop = $null }
$pktmon = $false
try {
    $routes = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)
    $ipv6 = @(Get-NetRoute -DestinationPrefix '::/0' -ErrorAction SilentlyContinue)
    if ($routes.Count -or $ipv6.Count) { throw 'Unexpected default network route in guest.' }
    try {
        Set-NetFirewallProfile -Profile Domain,Private,Public -NotifyOnListen False
        $fakeImage = 'C:\KovanTelemetry\FakeNet\fakenet.exe'
        foreach ($direction in 'Inbound','Outbound') {
            New-NetFirewallRule -Name ('KovanGuestFakeNet'+$direction) -DisplayName ('Kovan guest FakeNet '+$direction) -Program $fakeImage -Direction $direction -Action Allow -Profile Domain,Private,Public | Out-Null
        }
        Write-ToolStatus 'fakenet-firewall' 'Guest-only FakeNet program rules enabled, listen notifications disabled.'
    } catch { Write-ToolStatus 'fakenet-firewall-incomplete' $_.Exception.Message }

    try {
        $loopback = Join-Path $scratch 'loopback.exe'
        $csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
        $source = Join-Path $scratch 'loopback.cs'
        Copy-Item -LiteralPath 'C:\KovanTools\sandbox-loopback.cs.txt' -Destination $source
        & $csc /nologo /target:exe ('/out:'+$loopback) $source | Out-Null
        if ($LASTEXITCODE) { throw 'Loopback compiler failed.' }
        & $loopback | ForEach-Object { Write-ToolStatus 'loopback' $_ }
        if ($LASTEXITCODE) { throw 'Guest loopback driver did not start.' }
        $nic = Get-NetAdapter | Where-Object InterfaceDescription -match 'KM-TEST' | Select-Object -First 1
        if (-not $nic) { throw 'No KM-TEST network adapter.' }
        New-NetIPAddress -InterfaceIndex $nic.ifIndex -IPAddress '192.0.2.10' -PrefixLength 24 -AddressFamily IPv4 | Out-Null
        Set-DnsClientServerAddress -InterfaceIndex $nic.ifIndex -ServerAddresses '192.0.2.10'
        $fakeDir = Join-Path $scratch 'FakeNet'
        Copy-Item -LiteralPath 'C:\KovanTools\FakeNet' -Destination $fakeDir -Recurse
        $cfg = Get-Content -LiteralPath (Join-Path $fakeDir 'configs\default.ini') -Raw
        $cfg = $cfg -replace '(?m)^(FixGateway|FixDNS|ModifyLocalDNS|StopDNSService|DumpHTTPPosts):[^\r\n]*','${1}: No'
        $cfg = $cfg -replace '(?m)^ResponseA:[^\r\n]*','ResponseA: 192.0.2.10'
        Set-Content -LiteralPath (Join-Path $fakeDir 'kovan.ini') -Encoding ASCII -Value $cfg
        $fake = Start-Process -FilePath (Join-Path $fakeDir 'fakenet.exe') -WorkingDirectory $fakeDir -ArgumentList @('-c','kovan.ini','-l','C:\KovanTelemetry\fakenet.log','-f',$fakeStop,'-v') -WindowStyle Hidden -PassThru
    } catch { Write-ToolStatus 'fakenet-unavailable' $_.Exception.Message }

    try {
        $xml = @'
<Sysmon schemaversion="4.90"><EventFiltering>
<ProcessCreate onmatch="exclude" />
<NetworkConnect onmatch="exclude" />
<FileCreate onmatch="exclude" />
<FileDeleteDetected onmatch="exclude" />
<RegistryEvent onmatch="exclude" />
<DnsQuery onmatch="exclude" />
<CreateRemoteThread onmatch="exclude" />
<ProcessTampering onmatch="exclude" />
<ProcessAccess onmatch="include"><TargetImage condition="end with">\lsass.exe</TargetImage></ProcessAccess>
</EventFiltering></Sysmon>
'@
        $sysmonCfg = Join-Path $scratch 'sysmon.xml'
        Set-Content -LiteralPath $sysmonCfg -Value $xml -Encoding ASCII
        & $sysmon -accepteula -i $sysmonCfg | Out-Null
        if ($LASTEXITCODE) { throw "Sysmon exit $LASTEXITCODE" }
        Write-ToolStatus 'sysmon' 'System Monitor installed in guest.'
    } catch { Write-ToolStatus 'sysmon-unavailable' $_.Exception.Message }

    $startProcmon = {
        try {
            $captureState.Process = Start-Process -FilePath $procmon -ArgumentList '/AcceptEula /Quiet /Minimized /BackingFile C:\KovanTelemetry\capture.pml' -WindowStyle Hidden -PassThru
            $ready = Start-Process -FilePath $procmon -ArgumentList '/WaitForIdle' -WindowStyle Hidden -PassThru
            if (-not $ready.WaitForExit(7000)) { Write-ToolStatus 'procmon-start-timeout' 'Procmon readiness could not be verified.' }
        } catch { Write-ToolStatus 'procmon-unavailable' $_.Exception.Message }
    }
    $stopProcmon = {
        if ($captureState.Process -and -not $captureState.Process.HasExited -and -not $captureState.Stop) {
            try { $captureState.Stop = Start-Process -FilePath $procmon -ArgumentList '/Terminate' -WindowStyle Hidden -PassThru }
            catch { Write-ToolStatus 'procmon-incomplete' $_.Exception.Message }
        }
    }
    try {
        pktmon.exe start --capture --pkt-size 0 --file-name C:\KovanTelemetry\network.etl --file-size 16 --log-mode circular | Out-Null
        $pktmon = $LASTEXITCODE -eq 0
        if (-not $pktmon) { Write-ToolStatus 'pktmon-unavailable' "Packet Monitor exit $LASTEXITCODE" }
    } catch { Write-ToolStatus 'pktmon-unavailable' $_.Exception.Message }

    $relay = Start-Job -ArgumentList $events -ScriptBlock {
        param([string]$destination)
        $encoding = New-Object Text.UTF8Encoding($false)
        $categories = @{1='process';3='network';8='behavior';10='behavior';11='file';12='registry';13='registry';14='registry';22='network';25='behavior';26='file'}
        $actions = @{1='process-start';3='socket';8='remote-thread';10='process-access';11='file-create';12='registry-object';13='registry-value';14='registry-rename';22='dns-query';25='process-tamper';26='file-delete'}
        $seen = 0L; $fakeReader = $null
        try {
            while ($true) {
                $batch = New-Object 'Collections.Generic.List[string]'
                $query = "*[System[EventRecordID > $seen]]"
                $rows = Get-WinEvent -LogName 'Microsoft-Windows-Sysmon/Operational' -FilterXPath $query -Oldest -MaxEvents 320 -ErrorAction SilentlyContinue
                foreach ($ev in $rows) {
                    $seen = [long]$ev.RecordId
                    if (-not $categories.ContainsKey([int]$ev.Id)) { continue }
                    $record = [xml]$ev.ToXml()
                    $d = @{}; foreach ($val in $record.Event.EventData.Data) { $d[$val.Name] = [string]$val.'#text' }
                    $detail = @($d['CommandLine'], $d['Details'], $d['GrantedAccess'], $d['QueryResults'], $d['Type']) | Where-Object { $_ }
                    $actor = if ($d['SourceProcessId']) { $d['SourceProcessId'] } else { $d['ProcessId'] }
                    $item = @{time=$ev.TimeCreated.ToUniversalTime().ToString('o');category=$categories[[int]$ev.Id];action=$actions[[int]$ev.Id];source='sysmon';pid=($actor -as [int]);parent=($d['ParentProcessId'] -as [int]);targetPid=($d['TargetProcessId'] -as [int]);image=($d['Image']+$d['SourceImage']);sourceIP=$d['SourceIp'];sourcePort=($d['SourcePort'] -as [int]);address=$d['DestinationIp'];port=($d['DestinationPort'] -as [int]);protocol=$d['Protocol'];host=($d['QueryName']+$d['DestinationHostname']);target=($d['TargetFilename']+$d['TargetObject']+$d['TargetImage']);detail=($detail -join ' | ')}
                    $batch.Add(($item | ConvertTo-Json -Compress))
                }
                if (-not $fakeReader -and (Test-Path -LiteralPath 'C:\KovanTelemetry\fakenet.log')) {
                    $inputFile = [IO.File]::Open('C:\KovanTelemetry\fakenet.log','Open','Read','ReadWrite')
                    $fakeReader = New-Object IO.StreamReader($inputFile)
                }
                for ($n=0; $fakeReader -and $n -lt 320; $n++) {
                    $line=$fakeReader.ReadLine(); if ($null -eq $line) { break }
                    if ($line -notmatch '\[(\s*(?:DNS Server|HTTPListener\d+|RawTCPListener|RawUDPListener|Diverter)\s*)\]\s*(.*)$') { continue }
                    $logger=$Matches[1].Trim(); $message=$Matches[2]
                    $item=@{time=[DateTime]::UtcNow.ToString('o');category='network';action='simulator-log';detail=$message;source='fakenet'}
                    if ($logger -eq 'HTTPListener443') { $item.protocol='HTTPS' }
                    elseif ($logger -eq 'HTTPListener80') { $item.protocol='HTTP' }
                    elseif ($logger -eq 'DNS Server') { $item.protocol='DNS' }
                    if ($message -match ' \((\d+)\) requested (TCP|UDP) (.+):(\d+)$') {
                        $item.action='connection-attempt';$item.pid=[int]$Matches[1];$item.protocol=$Matches[2];$item.address=$Matches[3];$item.port=[int]$Matches[4]
                    } elseif ($message -match 'Responding with') { $item.action='simulated-response' }
                    elseif ($logger -match '^HTTPListener' -and $message -match '^[A-Z]+\s+\S+\s+HTTP/') { $item.action='http-request' }
                    elseif ($logger -eq 'Diverter') { continue }
                    $batch.Add(($item | ConvertTo-Json -Compress))
                }
                if ($batch.Count) {
                    [IO.File]::AppendAllText($destination, (($batch -join "`r`n")+"`r`n"), $encoding)
                }
                Start-Sleep -Milliseconds 170
            }
        } finally { if ($fakeReader) { $fakeReader.Dispose() } }
    }
    $env:KOVAN_SANDBOX_PANEL = '1'
    & 'C:\KovanTools\collector.ps1' -BeforeSample $startProcmon -AfterSample $stopProcmon
} catch {
    Write-ToolStatus 'bootstrap-failed' $_.Exception.Message
} finally {
    if ($relay) { Stop-Job -Job $relay -ErrorAction SilentlyContinue; Remove-Job -Job $relay -Force -ErrorAction SilentlyContinue }
    if ($fake) {
        try {
            if (-not $fake.HasExited) {
                [IO.File]::WriteAllText($fakeStop, 'stop', $utf8)
                if (-not $fake.WaitForExit(9000)) { Write-ToolStatus 'fakenet-stop-timeout' 'FakeNet did not exit after the stop flag.' }
            }
            $capture = Get-ChildItem -LiteralPath $fakeDir -File -Filter 'packets*.pcap' | Select-Object -First 1
            if ($capture -and $capture.Length -gt 40 -and $capture.Length -le 24MB) {
                Copy-Item -LiteralPath $capture.FullName -Destination (Join-Path $logs 'fakenet.pcap')
                Write-ToolStatus 'fakenet-pcap' ('Captured bytes: ' + $capture.Length)
            } else { Write-ToolStatus 'fakenet-pcap-incomplete' 'FakeNet did not produce a nonempty capture within the size limit.' }
        } catch { Write-ToolStatus 'fakenet-pcap-incomplete' $_.Exception.Message }
        finally {
            if (-not $fake.HasExited) { Get-Process -Name fakenet -ErrorAction SilentlyContinue | Stop-Process -ErrorAction SilentlyContinue }
        }
    }
    if ($pktmon) {
        try {
            pktmon.exe stop | Out-Null
            pktmon.exe etl2pcap C:\KovanTelemetry\network.etl --out C:\KovanTelemetry\network.pcapng | Out-Null
            $captureFile = Get-Item -LiteralPath 'C:\KovanTelemetry\network.pcapng' -ErrorAction Stop
            if ($captureFile.Length -gt 0 -and $captureFile.Length -le 24MB) { Copy-Item -LiteralPath $captureFile.FullName -Destination $logs }
        } catch { Write-ToolStatus 'pktmon-incomplete' $_.Exception.Message }
    }
    if ($captureState.Process) {
        try {
            & $stopProcmon
            $capturePath = 'C:\KovanTelemetry\capture.pml'
            $csvPath = 'C:\KovanTelemetry\queries.csv'
            if ($captureState.Stop) { $null = $captureState.Stop.WaitForExit(8000) }
            if ($captureState.Process.WaitForExit(8000) -and (Test-Path -LiteralPath $capturePath) -and (Get-Item -LiteralPath $capturePath).Length -le 96MB) {
                $export = Start-Process -FilePath $procmon -ArgumentList "/Quiet /OpenLog $capturePath /SaveAs $csvPath" -WindowStyle Hidden -PassThru
                if ($export.WaitForExit(12000) -and (Test-Path -LiteralPath $csvPath) -and (Get-Item -LiteralPath $csvPath).Length -le 48MB) {
                    $sampleResult = Get-Content -LiteralPath (Join-Path $logs 'result.json') -Raw | ConvertFrom-Json
                    $sampleRootPid = [int]$sampleResult.sample.rootPid
                    if ($sampleRootPid -gt 0) {
                        $queries = Import-Csv -LiteralPath $csvPath | Where-Object {
                            $_.PID -eq [string]$sampleRootPid -and $_.Operation -match '^Reg(Query|Open)' -and
                            $_.Path -match '\\(VBOX|VMware|Virtual Machine\\Guest|Hyper-V)'
                        } | Select-Object -First 30
                        foreach ($query in $queries) {
                            $line = @{time=[DateTime]::UtcNow.ToString('o');category='behavior';source='procmon';action='registry-query';pid=$sampleRootPid;target=$query.Path;detail=$query.Operation+' '+$query.Result}
                            [IO.File]::AppendAllText($events, (($line | ConvertTo-Json -Compress)+"`r`n"), $utf8)
                        }
                    }
                } else { Write-ToolStatus 'procmon-incomplete' 'Procmon CSV export did not finish within its size or time limit.' }
            } else { Write-ToolStatus 'procmon-incomplete' 'Procmon capture could not be analyzed within its size or time limit.' }
        } catch { Write-ToolStatus 'procmon-incomplete' $_.Exception.Message }
    }
    [IO.File]::WriteAllText((Join-Path $logs 'panel-done.flag'), 'done', $utf8)
}
