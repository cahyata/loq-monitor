// LOQ Monitor | Tests of the registry of on-demand readings
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Net.WebSockets;
using System.Text;
using System.Threading.Channels;
using Xunit;

public sealed class OnDemandReadingsTests
{
    sealed class FakeReading : IOnDemand
    {
        public int Acquired, Released;
        public bool Held { get; private set; }
        public void Acquire() { Interlocked.Increment(ref Acquired); Held = true; }
        public void Release() { Interlocked.Increment(ref Released); Held = false; }
    }

    sealed class FakeOwned : IDisposable
    {
        public bool Disposed;
        public void Dispose() => Disposed = true;
    }

    sealed class Socket : WebSocket
    {
        readonly Channel<(WebSocketMessageType Type, string Text)> _incoming = Channel.CreateUnbounded<(WebSocketMessageType, string)>();
        public void Says(string text) => _incoming.Writer.TryWrite((WebSocketMessageType.Text, text));
        public void Leaves() => _incoming.Writer.TryWrite((WebSocketMessageType.Close, ""));

        public override async Task<WebSocketReceiveResult> ReceiveAsync(ArraySegment<byte> buffer, CancellationToken ct)
        {
            var (type, text) = await _incoming.Reader.ReadAsync(ct);
            var n = Encoding.UTF8.GetBytes(text, buffer);
            return new WebSocketReceiveResult(n, type, true);
        }
        public override Task SendAsync(ArraySegment<byte> buffer, WebSocketMessageType type, bool end, CancellationToken ct) => Task.CompletedTask;
        public override WebSocketState State => WebSocketState.Open;
        public override WebSocketCloseStatus? CloseStatus => null;
        public override string? CloseStatusDescription => null;
        public override string? SubProtocol => null;
        public override Task CloseAsync(WebSocketCloseStatus s, string? d, CancellationToken ct) => Task.CompletedTask;
        public override Task CloseOutputAsync(WebSocketCloseStatus s, string? d, CancellationToken ct) => Task.CompletedTask;
        public override void Abort() { }
        public override void Dispose() { }
    }

    readonly FakeReading _fps = new(), _net = new(), _limits = new();
    readonly OnDemandReadings _readings;

    public OnDemandReadingsTests() => _readings = new OnDemandReadings(new[]
    {
        new OnDemandReading("fps", _fps, snap => snap with { Fps = _fps.Held ? new FpsInfo("game", 60, 16.7f, 50) : null }),
        new OnDemandReading("net", _net, snap => snap with { Network = _net.Held ? new NetworkInfo("Wi-Fi", null, null, null) : null }),
        new OnDemandReading("limits", _limits),
    });

    static Snapshot Base() => new(
        1,
        new CpuInfo(null, null, null, null, null, null, []),
        new GpuInfo(null, null, null, null, null, null, null, null, null, null, null, null, null),
        new RamInfo(null, null, null),
        [], null, null, []);

    static async Task Until(Func<bool> done)
    {
        for (var i = 0; i < 500 && !done(); i++) await Task.Delay(10);
        Assert.True(done(), "did not happen in time");
    }

    static (ClientSession Session, Socket Socket, Task Run) Start(OnDemandReadings readings)
    {
        var socket = new Socket();
        var session = new ClientSession(socket, readings, () => { }, TimeSpan.FromSeconds(30));
        return (session, socket, session.Run(CancellationToken.None));
    }

    [Fact]
    public async Task A_command_acquires_and_releases_only_its_own_reading()
    {
        var (_, socket, run) = Start(_readings);
        socket.Says("fps-on");
        await Until(() => _fps.Acquired == 1);
        socket.Says("fps-off");
        socket.Says("net-on");
        await Until(() => _net.Acquired == 1);
        socket.Says("net-off");
        socket.Leaves();
        await run.WaitAsync(TimeSpan.FromSeconds(5));

        Assert.Equal((1, 1), (_fps.Acquired, _fps.Released));
        Assert.Equal((1, 1), (_net.Acquired, _net.Released));
        Assert.Equal((0, 0), (_limits.Acquired, _limits.Released));
    }

    [Fact]
    public async Task A_session_that_ends_releases_what_it_held()
    {
        var (_, socket, run) = Start(_readings);
        socket.Says("fps-on");
        socket.Says("limits-on");
        await Until(() => _limits.Acquired == 1);
        socket.Leaves();
        await run.WaitAsync(TimeSpan.FromSeconds(5));

        Assert.Equal((1, 1), (_fps.Acquired, _fps.Released));
        Assert.Equal((1, 1), (_limits.Acquired, _limits.Released));
        Assert.Equal(0, _net.Acquired);
    }

    [Fact]
    public void A_snapshot_gets_a_field_only_while_its_reading_is_held()
    {
        var snap = Base();
        Assert.Null(_readings.Apply(snap).Fps);
        Assert.Null(_readings.Apply(snap).Network);

        _fps.Acquire();
        Assert.NotNull(_readings.Apply(snap).Fps);
        Assert.Null(_readings.Apply(snap).Network);

        _fps.Release();
        _net.Acquire();
        Assert.Null(_readings.Apply(snap).Fps);
        Assert.NotNull(_readings.Apply(snap).Network);
    }

    [Fact]
    public void Release_all_drops_every_demand()
    {
        _fps.Acquire();
        _net.Acquire();
        _limits.Acquire();

        _readings.ReleaseAll();

        Assert.Equal((1, 1, 1), (_fps.Released, _net.Released, _limits.Released));
    }

    [Fact]
    public void Dispose_releases_what_is_held_and_disposes_the_owned_readings()
    {
        var owned = new FakeOwned();
        var readings = new OnDemandReadings(new[] { new OnDemandReading("fps", _fps) }, owned);
        _fps.Acquire();

        readings.Dispose();

        Assert.Equal(1, _fps.Released);
        Assert.True(owned.Disposed);
    }

    [Fact]
    public void Tick_drives_the_readings_that_stop_on_a_delay()
    {
        var ticks = 0;
        var readings = new OnDemandReadings(new[] { new OnDemandReading("fps", _fps, Tick: () => ticks++) });

        readings.Tick();

        Assert.Equal(1, ticks);
    }

    [Fact]
    public void With_processes_changes_only_that_field()
    {
        var snap = Base() with { Fps = new FpsInfo("game", 60, 16.7f, 50) };
        var procs = new ProcessInfo([], [], [], null, null);

        var next = _readings.WithProcesses(snap, procs);

        Assert.Same(procs, next.Processes);
        Assert.Same(snap.Fps, next.Fps);
    }
}
