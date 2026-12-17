// LOQ Monitor | ProgramTraffic (the bytes each program moves)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Net;

/// <summary>A program's data in one direction pair: in is read or received, out is written or sent.</summary>
record TrafficRow(string Name, double InPerSecond, double OutPerSecond, long InTotal, long OutTotal);

/// <summary>
/// Adds up the bytes of single processes and ranks the programs by them. <see cref="Add"/> may be called from the
/// trace thread while another thread calls <see cref="Drain"/>; only one thread may drain.
/// </summary>
sealed class ProgramTraffic
{
    readonly object _gate = new();
    readonly int _maxNames;
    long _clock;
    Dictionary<int, (string Name, long In, long Out)> _window = new();
    // Last is the drain that last saw the name, used to evict old ones so a long tracer run cannot grow forever.
    readonly Dictionary<string, (long In, long Out, long Last)> _totals = new();

    /// <param name="maxNames">How many program totals to keep. Names not seen for a while are dropped first.</param>
    public ProgramTraffic(int maxNames = 256) => _maxNames = Math.Max(1, maxNames);

    /// <summary>False for data that stays on this machine: loopback, or one of its own addresses talking to itself.</summary>
    public static bool LeavesTheMachine(IPAddress source, IPAddress destination) =>
        !IPAddress.IsLoopback(source) && !IPAddress.IsLoopback(destination) && !source.Equals(destination);

    public void Add(int pid, string name, long bytesIn, long bytesOut)
    {
        lock (_gate)
        {
            _window.TryGetValue(pid, out var v);
            _window[pid] = (string.IsNullOrEmpty(name) ? v.Name : name, v.In + bytesIn, v.Out + bytesOut);
        }
    }

    /// <summary>
    /// The busiest programs since the last call, with the processes of one program added together. The rates are
    /// bytes per second over <paramref name="seconds"/>, the totals are bytes since this object was made.
    /// </summary>
    /// <param name="nameOfPid">The running processes. One that has already ended keeps the name it was added with.</param>
    /// <param name="minPerSecond">A program that moved less than this, in and out together, is left out.</param>
    public TrafficRow[] Drain(double seconds, IReadOnlyDictionary<int, string> nameOfPid, double minPerSecond, int top)
    {
        Dictionary<int, (string Name, long In, long Out)> window;
        lock (_gate) { window = _window; _window = new(); }
        seconds = Math.Max(0.5, seconds);   // a very short window would turn a few bytes into a large rate

        var byName = new Dictionary<string, (long In, long Out)>();
        foreach (var (pid, v) in window)
        {
            var name = nameOfPid.GetValueOrDefault(pid) ?? v.Name;
            if (string.IsNullOrEmpty(name)) name = "Unknown";
            var n = byName.GetValueOrDefault(name);
            byName[name] = (n.In + v.In, n.Out + v.Out);
        }
        var at = ++_clock;
        foreach (var (name, v) in byName)
        {
            var t = _totals.GetValueOrDefault(name);
            _totals[name] = (t.In + v.In, t.Out + v.Out, at);
        }
        if (_totals.Count > _maxNames)
        {
            // Never a name of this drain: the rows below read its total.
            var drop = _totals.Where(k => k.Value.Last != at).OrderBy(k => k.Value.Last).Take(_totals.Count - _maxNames)
                .Select(k => k.Key).ToArray();
            foreach (var name in drop) _totals.Remove(name);
        }
        return byName.Where(k => (k.Value.In + k.Value.Out) / seconds >= minPerSecond)
            .OrderByDescending(k => k.Value.In + k.Value.Out).Take(top)
            .Select(k => new TrafficRow(k.Key, k.Value.In / seconds, k.Value.Out / seconds, _totals[k.Key].In, _totals[k.Key].Out))
            .ToArray();
    }
}
