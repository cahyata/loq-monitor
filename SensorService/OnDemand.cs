// LOQ Monitor | OnDemand (counted lifecycle of the readings a client asks for)
// Author: cahyata
// Copyright (c) 2026 cahyata

/// <summary>Data the service measures only while at least one client asks for it. Every Acquire is matched by one Release.</summary>
interface IOnDemand
{
    void Acquire();
    void Release();
}

/// <summary>
/// One reference count with a start and a stop action. The first acquire starts the work and the last release stops it.
/// A stop delay lets a short gap between clients keep the work running; the clock is injected so the delay can be
/// driven by the reader loop in the service and by a fake clock in a test. A caller can share its own lock with the
/// count, so its state and the count change together.
/// </summary>
sealed class CountedDemand : IOnDemand
{
    readonly object _gate;
    readonly Action? _start, _stop;
    readonly Func<long> _now;
    readonly long _stopDelayMs;
    int _count;
    long _stopAt;

    public CountedDemand(object? gate = null, Action? start = null, Action? stop = null,
                         Func<long>? now = null, long stopDelayMs = 0)
    {
        _gate = gate ?? new object();
        _start = start;
        _stop = stop;
        _now = now ?? (() => Environment.TickCount64);
        _stopDelayMs = stopDelayMs;
    }

    /// <summary>True while at least one client holds this reading.</summary>
    public bool Wanted { get { lock (_gate) return _count > 0; } }

    public void Acquire()
    {
        lock (_gate)
        {
            if (_count++ == 0)
            {
                _stopAt = 0;              // a new owner cancels a stop that was waiting to happen
                _start?.Invoke();
            }
        }
    }

    public void Release()
    {
        lock (_gate)
        {
            if (_count == 0) return;     // an unmatched release changes nothing
            if (--_count == 0)
            {
                if (_stopDelayMs > 0) _stopAt = _now();
                else { _stopAt = 0; _stop?.Invoke(); }
            }
        }
    }

    /// <summary>Completes a delayed stop. Call from the same loop that drives the reading.</summary>
    public void Tick()
    {
        lock (_gate)
        {
            if (_count == 0 && _stopAt != 0 && _now() - _stopAt > _stopDelayMs)
            {
                _stopAt = 0;
                _stop?.Invoke();
            }
        }
    }

    /// <summary>Drops the count and any pending stop without starting or stopping again (at shutdown).</summary>
    public void Reset()
    {
        lock (_gate) { _count = 0; _stopAt = 0; }
    }
}

/// <summary>
/// The request for the full program list. It needs the scan too, so asking for it also asks <paramref name="sampler"/>.
/// </summary>
sealed class ProgramListDemand(IOnDemand sampler, Action? onFirstAcquire = null) : IOnDemand
{
    readonly CountedDemand _count = new(start: onFirstAcquire);
    public bool Wanted => _count.Wanted;
    public void Acquire() { sampler.Acquire(); _count.Acquire(); }
    public void Release() { _count.Release(); sampler.Release(); }
}
