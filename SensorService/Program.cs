// LOQ Monitor | SensorService (sensor reader and WebSocket server)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Collections.Concurrent;
using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

const int Port = 47821;
const int IntervalMs = 1000;

var jsonOptions = ServiceJson.Options;

// One instance only: a second copy (for example a manual start while the scheduled task runs) exits quietly.
// The first instance may run elevated or as SYSTEM, so a standard user cannot even open its mutex: that is
// "already running" too, not a crash.
Mutex singleInstance;
try
{
    singleInstance = new Mutex(true, @"Global\LOQMonitor.SensorService", out var firstInstance);
    if (!firstInstance) { singleInstance.Dispose(); return; }
}
catch (UnauthorizedAccessException) { return; }
using var instanceLock = singleInstance;

// Keeps the readings from just before a crash, even while the app is closed. Its log goes to service.log
// like the sensor loop's; the recorder throttles a repeated failure to one message every 30 seconds.
using var flight = new FlightRecorder(Path.Combine(AppContext.BaseDirectory, "flight"), message =>
{
    try { File.AppendAllText(Path.Combine(AppContext.BaseDirectory, "service.log"), $"{DateTime.Now:s} {message}{Environment.NewLine}"); } catch { }
});

using var cts = new CancellationTokenSource();
try { Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); }; } catch { /* no console (windowless run) */ }

KernelTracer.StopLeftover();
var reader = new SensorReader();
var fps = new FpsMeter();
var procs = new ProcessSampler();
var net = new NetProbe();
var clients = new ConcurrentDictionary<ClientSession, byte>();
// What a client can ask for with "<name>-on" and release with "<name>-off", and the fields those readings add.
var readings = OnDemandReadings.ForService(fps, procs, net, reader);
var sendLimit = TimeSpan.FromSeconds(10);
string latestJson = "{}";
var publishGate = new object();
Snapshot? lastSnap = null;
// PublishLocked assumes publishGate is held, so a caller can read lastSnap and publish its update without
// a newer 1 Hz snapshot slipping in between the read and the write.
void PublishLocked(Snapshot snap)
{
    lastSnap = snap;
    latestJson = JsonSerializer.Serialize(snap, jsonOptions);
    if (!clients.IsEmpty)
    {
        var bytes = Encoding.UTF8.GetBytes(latestJson);
        foreach (var client in clients.Keys) client.Post(bytes);   // queued only: the sensor loop never waits for a client
    }
}
void Publish(Snapshot snap)
{
    lock (publishGate) PublishLocked(snap);
}
procs.Ready += () =>
{
    lock (publishGate)
    {
        if (lastSnap is not { } snap || procs.Current is not { } current) return;
        PublishLocked(readings.WithProcesses(snap, current) with { Ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() });
    }
};
// RequestGate owns the allowlist and the caches; the service only copies its answers onto the response.
var requestGate = new RequestGate(
    () => latestJson,
    () => JsonSerializer.Serialize(SystemInfo.Collect(), jsonOptions),
    days => JsonSerializer.Serialize(EventHistory.Collect(days), jsonOptions),
    () => flight.Json());
_ = Task.Run(() => { try { requestGate.WarmSystem(); } catch { /* the page reads it again on request */ } });
_ = Task.Run(ProcessSampler.WarmGpuCounters);

var listener = new HttpListener();
listener.Prefixes.Add($"http://127.0.0.1:{Port}/");
try { listener.Start(); }
catch (Exception e)
{
    // Windowless run has no console, so record the failure next to the executable.
    File.AppendAllText(Path.Combine(AppContext.BaseDirectory, "service.log"), $"{DateTime.Now:s} listener start failed: {e.Message}{Environment.NewLine}");
    return;
}
Console.WriteLine($"SensorService listening on ws://127.0.0.1:{Port}/ws  (Ctrl+C to stop)");

long lastAcceptLog = 0;
long lastHandleLog = 0;
_ = Task.Run(() => AcceptLoop(cts.Token));

var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(IntervalMs));
long lastLoopLog = 0;
try
{
    do
    {
        try
        {
            readings.Tick();
            var snap = readings.Apply(reader.Read());
            flight.Add(FlightSample.From(snap));   // the 1 Hz reading only, not the procs.Ready republish
            Publish(snap);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            var tick = Environment.TickCount64;
            if (tick - lastLoopLog >= 30_000)
            {
                lastLoopLog = tick;
                try { File.AppendAllText(Path.Combine(AppContext.BaseDirectory, "service.log"), $"{DateTime.Now:s} sensor read failed: {e.Message}{Environment.NewLine}"); } catch { }
            }
        }
    }
    while (await timer.WaitForNextTickAsync(cts.Token));
}
catch (OperationCanceledException) { }

