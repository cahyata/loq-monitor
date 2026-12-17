// LOQ Monitor | ProgramRanking (turns raw process and GPU counters into ranked program lists)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Text.RegularExpressions;

record ProcessCounters(int Pid, string Instance, double CpuRaw, double At, double PrivateBytes);
record GpuEngineCounters(string Instance, double BusyRaw, double At);

/// <summary>
/// Turns raw Windows performance counter rows into the ranked program lists and full program list.
/// Keeps the previous sample so running totals become rates on the next update.
/// </summary>
sealed class ProgramRanking(int cores)
{
    const int Top = 10;
    const int MaxPids = 64;
    static readonly Regex EngineName = new(@"^pid_(\d+)_.*_engtype_(\w+)$", RegexOptions.Compiled);

    // The last raw counter values, so each update can turn running totals into rates. A scan copies these
    // under _prevGate, works on the copy, and commits only if no Reset happened meanwhile; the tracer drain
    // and other slow work stay outside the lock.
    readonly object _prevGate = new();
    readonly Dictionary<int, (double Cpu, double At)> _prevProc = new();
    readonly Dictionary<string, (double Busy, double At)> _prevGpu = new();
    int _generation;

    public void Reset()
    {
        lock (_prevGate)
        {
            _generation++;
            _prevProc.Clear();
            _prevGpu.Clear();
        }
    }

    static string BaseName(string instance)
    {
        var hash = instance.IndexOf('#');
        return hash > 0 ? instance[..hash] : instance;
    }

    public ProcessInfo? Update(
        IReadOnlyList<ProcessCounters> processes,
        IReadOnlyList<GpuEngineCounters>? gpuEngines,
        Func<IReadOnlyDictionary<int, string>, IReadOnlyDictionary<string, int>, int, (DiskRow[]? Disk, NetRow[]? Network)> traffic,
        bool wantAll)
    {
        int generation;
        Dictionary<int, (double Cpu, double At)> prevProc;
        Dictionary<string, (double Busy, double At)> prevGpu;
        lock (_prevGate)
        {
            generation = _generation;
            prevProc = new(_prevProc);
            prevGpu = new(_prevGpu);
        }

        var byName = new Dictionary<string, (int Count, double Cpu, double MemMB)>();
        var pidsByName = new Dictionary<string, List<(int Pid, double Bytes)>>();
        var nameOfPid = new Dictionary<int, string>();
        var seenProc = new Dictionary<int, (double Cpu, double At)>();
        Dictionary<string, (double Busy, double At)>? seenGpu = null;
        var comparable = false;

        foreach (var row in processes)
        {
            if (row.Instance is "_Total" or "Idle" or "") continue;
            var name = BaseName(row.Instance);
            nameOfPid[row.Pid] = name;
            seenProc[row.Pid] = (row.CpuRaw, row.At);

            double cpuPct = 0;
            if (prevProc.TryGetValue(row.Pid, out var old) && row.At > old.At)
            {
                comparable = true;
                cpuPct = Math.Max(0, (row.CpuRaw - old.Cpu) / (row.At - old.At) * 100) / cores;   // share of the whole CPU, like Task Manager
            }
            byName.TryGetValue(name, out var v);
            byName[name] = (v.Count + 1, v.Cpu + cpuPct, v.MemMB + row.PrivateBytes / 1048576);

            if (wantAll)
            {
                if (!pidsByName.TryGetValue(name, out var pids)) pidsByName[name] = pids = new();
                pids.Add((row.Pid, row.PrivateBytes));
            }
        }

        // GPU time per engine. A process counts its busiest engine type, as in Task Manager.
        var gpuByName = new Dictionary<string, double>();
        if (gpuEngines is not null)
        {
            var perPid = new Dictionary<(int Pid, string Eng), double>();
            seenGpu = new Dictionary<string, (double Busy, double At)>();
            foreach (var row in gpuEngines)
            {
                var m = EngineName.Match(row.Instance);
                if (!m.Success) continue;
                seenGpu[row.Instance] = (row.BusyRaw, row.At);
                if (prevGpu.TryGetValue(row.Instance, out var old) && row.At > old.At)
                {
                    var key = (int.Parse(m.Groups[1].Value), m.Groups[2].Value);
                    perPid[key] = perPid.GetValueOrDefault(key) + Math.Max(0, (row.BusyRaw - old.Busy) / (row.At - old.At) * 100);
                }
            }
            foreach (var grp in perPid.GroupBy(k => k.Key.Pid))
            {
                if (!nameOfPid.TryGetValue(grp.Key, out var name)) continue;
                gpuByName[name] = gpuByName.GetValueOrDefault(name) + Math.Min(100, grp.Max(x => x.Value));
            }
        }

        var (disk, network) = traffic(nameOfPid, byName.ToDictionary(k => k.Key, k => k.Value.Count), wantAll ? int.MaxValue : Top);   // drained every scan, so each window is one interval

        var stale = false;
        lock (_prevGate)
        {
            stale = generation != _generation;
            if (!stale)
            {
                _prevProc.Clear();
                foreach (var kv in seenProc) _prevProc[kv.Key] = kv.Value;
                if (seenGpu is not null)   // keep the old GPU baseline when this scan had no GPU rows, as before
                {
                    _prevGpu.Clear();
                    foreach (var kv in seenGpu) _prevGpu[kv.Key] = kv.Value;
                }
            }
        }
        if (stale || !comparable) return null;   // a Reset during the scan discards its result and its baseline

        static ProcRow[] Rank(IEnumerable<(string Name, int Count, double Value)> rows, double min) =>
            rows.Where(r => r.Value >= min).OrderByDescending(r => r.Value).Take(Top)
                .Select(r => new ProcRow(r.Name, r.Count, (float)Math.Round(r.Value, 1))).ToArray();

        return new ProcessInfo(
            Rank(byName.Select(k => (k.Key, k.Value.Count, k.Value.Cpu)), 0.1),
            Rank(byName.Select(k => (k.Key, k.Value.Count, k.Value.MemMB)), 1),
            Rank(gpuByName.Select(k => (k.Key, byName.TryGetValue(k.Key, out var v) ? v.Count : 1, Math.Min(100, k.Value))), 0.1),
            disk?.Take(Top).ToArray(), network?.Take(Top).ToArray(),
            wantAll ? ListPrograms(byName, gpuByName, disk, network, pidsByName) : null);
    }

