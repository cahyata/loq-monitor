// LOQ Monitor | Tests for the decisions the service makes before it writes a response
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Collections.Specialized;
using Xunit;

public sealed class RequestGateTests
{
    static readonly string[] Paths = ["/", "/ws", "/system", "/events", "/flight", "/snapshot", "/unknown"];

    static NameValueCollection Query(params string[] pairs)
    {
        var query = new NameValueCollection();
        for (var i = 0; i < pairs.Length; i += 2) query[pairs[i]] = pairs[i + 1];
        return query;
    }

    static RequestGate Gate(string snapshot = "{}", Func<string>? system = null, Func<int, string>? events = null, Func<string>? flight = null) =>
        new(() => snapshot, system ?? (() => "system"), events ?? (_ => "events"), flight ?? (() => "flight"));

    [Fact]
    public void Foreign_origin_is_refused_on_every_path_including_the_websocket()
    {
        var gate = Gate();
        foreach (var path in Paths)
        {
            var answer = gate.Answer("https://evil.example", path, Query(), 0);
            Assert.Equal(403, answer.Status);
            Assert.Null(answer.Json);
            Assert.Null(answer.AllowOrigin);
        }
        Assert.False(gate.AllowsWebSocket("https://evil.example", "/ws", true));
    }

    [Theory]
    [InlineData("")]
    [InlineData("tauri://localhost")]
    [InlineData("TAURI://LOCALHOST")]
    [InlineData("http://tauri.localhost")]
    [InlineData("HTTP://TAURI.LOCALHOST")]
    [InlineData("https://tauri.localhost")]
    [InlineData("HTTPS://TAURI.LOCALHOST")]
    [InlineData("http://localhost:1420")]
    [InlineData("HTTP://LOCALHOST:1420")]
    public void Allowed_origins_are_accepted_case_insensitively(string origin)
    {
        var answer = Gate().Answer(origin, "/snapshot", Query(), 0);
        Assert.Equal(200, answer.Status);
        Assert.Equal("{}", answer.Json);
    }

    [Fact]
    public void Websocket_is_allowed_only_for_an_allowed_origin_at_the_stream_path()
    {
        var gate = Gate();
        Assert.True(gate.AllowsWebSocket("", "/ws", true));
        Assert.True(gate.AllowsWebSocket("tauri://localhost", "/ws", true));
        Assert.True(gate.AllowsWebSocket("TAURI://LOCALHOST", "/ws", true));
        Assert.False(gate.AllowsWebSocket("tauri://localhost", "/ws", false));
        Assert.False(gate.AllowsWebSocket("tauri://localhost", "/system", true));
        Assert.Equal(404, gate.Answer("", "/ws", Query(), 0).Status);   // a plain request to /ws is not a route
    }

    [Fact]
    public void Cors_header_is_set_only_for_a_nonempty_allowed_origin_on_system_and_events()
    {
        var gate = Gate();
        foreach (var path in new[] { "/system", "/events" })
        {
            Assert.Equal("tauri://localhost", gate.Answer("tauri://localhost", path, Query(), 0).AllowOrigin);
            Assert.Null(gate.Answer("", path, Query(), 0).AllowOrigin);
        }
        Assert.Null(gate.Answer("tauri://localhost", "/snapshot", Query(), 0).AllowOrigin);
    }

    [Fact]
    public void Snapshot_has_no_cors_header_and_uses_the_latest_snapshot_source()
    {
        var answer = Gate("{\"cpu\":42}").Answer("http://localhost:1420", "/snapshot", Query(), 0);
        Assert.Equal(200, answer.Status);
        Assert.Equal("{\"cpu\":42}", answer.Json);
        Assert.Null(answer.AllowOrigin);
    }

    [Fact]
    public void Flight_returns_the_injected_json_with_the_events_cors_rule()
    {
        var gate = Gate(flight: () => "{\"records\":[]}");
        var answer = gate.Answer("tauri://localhost", "/flight", Query(), 0);
        Assert.Equal(200, answer.Status);
        Assert.Equal("{\"records\":[]}", answer.Json);
        Assert.Equal("tauri://localhost", answer.AllowOrigin);   // same rule as /system and /events
        Assert.Equal(200, gate.Answer("", "/flight", Query(), 0).Status);
        Assert.Null(gate.Answer("", "/flight", Query(), 0).AllowOrigin);
    }

    [Fact]
    public void Unknown_path_is_404()
    {
        var answer = Gate().Answer("tauri://localhost", "/does-not-exist", Query(), 0);
        Assert.Equal(404, answer.Status);
        Assert.Null(answer.Json);
        Assert.Null(answer.AllowOrigin);
    }

