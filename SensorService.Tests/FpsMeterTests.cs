// LOQ Monitor | Tests for the PresentMon process lifetime
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Diagnostics;
using System.Reflection;
using Xunit;

public sealed class FpsMeterTests
{
    // A stand-in for PresentMon: no real process is started, but releasing the handle is visible.
    sealed class SpyProcess : Process
    {
        public bool WasDisposed { get; private set; }

        protected override void Dispose(bool disposing)
        {
            WasDisposed = true;
            base.Dispose(disposing);
        }
    }

    [Fact]
    public void Stopping_releases_the_presentmon_process()
    {
        using var meter = new FpsMeter();
        var spy = new SpyProcess();
        var field = typeof(FpsMeter).GetField("_proc", BindingFlags.Instance | BindingFlags.NonPublic)!;
        field.SetValue(meter, spy);

        typeof(FpsMeter).GetMethod("Stop", BindingFlags.Instance | BindingFlags.NonPublic)!.Invoke(meter, null);

        Assert.True(spy.WasDisposed);
        Assert.Null(field.GetValue(meter));
    }
}
