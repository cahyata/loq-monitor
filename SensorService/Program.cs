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

var jsonOptions = new JsonSerializerOptions
{
    PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    Converters = { new FiniteFloatConverter(), new FiniteDoubleConverter() },
};

// One instance only: a second copy (for example a manual start while the scheduled task runs) exits quietly.
using var singleInstance = new Mutex(true, @"Global\LOQMonitor.SensorService", out var firstInstance);
if (!firstInstance) return;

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
// What a client can ask for with "<name>-on" and release with "<name>-off".
var onDemand = new Dictionary<string, IOnDemand> { ["fps"] = fps, ["procs"] = procs, ["programs"] = procs.ListDemand, ["net"] = net, ["limits"] = reader.LimitsDemand };
var sendLimit = TimeSpan.FromSeconds(10);
string latestJson = "{}";
var publishGate = new object();
Snapshot? lastSnap = null;
void Publish(Snapshot snap)
{
    lock (publishGate)
    {
        lastSnap = snap;
        latestJson = JsonSerializer.Serialize(snap, jsonOptions);
        if (!clients.IsEmpty)
        {
            var bytes = Encoding.UTF8.GetBytes(latestJson);
            foreach (var client in clients.Keys) client.Post(bytes);   // queued only: the sensor loop never waits for a client
        }
    }
}
procs.Ready += () =>
{
    Snapshot? snap;
    lock (publishGate) snap = lastSnap;
    if (snap is null || procs.Current is not { } current) return;
    Publish(snap with { Ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), Processes = current });
};
// RequestGate owns the allowlist and the caches; the service only copies its answers onto the response.
var requestGate = new RequestGate(
    () => latestJson,
    () => JsonSerializer.Serialize(SystemInfo.Collect(), jsonOptions),
    days => JsonSerializer.Serialize(EventHistory.Collect(days), jsonOptions),
    () => flight.Json());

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

_ = Task.Run(() => AcceptLoop(cts.Token));

var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(IntervalMs));
long lastLoopLog = 0;
try
{
    do
    {
        try
        {
            fps.Tick();
            var snap = reader.Read() with { Fps = fps.Current(), Processes = procs.Current, Network = net.Current };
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
reader.Dispose();
fps.Dispose();
procs.Dispose();
net.Dispose();
return;

async Task AcceptLoop(CancellationToken ct)
{
    while (!ct.IsCancellationRequested)
    {
        HttpListenerContext ctx;
        try { ctx = await listener.GetContextAsync(); }
        catch { return; }
        _ = Task.Run(() => Handle(ctx, ct));
    }
}

async Task Handle(HttpListenerContext ctx, CancellationToken ct)
{
    try
    {
        var origin = ctx.Request.Headers["Origin"] ?? "";
        var path = ctx.Request.Url?.AbsolutePath ?? "/";
        if (requestGate.AllowsWebSocket(origin, path, ctx.Request.IsWebSocketRequest))
        {
            var wsCtx = await ctx.AcceptWebSocketAsync(null);
            using var ws = wsCtx.WebSocket;
            var session = new ClientSession(ws, onDemand, reader.RequestMinMaxReset, sendLimit);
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
        try
        {
            var origin = ctx.Request.Headers["Origin"] ?? "";
            ctx.Response.StatusCode = 500;
            if (requestGate.CorsOrigin(origin) is { } allow) ctx.Response.Headers["Access-Control-Allow-Origin"] = allow;
            ctx.Response.ContentType = "application/json";
            var errJson = JsonSerializer.Serialize(new { error = e.Message }, jsonOptions);
            ctx.Response.OutputStream.Write(Encoding.UTF8.GetBytes(errJson));
            ctx.Response.Close();
        }
        catch { try { ctx.Response.Abort(); } catch { } }
    }
}