    [Fact]
    public void Days_are_clamped_to_one_through_ninety_and_default_to_thirty()
    {
        var asked = new List<int>();
        var gate = Gate(events: days => { asked.Add(days); return "events"; });

        gate.Answer("", "/events", Query("days", "0"), 0);
        gate.Answer("", "/events", Query("days", "-5"), 1_000);   // same clamped value, still cached
        gate.Answer("", "/events", Query("days", "100"), 2_000);
        gate.Answer("", "/events", Query("days", "7"), 3_000);
        gate.Answer("", "/events", Query(), 4_000);
        gate.Answer("", "/events", Query("days", "not a number"), 5_000);   // the default, still cached

        Assert.Equal([1, 90, 7, 30], asked);
    }

    [Fact]
    public void Events_cache_lasts_a_minute_or_five_seconds_with_refresh()
    {
        var calls = 0;
        var gate = Gate(events: _ => "events-" + ++calls);
        var query = Query("days", "5");
        var refresh = Query("days", "5", "refresh", "1");

        Assert.Equal("events-1", gate.Answer("", "/events", query, 1_000).Json);
        Assert.Equal("events-1", gate.Answer("", "/events", query, 60_999).Json);
        Assert.Equal(1, calls);

        Assert.Equal("events-2", gate.Answer("", "/events", query, 61_000).Json);   // 60 s after the first read
        Assert.Equal(2, calls);

        Assert.Equal("events-2", gate.Answer("tauri://localhost", "/events", refresh, 65_999).Json);
        Assert.Equal("events-3", gate.Answer("tauri://localhost", "/events", refresh, 66_000).Json);   // 5 s after the refresh read
        Assert.Equal(3, calls);
        Assert.Equal("events-3", gate.Answer("", "/events", query, 66_001).Json);     // a plain request uses that fresh answer
    }

    [Fact]
    public void System_is_read_once_until_refresh_is_asked_for()
    {
        var calls = 0;
        var gate = Gate(system: () => "system-" + ++calls);

        Assert.Equal("system-1", gate.Answer("", "/system", Query(), 0).Json);
        Assert.Equal("system-1", gate.Answer("", "/system", Query(), 1_000_000).Json);
        Assert.Equal(1, calls);

        Assert.Equal("system-2", gate.Answer("tauri://localhost", "/system", Query("refresh", "1"), 1_000_000).Json);
        Assert.Equal(2, calls);
        Assert.Equal("system-2", gate.Answer("", "/system", Query(), 2_000_000).Json);
        Assert.Equal(2, calls);
    }

    [Fact]
    public void Empty_origin_cannot_force_a_system_read_with_refresh()
    {
        var calls = 0;
        var gate = Gate(system: () => "system-" + ++calls);
        var refresh = Query("refresh", "1");

        Assert.Equal("system-1", gate.Answer("", "/system", Query(), 0).Json);
        Assert.Equal("system-1", gate.Answer("", "/system", refresh, 0).Json);   // a no-cors caller gets the cached answer
        Assert.Equal("system-1", gate.Answer("", "/system", refresh, 1_000_000).Json);
        Assert.Equal(1, calls);

        Assert.Equal("system-2", gate.Answer("tauri://localhost", "/system", refresh, 1_000_000).Json);
        Assert.Equal(2, calls);   // the app still forces a read from its own origin
    }

    [Fact]
    public void Empty_origin_cannot_force_an_events_read_with_refresh()
    {
        var calls = 0;
        var gate = Gate(events: _ => "events-" + ++calls);
        var plain = Query("days", "5");
        var refresh = Query("days", "5", "refresh", "1");

        Assert.Equal("events-1", gate.Answer("", "/events", plain, 1_000).Json);
        Assert.Equal("events-1", gate.Answer("", "/events", refresh, 7_000).Json);    // past the 5 s refresh window
        Assert.Equal("events-1", gate.Answer("", "/events", refresh, 30_000).Json);   // still inside the 60 s cache
        Assert.Equal(1, calls);

        Assert.Equal("events-2", gate.Answer("tauri://localhost", "/events", refresh, 30_001).Json);
        Assert.Equal(2, calls);   // the app still forces a read from its own origin
    }

    [Fact]
    public void System_and_events_caches_are_independent()
    {
        var systemCalls = 0;
        var eventCalls = 0;
        var gate = Gate(system: () => "system-" + ++systemCalls, events: _ => "events-" + ++eventCalls);

        Assert.Equal("system-1", gate.Answer("", "/system", Query(), 0).Json);
        Assert.Equal("events-1", gate.Answer("", "/events", Query(), 0).Json);
        Assert.Equal("system-1", gate.Answer("", "/system", Query(), 0).Json);
        Assert.Equal(1, systemCalls);
        Assert.Equal(1, eventCalls);
    }

    [Fact]
    public void CorsOrigin_returns_allowed_nonempty_origins_only()
    {
        var gate = Gate();
        Assert.Equal("http://localhost:1420", gate.CorsOrigin("http://localhost:1420"));
        Assert.Equal("tauri://localhost", gate.CorsOrigin("tauri://localhost"));
        Assert.Null(gate.CorsOrigin(""));
        Assert.Null(gate.CorsOrigin("https://evil.example"));
    }
}
