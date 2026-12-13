// LOQ Monitor | Tests for reading the running processes from Windows
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Diagnostics;
using Xunit;

public class SystemProcessesTests
{
    [Fact]
    public void Lists_this_process_with_its_name_and_private_memory()
    {
        using var self = Process.GetCurrentProcess();

        var row = Assert.Single(SystemProcesses.Read(), r => r.Pid == self.Id);

        Assert.Equal(self.ProcessName, row.Instance);   // without ".exe", as the kernel trace names programs
        Assert.InRange(row.PrivateBytes, 1024 * 1024, self.WorkingSet64 * 2.0);
    }

    [Fact]
    public void Cpu_time_and_clock_are_running_totals_in_the_same_unit()
    {
        var pid = Environment.ProcessId;
        var before = SystemProcesses.Read().Single(r => r.Pid == pid);

        var watch = Stopwatch.StartNew();
        while (watch.ElapsedMilliseconds < 200) { }   // keeps one core busy
        var after = SystemProcesses.Read().Single(r => r.Pid == pid);

        var share = (after.CpuRaw - before.CpuRaw) / (after.At - before.At);
        Assert.InRange(share, 0.3, Environment.ProcessorCount + 0.5);
    }

    [Fact]
    public void Leaves_out_the_idle_process()
    {
        Assert.DoesNotContain(SystemProcesses.Read(), r => r.Pid == 0);
    }
}
