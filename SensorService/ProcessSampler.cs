// LOQ Monitor | ProcessSampler (the programs that use the most CPU, memory, GPU, disk and network)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Diagnostics;

/// <summary>
/// Ranks programs by CPU, memory, GPU, disk and network use. CPU and memory come from <see cref="SystemProcesses"/>, GPU
/// from the Windows performance counters, and disk and network use from <see cref="KernelTracer"/>.
/// The scan runs only while a client has asked for it and then every three seconds.
/// Instances of one program (for example the many processes of a browser) are added together.
/// </summary>
sealed class ProcessSampler : IOnDemand, IDisposable
{
    const int FirstDelayMs = 150, EveryMs = 3000;
    // Quieter programs are left out: below about 5 KB/s on a drive, which would show as zero, and 1 KB/s on the network.
    const double MinDiskPerSecond = 0.005 * 1048576, MinNetPerSecond = 1000;

    readonly object _gate = new();
    readonly ProgramRanking _ranking = new(Environment.ProcessorCount);
    readonly CountedDemand _demand;
    Timer? _timer;
    int _busy, _rescan;
    volatile ProcessInfo? _latest;
    volatile KernelTracer? _tracer;

    public ProcessInfo? Current => _latest;

    /// <summary>Raised when the first process ranking or full program list becomes available.</summary>
    public event Action? Ready;

    /// <summary>While wanted, each scan also lists every running program, not only the top ten of each measure.</summary>
    public ProgramListDemand ListDemand { get; }

    public ProcessSampler()
    {
        _demand = new CountedDemand(_gate,
            start: () =>
            {
                _tracer = KernelTracer.Start();
                _timer ??= new Timer(_ => Sample(), null, 0, Timeout.Infinite);
            },
            stop: () =>
            {
                _timer?.Dispose(); _timer = null;
                _latest = null;
                _tracer?.Dispose(); _tracer = null;
                _ranking.Reset();
                Volatile.Write(ref _rescan, 0);
            });
        ListDemand = new ProgramListDemand(this, RequestFullList);
    }

    public void Acquire() => _demand.Acquire();

    public void Release() => _demand.Release();

    /// <summary>If the sampler is already running for top-10 stats, scan now so the full list appears without waiting.</summary>
    void RequestFullList()
    {
        lock (_gate)
        {
            if (!_demand.Wanted || _latest is null || _latest.All is not null) return;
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
                    if (_demand.Wanted)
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
                if (_demand.Wanted && _timer is not null)
                {
                    var delay = Interlocked.Exchange(ref _rescan, 0) == 1 ? 0 : _latest is null ? FirstDelayMs : EveryMs;
                    _timer.Change(delay, Timeout.Infinite);
                }
            }
        }
        if (notify) Ready?.Invoke();
    }

    /// <summary>
    /// CPU and GPU times are running totals, so their use is the change divided by the time between two scans. The first
    /// scan has nothing to compare with and returns null.
    /// </summary>
    ProcessInfo? Scan()
    {
        var gpuTask = Task.Run(ReadGpuCounters);
        var proc = SystemProcesses.Read();
        var gpu = gpuTask.GetAwaiter().GetResult();
        return _ranking.Update(proc, gpu, ScanTraffic, ListDemand.Wanted);
    }

    // Read straight from the performance counters: about 3 ms a scan against 40 to 80 ms through WMI. The first
    // read takes about a second while Windows loads the counter set, so the service starts it in the background.
    static readonly PerformanceCounterCategory GpuEngine = new("GPU Engine");

    /// <summary>Loads the GPU counter set ahead of the first scan.</summary>
    public static void WarmGpuCounters() => ReadGpuCounters();

    static GpuEngineCounters[]? ReadGpuCounters()
    {
        try
        {
            var rows = new List<GpuEngineCounters>();
            foreach (InstanceData engine in GpuEngine.ReadCategory()["Utilization Percentage"].Values)
            {
                // The counter is a running total, so an engine that was never used cannot be busy now; this skips about 85 % of the rows.
                if (engine.RawValue <= 0) continue;
                rows.Add(new GpuEngineCounters(engine.InstanceName, engine.RawValue, engine.Sample.TimeStamp100nSec));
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
