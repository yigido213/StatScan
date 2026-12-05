$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class KovanRestartManager
{
    [StructLayout(LayoutKind.Sequential)]
    internal struct UniqueProcess
    {
        public int Id;
        public System.Runtime.InteropServices.ComTypes.FILETIME Started;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    internal struct ProcessInfo
    {
        public UniqueProcess Process;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string Application;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string Service;
        public uint Type;
        public uint Status;
        public uint Session;
        [MarshalAs(UnmanagedType.Bool)] public bool Restartable;
    }

    [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
    private static extern int RmStartSession(out uint handle, uint flags, StringBuilder key);

    [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
    private static extern int RmRegisterResources(uint handle, uint files,
        [MarshalAs(UnmanagedType.LPArray, ArraySubType = UnmanagedType.LPWStr)] string[] names,
        uint applications, IntPtr processes, uint services, IntPtr serviceNames);

    [DllImport("rstrtmgr.dll")]
    private static extern int RmGetList(uint handle, out uint needed, ref uint count,
        [In, Out] ProcessInfo[] entries, ref uint rebootReasons);

    [DllImport("rstrtmgr.dll")]
    private static extern int RmEndSession(uint handle);

    public sealed class Holder
    {
        public int pid { get; set; }
        public string application { get; set; }
        public string service { get; set; }
    }

    private static void Check(int code)
    {
        if (code != 0) throw new Win32Exception(code);
    }

    public static Holder[] Find(string filename)
    {
        const int MoreData = 234;
        uint handle;
        Check(RmStartSession(out handle, 0, new StringBuilder(33)));
        try
        {
            Check(RmRegisterResources(handle, 1, new string[] { filename }, 0, IntPtr.Zero, 0, IntPtr.Zero));
            uint needed, count = 0, reasons = 0;
            int status = RmGetList(handle, out needed, ref count, null, ref reasons);
            if (status == 0) return new Holder[0];
            for (int attempt = 0; status == MoreData && attempt < 3; attempt++)
            {
                if (needed == 0 || needed > 32768) throw new InvalidOperationException("Unexpected process count.");
                var entries = new ProcessInfo[needed];
                count = needed;
                status = RmGetList(handle, out needed, ref count, entries, ref reasons);
                if (status != 0) continue;
                var holders = new Holder[count];
                for (int i = 0; i < count; i++)
                    holders[i] = new Holder {
                        pid = entries[i].Process.Id,
                        application = entries[i].Application,
                        service = entries[i].Service
                    };
                return holders;
            }
            Check(status);
            return new Holder[0];
        }
        finally { RmEndSession(handle); }
    }
}
'@

$holders = [KovanRestartManager]::Find($env:KOVAN_FILE_HOLDER_PATH)
@{ holders = @($holders) } | ConvertTo-Json -Compress -Depth 4
