// LOQ Monitor | Tests of the counted lifecycle of on-demand readings
// Author: cahyata
// Copyright (c) 2026 cahyata
using Xunit;

public sealed class OnDemandTests
{
    [Fact]
    public void Starts_only_on_the_first_acquire()
    {
        var starts = 0;
        var stops = 0;
        var demand = new CountedDemand(start: () => starts++, stop: () => stops++);

        demand.Acquire();
        demand.Acquire();

        Assert.True(demand.Wanted);
        Assert.Equal(1, starts);
        Assert.Equal(0, stops);
    }

    [Fact]
    public void Stops_only_on_the_last_release()
    {
        var starts = 0;
        var stops = 0;
        var demand = new CountedDemand(start: () => starts++, stop: () => stops++);
        demand.Acquire();
        demand.Acquire();

        demand.Release();
        Assert.True(demand.Wanted);
        Assert.Equal(0, stops);

        demand.Release();
        Assert.False(demand.Wanted);
        Assert.Equal(1, starts);
        Assert.Equal(1, stops);
    }

    [Fact]
    public void An_unmatched_release_changes_nothing()
    {
        var starts = 0;
        var stops = 0;
        var demand = new CountedDemand(start: () => starts++, stop: () => stops++);

        demand.Release();
        demand.Release();
        Assert.False(demand.Wanted);
        Assert.Equal((0, 0), (starts, stops));

        demand.Acquire();
        demand.Release();
        demand.Release();
        Assert.Equal((1, 1), (starts, stops));
    }

    [Fact]
    public void A_delayed_stop_waits_for_the_clock()
    {
        var now = 1000L;
        var stops = 0;
        var demand = new CountedDemand(now: () => now, stopDelayMs: 5000, stop: () => stops++);
        demand.Acquire();
        demand.Release();

        now += 4000;
        demand.Tick();
        Assert.Equal(0, stops);

        now += 1001;
        demand.Tick();
        Assert.Equal(1, stops);

        now += 10_000;
        demand.Tick();
        Assert.Equal(1, stops);
    }

    [Fact]
    public void A_new_owner_cancels_a_pending_stop()
    {
        var now = 1000L;
        var stops = 0;
        var demand = new CountedDemand(now: () => now, stopDelayMs: 5000, stop: () => stops++);
        demand.Acquire();
        demand.Release();
        demand.Acquire();

        now += 10_000;
        demand.Tick();
        Assert.Equal(0, stops);

        demand.Release();
        now += 5001;
        demand.Tick();
        Assert.Equal(1, stops);
    }

    [Fact]
    public void Reset_drops_a_pending_stop()
    {
        var now = 1000L;
        var stops = 0;
        var demand = new CountedDemand(now: () => now, stopDelayMs: 5000, stop: () => stops++);
        demand.Acquire();
        demand.Release();

        demand.Reset();
        now += 10_000;
        demand.Tick();
        Assert.False(demand.Wanted);
        Assert.Equal(0, stops);
    }
}
