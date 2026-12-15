// LOQ Monitor | Tests for the pure route, ping and Wi-Fi decisions
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Net;
using Xunit;

public class NetworkFactsTests
{
    [Fact]
    public void Prefers_a_wired_route_but_only_among_adapters_with_a_gateway()
    {
        var wifi = new NetworkFacts.RouteCandidate("Wi-Fi", IPAddress.Parse("192.168.1.1"), IPAddress.Parse("1.1.1.1"), false);
        var otherWifi = new NetworkFacts.RouteCandidate("Wi-Fi 2", IPAddress.Parse("10.0.0.2"), IPAddress.Parse("9.9.9.9"), false);
        var wired = new NetworkFacts.RouteCandidate("Ethernet", IPAddress.Parse("10.0.0.1"), IPAddress.Parse("8.8.8.8"), true);
        var noGateway = new NetworkFacts.RouteCandidate("Unrelated", null, IPAddress.Parse("4.4.4.4"), true);

        var best = NetworkFacts.PickRoute([wifi, noGateway, otherWifi, wired])!;
        Assert.Equal("Ethernet", best.Adapter);
        Assert.Equal(IPAddress.Parse("8.8.8.8"), best.Dns);

        var fallback = NetworkFacts.PickRoute([wifi, noGateway, otherWifi])!;
        Assert.Equal("Wi-Fi", fallback.Adapter);   // Windows' order is kept among wireless adapters
        Assert.Null(NetworkFacts.PickRoute([noGateway]));
        Assert.Null(NetworkFacts.PickRoute([]));
    }

    [Fact]
    public void Converts_the_link_speed_to_mbps_and_treats_unset_values_as_unknown()
    {
        Assert.Equal(2500, NetworkFacts.LinkMbps(2_500_000_000));
        Assert.Equal(100, NetworkFacts.LinkMbps(100_000_000));
        Assert.Null(NetworkFacts.LinkMbps(0));
        Assert.Null(NetworkFacts.LinkMbps(-1));
        Assert.Null(NetworkFacts.LinkMbps(long.MaxValue));
    }

    [Fact]
    public void Reports_no_jitter_or_average_with_no_or_one_reply()
    {
        var empty = NetworkFacts.PingStats([]);
        Assert.Null(empty.RttMs);
        Assert.Null(empty.AvgMs);
        Assert.Null(empty.JitterMs);
        Assert.Equal(0f, empty.LossPct);

        var one = NetworkFacts.PingStats([42]);
        Assert.Equal(42, one.RttMs);
        Assert.Equal(42f, one.AvgMs);
        Assert.Null(one.JitterMs);
        Assert.Equal(0, one.LossPct);
    }

    [Fact]
    public void Counts_every_lost_reply_and_measures_jitter_between_the_replies_that_came_back()
    {
        var lost = NetworkFacts.PingStats([-1, -1, -1]);
        Assert.Null(lost.RttMs);
        Assert.Null(lost.AvgMs);
        Assert.Null(lost.JitterMs);
        Assert.Equal(100f, lost.LossPct);

        var mixed = NetworkFacts.PingStats([10, -1, 20, 30]);
        Assert.Equal(30, mixed.RttMs);
        Assert.Equal(20f, mixed.AvgMs);
        Assert.Equal(10f, mixed.JitterMs);
        Assert.Equal(25f, mixed.LossPct);
    }

    [Fact]
    public void Reads_the_wifi_connection_from_a_synthetic_blob()
    {
        var blob = new byte[588];
        Put(blob, 520, 7);                       // SSID length
        "TestNet"u8.CopyTo(blob.AsSpan(524));
        Put(blob, 568, 8);                       // PHY type: Wi-Fi 5
        Put(blob, 576, 65);                      // signal percent
        Put(blob, 580, 866_000);                 // receive link speed in kbps
        Put(blob, 584, 780_000);                 // transmit link speed in kbps

        var connection = NetworkFacts.ParseConnection(blob);

        Assert.Equal("TestNet", connection.Ssid);
        Assert.Equal(65, connection.SignalPct);
        Assert.Equal(866_000, connection.RxKbps);
        Assert.Equal(780_000, connection.TxKbps);
        Assert.Equal(8, connection.Phy);
        Assert.Equal("Wi-Fi 5 (802.11ac)", NetworkFacts.Standard(connection.Phy));
        Assert.Equal("5 GHz", NetworkFacts.Band(44));
        Assert.Equal("2.4 GHz", NetworkFacts.Band(11));
        Assert.Null(NetworkFacts.Band(180));
        Assert.Null(NetworkFacts.Band(null));
    }

    [Fact]
    public void Truncates_an_over_long_ssid_to_the_wlan_limit()
    {
        var blob = new byte[588];
        Put(blob, 520, 64);
        Enumerable.Range(0, 64).Select(i => (byte)('a' + i % 26)).ToArray().CopyTo(blob, 524);

        Assert.Equal(32, NetworkFacts.ParseConnection(blob).Ssid.Length);
    }

    static void Put(byte[] bytes, int offset, int value) => BitConverter.GetBytes(value).CopyTo(bytes, offset);
}
