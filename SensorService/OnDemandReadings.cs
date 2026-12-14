// LOQ Monitor | OnDemandReadings (the on-demand commands and the fields they put in a Snapshot)
// Author: cahyata
// Copyright (c) 2026 cahyata

/// <summary>
/// One reading a client can ask for: its command name, the demand behind it, how it adds its field to a Snapshot
/// and, when it has one, the tick that drives a delayed stop. A reading without a field of its own shares one
/// with another reading (the full program list) or has its field filled by the reader itself (the power limits).
/// </summary>
sealed record OnDemandReading(string Name, IOnDemand Demand, Func<Snapshot, Snapshot>? AddField = null, Action? Tick = null);

/// <summary>
/// The registry of readings a client can ask for. It owns the command names, the fields they add to a Snapshot,
/// the per-reading ticks and the release of everything at shutdown. Sessions only look up a command here.
/// </summary>
sealed partial class OnDemandReadings : IDisposable
{
    readonly Dictionary<string, IOnDemand> _commands = new();
    readonly Func<Snapshot, Snapshot>[] _fields;
    readonly Action[] _ticks;
    readonly IDisposable[] _owned;

    public OnDemandReadings(IEnumerable<OnDemandReading> readings, params IDisposable[] owned)
    {
        var fields = new List<Func<Snapshot, Snapshot>>();
        var ticks = new List<Action>();
        foreach (var reading in readings)
        {
            _commands[reading.Name] = reading.Demand;
            if (reading.AddField is { } add) fields.Add(add);
            if (reading.Tick is { } tick) ticks.Add(tick);
        }
        _fields = fields.ToArray();
        _ticks = ticks.ToArray();
        _owned = owned;
    }

    /// <summary>The commands a session can send, each with the demand it holds.</summary>
    public IReadOnlyDictionary<string, IOnDemand> Commands => _commands;

    /// <summary>Adds the on-demand readings that currently have data to a Snapshot.</summary>
    public Snapshot Apply(Snapshot snap)
    {
        foreach (var add in _fields) snap = add(snap);
        return snap;
    }

    /// <summary>Puts a fresh program ranking on the last Snapshot when the sampler finished a scan.</summary>
    public Snapshot WithProcesses(Snapshot snap, ProcessInfo? current) => snap with { Processes = current };

    /// <summary>Drives the readings that stop on a delay after the last release.</summary>
    public void Tick()
    {
        foreach (var tick in _ticks) tick();
    }

    /// <summary>Releases what the sessions still hold, so a shutdown leaves no reading demanded.</summary>
    public void ReleaseAll()
    {
        foreach (var demand in _commands.Values) demand.Release();
    }

    public void Dispose()
    {
        ReleaseAll();
        foreach (var owned in _owned) owned.Dispose();
    }
}