    /// <summary>
    /// Every running program with all its measures, the busiest on the CPU first. Traffic below the lists' limits counts
    /// as none, and a program is left without a traffic measure when Windows refused the trace.
    /// </summary>
    static ProgramRow[] ListPrograms(Dictionary<string, (int Count, double Cpu, double MemMB)> byName,
        Dictionary<string, double> gpuByName, DiskRow[]? disk, NetRow[]? network,
        Dictionary<string, List<(int Pid, double Bytes)>> pidsByName)
    {
        var diskOf = disk?.ToDictionary(r => r.Name);
        var netOf = network?.ToDictionary(r => r.Name);
        var pidsOf = pidsByName.ToDictionary(k => k.Key, k => k.Value
            .OrderByDescending(x => x.Bytes).ThenBy(x => x.Pid).Take(MaxPids)
            .Select(x => x.Pid).ToArray());
        return byName.Select(k => new ProgramRow(
                k.Key, k.Value.Count,
                (float)Math.Round(k.Value.Cpu, 1), (float)Math.Round(k.Value.MemMB, 1),
                (float)Math.Round(Math.Min(100, gpuByName.GetValueOrDefault(k.Key)), 1),
                diskOf is null ? null : diskOf.TryGetValue(k.Key, out var d) ? (float)Math.Round(d.ReadMBs + d.WriteMBs, 2) : 0f,
                netOf is null ? null : netOf.TryGetValue(k.Key, out var n) ? Math.Round(n.DownPerSecond + n.UpPerSecond) : 0.0,
                pidsOf.GetValueOrDefault(k.Key)))
            .OrderByDescending(r => r.Cpu).ThenBy(r => r.Name).ToArray();
    }
}
