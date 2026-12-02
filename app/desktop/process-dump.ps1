param([ValidateSet('list','capture','regions')][string]$Mode)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
    $exePath = [IO.Path]::GetFullPath($env:KOVAN_DUMP_IMAGE)
    $currentSession = [Diagnostics.Process]::GetCurrentProcess().SessionId
    if ($Mode -eq 'list') {
        $rows = @(foreach ($candidate in [Diagnostics.Process]::GetProcessesByName([IO.Path]::GetFileNameWithoutExtension($exePath))) {
            try {
                if ($candidate.SessionId -eq $currentSession -and $candidate.MainModule.FileName -eq $exePath) {
                    [pscustomobject]@{ id = $candidate.Id; started = $candidate.StartTime.ToFileTimeUtc().ToString() }
                }
            } catch { continue } finally { $candidate.Dispose() }
        })
        ConvertTo-Json -InputObject $rows -Compress
        return
    }
    Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.ComponentModel;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

public static class KovanDiagnosticDump {
    [StructLayout(LayoutKind.Sequential)]
    struct MemoryInformation {
        public IntPtr BaseAddress;
        public IntPtr AllocationBase;
        public uint AllocationProtect;
        public int Alignment;
        public UIntPtr RegionSize;
        public uint State;
        public uint Protect;
        public uint Type;
    }

    public sealed class Region {
        public string address { get; set; }
        public ulong size { get; set; }
        public string type { get; set; }
        public string protection { get; set; }
    }

    [DllImport("kernel32.dll", SetLastError=true)]
    static extern SafeProcessHandle OpenProcess(uint access, bool inherit, int processId);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool QueryFullProcessImageName(SafeProcessHandle process, uint flags, StringBuilder name, ref int length);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetProcessTimes(SafeProcessHandle process, out long created, out long exited, out long kernel, out long user);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern UIntPtr VirtualQueryEx(SafeProcessHandle process, IntPtr address, out MemoryInformation info, UIntPtr length);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool ReadProcessMemory(SafeProcessHandle process, IntPtr address, [Out] byte[] buffer, UIntPtr size, out UIntPtr read);