listener.Stop();
readings.Dispose();
return;

async Task AcceptLoop(CancellationToken ct)
{
    while (!ct.IsCancellationRequested)
    {
        HttpListenerContext ctx;
        try
        {
            ctx = await listener.GetContextAsync();
        }
        catch (ObjectDisposedException) { return; }   // a disposed listener cannot accept again
        catch (HttpListenerException) when (!listener.IsListening || ct.IsCancellationRequested) { return; }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { return; }
        catch (Exception e)
        {
            // A transient failure must not end the loop: it is the only thing accepting connections.
            var tick = Environment.TickCount64;
            if (tick - lastAcceptLog >= 30_000)
            {
                lastAcceptLog = tick;
                try { File.AppendAllText(Path.Combine(AppContext.BaseDirectory, "service.log"), $"{DateTime.Now:s} accept failed: {e.Message}{Environment.NewLine}"); } catch { }
            }
            try { await Task.Delay(250, ct); }   // a short pause so a repeated failure cannot spin hot
            catch (OperationCanceledException) { return; }
            continue;
        }
        _ = Task.Run(() => Handle(ctx, ct));
    }
}

async Task Handle(HttpListenerContext ctx, CancellationToken ct)
{
    try
    {
        // HTTP.sys can route a request sent to another interface by its Host header, so the prefix alone
        // is not a loopback guarantee. Refuse anything that did not arrive from this machine first.
        var remoteAddress = ctx.Request.RemoteEndPoint?.Address;
        if (remoteAddress is null || !IPAddress.IsLoopback(remoteAddress))
        {
            ctx.Response.StatusCode = 403;
            ctx.Response.Close();
            return;
        }

        var origin = ctx.Request.Headers["Origin"] ?? "";
        var path = ctx.Request.Url?.AbsolutePath ?? "/";
        if (requestGate.AllowsWebSocket(origin, path, ctx.Request.IsWebSocketRequest))
        {
            var wsCtx = await ctx.AcceptWebSocketAsync(null);
            using var ws = wsCtx.WebSocket;
            var session = new ClientSession(ws, readings, reader.RequestMinMaxReset, sendLimit);
            session.Post(Encoding.UTF8.GetBytes(latestJson));          // the latest snapshot on connect
            clients[session] = 0;
            try { await session.Run(ct); }
            finally { clients.TryRemove(session, out _); }
        }
        else
        {
            var answer = requestGate.Answer(origin, path, ctx.Request.QueryString, Environment.TickCount64);
            ctx.Response.StatusCode = answer.Status;
            if (answer.AllowOrigin is not null) ctx.Response.Headers["Access-Control-Allow-Origin"] = answer.AllowOrigin;
            if (answer.Json is not null)
            {
                ctx.Response.ContentType = "application/json";
                ctx.Response.OutputStream.Write(Encoding.UTF8.GetBytes(answer.Json));
            }
            ctx.Response.Close();
        }
    }
    catch (Exception e)
    {
        // The full exception can hold paths with the user name: it goes to service.log, never to the client.
        var tick = Environment.TickCount64;
        if (tick - lastHandleLog >= 30_000)
        {
            lastHandleLog = tick;
            try { File.AppendAllText(Path.Combine(AppContext.BaseDirectory, "service.log"), $"{DateTime.Now:s} request failed: {e}{Environment.NewLine}"); } catch { }
        }
        try
        {
            var origin = ctx.Request.Headers["Origin"] ?? "";
            ctx.Response.StatusCode = 500;
            if (requestGate.CorsOrigin(origin) is { } allow) ctx.Response.Headers["Access-Control-Allow-Origin"] = allow;
            ctx.Response.ContentType = "application/json";
            var errJson = JsonSerializer.Serialize(new { error = "internal error" }, jsonOptions);
            ctx.Response.OutputStream.Write(Encoding.UTF8.GetBytes(errJson));
            ctx.Response.Close();
        }
        catch { try { ctx.Response.Abort(); } catch { } }
    }
}
