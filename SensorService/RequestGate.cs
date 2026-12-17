// LOQ Monitor | RequestGate (decides how the service answers one request, from plain inputs only)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Collections.Specialized;

/// <summary>The answer to one non-WebSocket request, ready to copy onto the HTTP response.</summary>
readonly record struct GateAnswer(int Status, string? Json, string? AllowOrigin);

/// <summary>
/// Makes every decision for a request from the Origin header, the path, the query and the current
/// tick count. Owns the origin allowlist and the /system and /events caches with their locking.
/// The data sources are injected, so the decisions can be tested without hardware or a listener.
/// </summary>
sealed class RequestGate(Func<string> latestSnapshotJson, Func<string> systemJson, Func<int, string> eventsJson, Func<string> flightJson)
{
    // Tauri production and dev server, plus the empty origin of non-browser clients. Case-insensitive.
    static readonly HashSet<string> AllowedOrigins = new(StringComparer.OrdinalIgnoreCase)
    {
        "", "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost", "http://localhost:1420",
    };

    string? _systemJson;                                   // read once: it takes a second or two
    readonly object _systemGate = new();
    readonly Dictionary<int, (long At, string Json)> _eventCache = new();   // Event Log reads, per number of days

    bool IsAllowed(string origin) => AllowedOrigins.Contains(origin);

    /// <summary>Returns the CORS allow-origin header value for an allowed non-empty origin, or null.</summary>
    public string? CorsOrigin(string origin) => IsAllowed(origin) && origin != "" ? origin : null;

    /// <summary>True only for an allowed origin that asks for the WebSocket stream at /ws.</summary>
    public bool AllowsWebSocket(string origin, string path, bool isWebSocket) =>
        IsAllowed(origin) && isWebSocket && path == "/ws";

    /// <summary>Reads the System page facts ahead of the first request, so the page opens without waiting.</summary>
    public void WarmSystem()
    {
        lock (_systemGate) _systemJson ??= systemJson();
    }

    /// <summary>Decides the status, body and CORS header of one non-WebSocket request.</summary>
    public GateAnswer Answer(string origin, string path, NameValueCollection query, long nowMs)
    {
        if (!IsAllowed(origin)) return new(403, null, null);

        // A browser omits Origin on a cross-origin no-cors request (an <img> tag, for example), so an empty
        // origin must never buy the expensive forced re-read. The app calls from its own origin and keeps that.
        var forced = origin != "" && query["refresh"] == "1";

        switch (path)
        {
            case "/system":
            {
                string json;
                lock (_systemGate)
                {
                    if (_systemJson is null || forced) _systemJson = systemJson();
                    json = _systemJson;
                }
                return new(200, json, origin != "" ? origin : null);   // the app fetches this from its own origin
            }
            case "/events":
            {
                var days = int.TryParse(query["days"], out var d) ? Math.Clamp(d, 1, 90) : 30;
                string json;
                lock (_eventCache)
                {
                    // A minute-old answer is good enough, and it stops repeated requests from reading the log again and again.
                    var fresh = _eventCache.TryGetValue(days, out var hit) && nowMs - hit.At < (forced ? 5_000 : 60_000);
                    json = fresh ? hit.Json : eventsJson(days);
                    if (!fresh) _eventCache[days] = (nowMs, json);
                }
                return new(200, json, origin != "" ? origin : null);
            }
            case "/flight":
            {
                string json = flightJson();
                return new(200, json, origin != "" ? origin : null);   // same CORS rule as /events
            }
            case "/snapshot":
                return new(200, latestSnapshotJson(), null);
            default:
                return new(404, null, null);
        }
    }
}
