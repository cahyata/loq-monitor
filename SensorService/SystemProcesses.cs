// LOQ Monitor | SystemProcesses (one quick read of every running process)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Diagnostics;
using System.Runtime.InteropServices;

/// <summary>
/// Reads the name, CPU time and private memory of every process with one system call, the one Task Manager's figures
/// come from. It takes a few milliseconds and opens no process, so protected processes are listed too. The WMI
/// performance counters give the same figures but can take seconds on a busy machine.
/// </summary>
static class SystemProcesses
{
    const int SystemProcessInformation = 5;
    const int LengthMismatch = unchecked((int)0xC0000004);

    // Offsets in SYSTEM_PROCESS_INFORMATION for a 64-bit process, the only kind this service is built as.
    const int PrivateWorkingSet = 8, UserTime = 40, KernelTime = 48, NameLength = 56, NameBuffer = 64, ProcessId = 80;

    [DllImport("ntdll.dll")]
    static extern int NtQuerySystemInformation(int infoClass, IntPtr buffer, int length, out int needed);

    /// <summary>
    /// The running processes except the idle one. CPU time is a running total and <c>At</c> is the time of this read,
    /// both in units of 100 ns. Names have no ".exe".
    /// </summary>
    public static ProcessCounters[] Read()
    {
        var size = 1 << 20;
        while (true)
        {
            var buffer = Marshal.AllocHGlobal(size);
            try
            {
                var at = Stopwatch.GetTimestamp() * (TimeSpan.TicksPerSecond / (double)Stopwatch.Frequency);
                var status = NtQuerySystemInformation(SystemProcessInformation, buffer, size, out var needed);
                if (status == LengthMismatch) { size = Math.Max(needed, size) + (1 << 16); continue; }   // room for new processes
                if (status != 0) throw new InvalidOperationException($"Reading the process list failed (0x{status:X8})");
                return Parse(buffer, at);
            }
            finally { Marshal.FreeHGlobal(buffer); }
        }
    }

    static ProcessCounters[] Parse(IntPtr buffer, double at)
    {
        var rows = new List<ProcessCounters>(512);
        for (var entry = buffer; ;)
        {
            var pid = (int)Marshal.ReadIntPtr(entry, ProcessId);
            if (pid != 0)
            {
                var chars = Marshal.ReadInt16(entry, NameLength) / 2;
                var name = chars > 0 ? Marshal.PtrToStringUni(Marshal.ReadIntPtr(entry, NameBuffer), chars) : "";
                if (name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) name = name[..^4];
                rows.Add(new ProcessCounters(pid, name,
                    Marshal.ReadInt64(entry, UserTime) + Marshal.ReadInt64(entry, KernelTime),
                    at,
                    Marshal.ReadInt64(entry, PrivateWorkingSet)));
            }
            var next = Marshal.ReadInt32(entry);
            if (next == 0) return rows.ToArray();
            entry += next;
        }
    }
}
