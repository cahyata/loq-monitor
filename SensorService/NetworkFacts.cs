// LOQ Monitor | NetworkFacts (pure decisions about the route, ping and Wi-Fi link)
// Author: cahyata
// Copyright (c) 2026 cahyata

// The Windows calls that find a route, send a ping or query wlanapi.dll stay in NetProbe. This file only
// decides from plain values: which route wins, what the reply window says, and what the Wi-Fi blob holds.
using System.Net;
using System.Text;

record WifiConnection(string Ssid, int SignalPct, int RxKbps, int TxKbps, int Phy);

static class NetworkFacts
{
    /// <summary>An up adapter with the gateway and first IPv4 DNS server Windows gave it.</summary>
    public record RouteCandidate(string Adapter, IPAddress? Gateway, IPAddress? Dns, bool Wired, string? Description = null, int? LinkMbps = null);

    /// <summary>The link speed in Mbps from the bits per second Windows reports; null when it is unknown (zero, negative or the unset marker).</summary>
    public static int? LinkMbps(long bitsPerSecond) =>
        bitsPerSecond is > 0 and < long.MaxValue / 2 ? (int)Math.Min(int.MaxValue, bitsPerSecond / 1_000_000) : null;

    /// <summary>Prefer a wired adapter, otherwise keep Windows' order; an adapter without a gateway cannot be the route.</summary>
    public static RouteCandidate? PickRoute(IReadOnlyList<RouteCandidate> candidates) =>
        candidates.Where(c => c.Gateway is not null).OrderBy(c => c.Wired ? 0 : 1).FirstOrDefault();

    /// <summary>
    /// Statistics over the last replies. -1 is a lost reply and the current reply is the last element.
    /// An empty window has no sample yet, so it reports no loss.
    /// </summary>
    public static (int? RttMs, float? AvgMs, float? JitterMs, float LossPct) PingStats(IReadOnlyList<int> window)
    {
        if (window.Count == 0) return (null, null, null, 0);
        var ok = window.Where(x => x >= 0).ToArray();
        double jitter = 0;
        for (var i = 1; i < ok.Length; i++) jitter += Math.Abs(ok[i] - ok[i - 1]);
        var last = window[^1];
        return (last >= 0 ? last : null,
            ok.Length > 0 ? (float)Math.Round(ok.Average(), 1) : null,
            ok.Length > 1 ? (float)Math.Round(jitter / (ok.Length - 1), 1) : null,
            (float)Math.Round(100.0 * (window.Count - ok.Length) / window.Count, 0));
    }

    public static string Standard(int phy) => phy switch
    {
        4 => "802.11a", 5 => "802.11b", 6 => "802.11g", 7 => "Wi-Fi 4 (802.11n)", 8 => "Wi-Fi 5 (802.11ac)",
        10 => "Wi-Fi 6 (802.11ax)", 11 => "Wi-Fi 7 (802.11be)", _ => "Wi-Fi",
    };

    /// <summary>
    /// The band of a channel, or null when the channel number does not settle it. 6 GHz Wi-Fi reuses the low
    /// numbers of 2.4 GHz and the high numbers of 5 GHz, so for Wi-Fi 6 and 7 (or an unknown PHY) only the
    /// 5 GHz channels from 36 to 144 are certain. Wi-Fi 4 and older cannot use 6 GHz, so their channel decides.
    /// </summary>
    public static string? Band(int? channel, int phy)
    {
        if (channel is not { } c) return null;
        if (phy is >= 4 and <= 8)
            return c is >= 1 and <= 14 ? "2.4 GHz" : c is >= 32 and <= 177 ? "5 GHz" : null;
        return c is >= 36 and <= 144 && c % 4 == 0 ? "5 GHz" : null;
    }

    /// <summary>
    /// WLAN_CONNECTION_ATTRIBUTES: state (4), mode (4), profile name (512), then the association attributes at
    /// 520: SSID length, SSID bytes, PHY type at 568, signal at 576 and the link speeds at 580 and 584.
    /// </summary>
    public static WifiConnection ParseConnection(byte[] data)
    {
        var room = Math.Max(0, Math.Min(32, data.Length - 524));
        var ssidLen = Math.Clamp(BitConverter.ToInt32(data, 520), 0, room);
        var ssid = new byte[ssidLen];
        Array.Copy(data, 524, ssid, 0, ssidLen);
        return new WifiConnection(Encoding.UTF8.GetString(ssid),
            BitConverter.ToInt32(data, 576), BitConverter.ToInt32(data, 580), BitConverter.ToInt32(data, 584),
            BitConverter.ToInt32(data, 568));
    }
}