    static void Verify(SafeProcessHandle process, long expectedStart, string expectedImage) {
        if (process.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
        int length = 32768;
        var image = new StringBuilder(length);
        long created, exited, kernel, user;
        if (!QueryFullProcessImageName(process, 0, image, ref length) ||
            !GetProcessTimes(process, out created, out exited, out kernel, out user)) throw new Win32Exception();
        if (exited != 0 || created != expectedStart || !String.Equals(expectedImage, image.ToString(), StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Process changed. Refresh the process list.");
    }

    public static Region[] FindRegions(int id, long expectedStart, string expectedImage) {
        if (IntPtr.Size != 8) throw new PlatformNotSupportedException("64-bit Windows PowerShell required.");
        using (var process = OpenProcess(0x0400, false, id)) {
            Verify(process, expectedStart, expectedImage);
            var results = new List<Region>();
            var length = (UIntPtr)Marshal.SizeOf(typeof(MemoryInformation));
            long address = 0;
            while (true) {
                MemoryInformation info;
                var returned = VirtualQueryEx(process, new IntPtr(address), out info, length);
                if (returned == UIntPtr.Zero) {
                    int error = Marshal.GetLastWin32Error();
                    if (error == 87 && address != 0) break; // End of the user-mode address space.
                    throw new Win32Exception(error);
                }
                long start = info.BaseAddress.ToInt64();
                long next = checked(start + (long)info.RegionSize.ToUInt64());
                if (next <= address) throw new InvalidOperationException("Invalid memory region size.");
                address = next;
                uint protection = info.Protect & 0xff;
                if (info.State != 0x1000 || (info.Type != 0x20000 && info.Type != 0x40000) ||
                    (protection != 0x10 && protection != 0x20 && protection != 0x40 && protection != 0x80)) continue;
                string access = protection == 0x10 ? "X" : protection == 0x20 ? "RX" : protection == 0x40 ? "RWX" : "RX/COW";
                results.Add(new Region {
                    address = "0x" + start.ToString("X"),
                    size = info.RegionSize.ToUInt64(),
                    type = info.Type == 0x20000 ? "MEM_PRIVATE" : "MEM_MAPPED",
                    protection = access + ((info.Protect & 0x100) != 0 ? " + GUARD" : "")
                });
                if (results.Count == 500) break;
            }
            Verify(process, expectedStart, expectedImage);
            return results.ToArray();
        }
    }

    const uint MaxPeSize = 512 * 1024 * 1024;

    static void CopyImage(SafeProcessHandle process, IntPtr image, uint rva, uint size, byte[] buffer, Stream output) {
        var infoSize = (UIntPtr)Marshal.SizeOf(typeof(MemoryInformation));
        while (size > 0) {
            var address = new IntPtr(checked(image.ToInt64() + rva));
            MemoryInformation info;
            if (VirtualQueryEx(process, address, out info, infoSize) == UIntPtr.Zero) throw new Win32Exception();
            long end = checked(info.BaseAddress.ToInt64() + (long)info.RegionSize.ToUInt64());
            long available = end - address.ToInt64();
            if (info.AllocationBase != image || info.Type != 0x1000000 || info.State != 0x1000 ||
                (info.Protect & 0x101) != 0 || available <= 0)
                throw new IOException("Unreadable image range at RVA 0x" + rva.ToString("X") + ".");
            uint count = (uint)Math.Min(available, Math.Min(size, (uint)buffer.Length));
            UIntPtr read;
            if (!ReadProcessMemory(process, address, buffer, (UIntPtr)count, out read)) throw new Win32Exception();
            if (read.ToUInt64() != count) throw new IOException("Incomplete PE image read.");
            output.Write(buffer, 0, (int)count);
            rva += count;
            size -= count;
        }
    }

    static void WriteImage(SafeProcessHandle process, IntPtr image, uint mappedSize, Stream file) {
        var buffer = new byte[64 * 1024];
        using (var headers = new MemoryStream()) {
            CopyImage(process, image, 0, 64, buffer, headers);
            byte[] header = headers.GetBuffer();
            uint pe = BitConverter.ToUInt32(header, 0x3c);
            if (BitConverter.ToUInt16(header, 0) != 0x5a4d || pe < 64 || pe > 65536 || pe + 88 > mappedSize)
                throw new InvalidDataException("Invalid DOS or PE header.");

            CopyImage(process, image, 64, pe + 88 - 64, buffer, headers);
            header = headers.GetBuffer();
            int optional = (int)pe + 24;
            int sectionCount = BitConverter.ToUInt16(header, (int)pe + 6);
            int optionalSize = BitConverter.ToUInt16(header, (int)pe + 20);
            int magic = BitConverter.ToUInt16(header, optional);
            int directoryStart = magic == 0x10b ? 96 : 112;
            uint imageSize = BitConverter.ToUInt32(header, optional + 56);
            uint headerSize = BitConverter.ToUInt32(header, optional + 60);
            int sectionTable = optional + optionalSize;
            if (BitConverter.ToUInt32(header, (int)pe) != 0x4550 ||
                (magic != 0x10b && magic != 0x20b) || optionalSize < directoryStart ||
                sectionCount < 1 || sectionCount > 96 || sectionTable + sectionCount * 40 > headerSize ||
                headerSize > 1024 * 1024 || headerSize > imageSize || imageSize > mappedSize || imageSize > MaxPeSize)
                throw new InvalidDataException("Invalid PE layout.");

            CopyImage(process, image, pe + 88, headerSize - pe - 88, buffer, headers);
            header = headers.GetBuffer();
            // The on-disk checksum and certificate are invalid for a memory snapshot.
            Array.Clear(header, optional + 64, 4);
            if (optionalSize >= directoryStart + 40 && BitConverter.ToUInt32(header, optional + directoryStart - 4) > 4)
                Array.Clear(header, optional + directoryStart + 32, 8);
            file.Write(header, 0, (int)headerSize);
            var written = new List<Tuple<uint, uint>>();
            for (int i = 0; i < sectionCount; i++) {
                int section = sectionTable + i * 40;
                uint virtualSize = BitConverter.ToUInt32(header, section + 8);
                uint rva = BitConverter.ToUInt32(header, section + 12);
                uint rawSize = BitConverter.ToUInt32(header, section + 16);
                uint rawOffset = BitConverter.ToUInt32(header, section + 20);
                if (rawSize == 0) continue;
                uint count = virtualSize == 0 ? rawSize : Math.Min(virtualSize, rawSize);
                if (rva < headerSize || (ulong)rva + count > imageSize ||
                    rawOffset < headerSize || (ulong)rawOffset + rawSize > MaxPeSize)
                    throw new InvalidDataException("Invalid PE section range.");
                uint end = rawOffset + rawSize;
                if (written.Exists(range => rawOffset < range.Item2 && range.Item1 < end))
                    throw new InvalidDataException("Overlapping PE section offsets.");
                written.Add(Tuple.Create(rawOffset, end));
                file.Position = rawOffset;
                CopyImage(process, image, rva, count, buffer, file);
                if (file.Length < end) file.SetLength(end);
            }
        }
    }

    public static void Capture(int id, long expectedStart, string expectedImage, string output) {
        if (IntPtr.Size != 8) throw new PlatformNotSupportedException("64-bit Windows PowerShell required.");
        using (var process = OpenProcess(0x0410, false, id)) {
            Verify(process, expectedStart, expectedImage);
            IntPtr image;
            uint mappedSize;
            using (var target = Process.GetProcessById(id)) {
                var module = target.MainModule;
                image = module.BaseAddress;
                mappedSize = (uint)module.ModuleMemorySize;
            }
            Verify(process, expectedStart, expectedImage);
            using (var file = new FileStream(output, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                WriteImage(process, image, mappedSize, file);
                Verify(process, expectedStart, expectedImage);
                file.Flush(true);
            }
        }
    }
}
'@
    if ($Mode -eq 'regions') {
        $regions = [KovanDiagnosticDump]::FindRegions([int]$env:KOVAN_DUMP_PID, [long]$env:KOVAN_DUMP_STARTED, $exePath)
        ConvertTo-Json -InputObject $regions -Compress
        return
    }
    [KovanDiagnosticDump]::Capture([int]$env:KOVAN_DUMP_PID, [long]$env:KOVAN_DUMP_STARTED, $exePath, $env:KOVAN_DUMP_TEMP)
} catch {
    [Console]::Error.WriteLine($_.Exception.GetBaseException().Message)
    exit 1
}
