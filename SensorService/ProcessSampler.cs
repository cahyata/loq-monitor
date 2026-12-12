// LOQ Monitor | ProcessSampler (the programs that use the most CPU, memory, GPU, disk and network)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Management;

/// <summary>
/// Ranks programs by CPU, memory, GPU, disk and network use. CPU, memory and GPU come from the Windows performance
/// counters, which a single WMI query returns for every process; disk and network use come from <see cref="KernelTracer"/>.
/// The scan costs a few hundred milliseconds, so it runs only while a client has asked for it and then every
/// three seconds.
/// Instances of one program (for example the many processes of a browser) are added together.
/// </summary>
sealed class ProcessSampler : IOnDemand, IDisposable
{
    const int FirstDelayMs = 150, EveryMs = 3000;
    // Quieter programs are left out: below about 5 KB/s on a drive, which would show as zero, and 1 KB/s on the network.
    const double MinDiskPerSecond = 0.005 * 1048576, MinNetPerSecond = 1000;

    readonly object _gate = new();
    readonly ProgramRanking _ranking = new(Environment.ProcessorCount);
    Timer? _timer;
    int _demand, _busy, _rescan;
    volatile ProcessInfo? _latest;
    volatile KernelTracer? _tracer;

    public ProcessInfo? Current => _latest;

    /// <summary>Raised when the first process ranking or full program list becomes available.</summary>
    public event Action? Ready;

    /// <summary>While wanted, each scan also lists every running program, not only the top ten of each measure.</summary>
    public ProgramListDemand ListDemand { get; }

    public ProcessSampler() => ListDemand = new ProgramListDemand(this, RequestFullList);

    public void Acquire()
    {
        lock (_gate)
        {
            if (_demand++ == 0) _tracer = KernelTracer.Start();
            _timer ??= new Timer(_ => Sample(), null, 0, Timeout.Infinite);
        }
    }

    public void Release()
    {
        lock (_gate)
        {
            if (_demand > 0) _demand--;
            if (_demand == 0)
            {
                _timer?.Dispose(); _timer = null;
                _latest = null;
                _tracer?.Dispose(); _tracer = null;
                _ranking.Reset();
                Volatile.Write(ref _rescan, 0);
            }
        }
    }

    /// <summary>If the sampler is already running for top-10 stats, scan now so the full list appears without waiting.</summary>
    void RequestFullList()
    {
        lock (_gate)
        {
            if (_demand == 0 || _latest is null || _latest.All is not null) return;
            if (Volatile.Read(ref _busy) == 1) Volatile.Write(ref _rescan, 1);
            else _timer?.Change(0, Timeout.Infinite);
        }
    }

    void Sample()
    {
        if (Interlocked.Exchange(ref _busy, 1) == 1) return;   // the last scan is still running
        var notify = false;
        try
        {
            var next = Scan();
            if (next is not null)
            {
                lock (_gate)
                {
                    if (_demand > 0)
                    {
                        var prev = _latest;
                        _latest = next;
                        notify = prev is null || (prev.All is null && next.All is not null);
                    }
                }
            }
        }
        catch { /* keep the previous result */ }
        finally
        {
            Volatile.Write(ref _busy, 0);
            lock (_gate)
            {
                if (_demand > 0 && _timer is not null)
                {
                    var delay = Interlocked.Exchange(ref _rescan, 0) == 1 ? 0 : _latest is null ? FirstDelayMs : EveryMs;
                    _timer.Change(delay, Timeout.Infinite);
                }
            }
        }
        if (notify) Ready?.Invoke();
    }

    /// <summary>
    /// The formatted counter classes give unreliable CPU figures when a fresh query asks for them, so this reads the
    /// raw counters, which are running totals, and divides the change by the time between two scans. The first scan
    /// has nothing to compare with and returns null.
    /// </summary>
    ProcessInfo? Scan()
    {
        var gpuTask = Task.Run(ReadGpuCounters);
        var proc = ReadProcessCounters();
        var gpu = gpuTask.GetAwaiter().GetResult();
        return _ranking.Update(proc, gpu, ScanTraffic, ListDemand.Wanted);
    }

    static ProcessCounters[] ReadProcessCounters()
    {
        var rows = new List<ProcessCounters>();
        using var s = new ManagementObjectSearcher(@"root\CIMV2",
            "SELECT Name, IDProcess, PercentProcessorTime, WorkingSetPrivate, Timestamp_Sys100NS FROM Win32_PerfRawData_PerfProc_Process");
        foreach (ManagementObject o in s.Get())
        {
            using (o)
            {
                rows.Add(new ProcessCounters(
                    Convert.ToInt32(o["IDProcess"]),
                    o["Name"]?.ToString() ?? "",
                    Convert.ToDouble(o["PercentProcessorTime"]),
                    Convert.ToDouble(o["Timestamp_Sys100NS"]),
                    Convert.ToDouble(o["WorkingSetPrivate"])));
            }
        }
        return rows.ToArray();
    }

    static GpuEngineCounters[]? ReadGpuCounters()
    {
        try
        {
            var rows = new List<GpuEngineCounters>();
            using var g = new ManagementObjectSearcher(@"root\CIMV2",
                "SELECT Name, UtilizationPercentage, Timestamp_Sys100NS FROM Win32_PerfRawData_GPUPerformanceCounters_GPUEngine WHERE UtilizationPercentage > 0");   // the counter is a running total, so an engine that was never used cannot be busy now; this skips about 85 % of the rows
            foreach (ManagementObject o in g.Get())
            {
                using (o)
                {
                    rows.Add(new GpuEngineCounters(
                        o["Name"]?.ToString() ?? "",
                        Convert.ToDouble(o["UtilizationPercentage"]),
                        Convert.ToDouble(o["Timestamp_Sys100NS"])));
                }
            }
            return rows.ToArray();
        }
        catch { return null; /* no GPU counters on this machine */ }
    }

    /// <summary>The programs that moved the most data on the drives and on the network since the last scan, or nulls without a trace.</summary>
    (DiskRow[]? Disk, NetRow[]? Network) ScanTraffic(IReadOnlyDictionary<int, string> nameOfPid, IReadOnlyDictionary<string, int> processCount, int top)
    {
        if (_tracer is not { } tracer) return (null, null);
        var (disk, network) = tracer.Drain(nameOfPid, (MinDiskPerSecond, top), (MinNetPerSecond, top));
        static float MiBs(double bytes) => (float)Math.Round(bytes / 1048576, 2);
        static double MiB(long bytes) => Math.Round(bytes / 1048576.0, 1);
        return (
            disk.Select(r => new DiskRow(r.Name, processCount.GetValueOrDefault(r.Name, 1),
                MiBs(r.InPerSecond), MiBs(r.OutPerSecond), MiB(r.InTotal), MiB(r.OutTotal))).ToArray(),
            network.Select(r => new NetRow(r.Name, processCount.GetValueOrDefault(r.Name, 1),
                Math.Round(r.InPerSecond), Math.Round(r.OutPerSecond))).ToArray());
    }

    public void Dispose() { lock (_gate) { _timer?.Dispose(); _timer = null; _tracer?.Dispose(); _tracer = null; } }
}
