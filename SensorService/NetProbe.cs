// LOQ Monitor | NetProbe (Wi-Fi link and ping to the router and the DNS server)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;

/// <summary>
/// Reads the Wi-Fi connection from the Windows WLAN API and measures ping to the default gateway
/// (the router) and to the DNS server of the same connection. It never contacts a host the machine
/// does not already use. It runs only while a client has asked for it and then every two seconds.
/// </summary>
sealed class NetProbe : IOnDemand, IDisposable
{
    const int EveryMs = 2000, Keep = 30, TimeoutMs = 1000;

    readonly object _gate = new();   // one lock for the lifecycle, the reply windows and the published link
    readonly Dictionary<string, Queue<int>> _rtts = new() { ["gateway"] = new(), ["dns"] = new() };   // -1 is a lost reply
    readonly CountedDemand _demand;
    Timer? _timer;
    int _busy, _generation;
    volatile NetworkInfo? _latest;

    public NetProbe() => _demand = new CountedDemand(_gate,
        start: () => _timer ??= new Timer(_ => _ = SampleAsync(), null, 0, EveryMs),
        stop: Stop);

    void Stop()
    {
        _timer?.Dispose(); _timer = null;
        lock (_gate)
        {
            _generation++;   // a sample that started before this cannot publish after the stop or the next start
            _latest = null;
            foreach (var q in _rtts.Values) q.Clear();
        }
    }

    public NetworkInfo? Current => _latest;

    public void Acquire() => _demand.Acquire();

    public void Release() => _demand.Release();

    async Task SampleAsync()
    {
        if (Interlocked.Exchange(ref _busy, 1) == 1) return;
        int generation;
        lock (_gate) generation = _generation;
        try
        {
            var (adapter, gateway, dns, ethernet) = Route();
            var pings = await Task.WhenAll(Ping(gateway), Ping(dns));
            var gatewayInfo = Stats("gateway", gateway, pings[0], generation);
            var dnsInfo = Stats("dns", dns, pings[1], generation);
            var wifi = Wifi.Read();
            lock (_gate)
            {
                if (generation != _generation) return;   // stopped or restarted while the pings were in flight
                _latest = new NetworkInfo(adapter, wifi, gatewayInfo, dnsInfo, ethernet);
            }
        }
        catch { /* keep the previous result */ }
        finally { Volatile.Write(ref _busy, 0); }
    }

    /// <summary>The connection that has a default gateway, preferring a wired one, its first IPv4 DNS server, and the wired link when that is the route.</summary>
    static (string? Adapter, IPAddress? Gateway, IPAddress? Dns, EthernetInfo? Ethernet) Route()
    {
        var candidates = NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType is not (NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel))
            .Select(n => (Nic: n, Props: n.GetIPProperties()))
            .Select(x => new NetworkFacts.RouteCandidate(
                x.Nic.Name,
                x.Props.GatewayAddresses.Select(g => g.Address).FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork && !a.Equals(IPAddress.Any)),
                x.Props.DnsAddresses.FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork),
                x.Nic.NetworkInterfaceType == NetworkInterfaceType.Ethernet,
                x.Nic.Description,
                NetworkFacts.LinkMbps(x.Nic.Speed)))
            .ToList();
        var best = NetworkFacts.PickRoute(candidates);
        if (best is null) return (null, null, null, null);
        var ethernet = best.Wired ? new EthernetInfo(best.Description ?? best.Adapter, best.LinkMbps) : null;
        return (best.Adapter, best.Gateway, best.Dns, ethernet);
    }

    static async Task<int?> Ping(IPAddress? ip)
    {
        if (ip is null) return null;
        try
        {
            using var p = new Ping();
            var r = await p.SendPingAsync(ip, TimeoutMs);
            return r.Status == IPStatus.Success ? (int)r.RoundtripTime : -1;
        }
        catch { return -1; }
    }

    PingInfo? Stats(string key, IPAddress? ip, int? rtt, int generation)
    {
        if (ip is null || rtt is null) return null;
        int[] window;
        lock (_gate)
        {
            if (generation != _generation) return null;   // do not feed a pre-stop reply into the next run's window
            var q = _rtts[key];
            q.Enqueue(rtt.Value);
            while (q.Count > Keep) q.Dequeue();
            window = q.ToArray();
        }
        var (last, avg, jitter, loss) = NetworkFacts.PingStats(window);
        return new PingInfo(ip.ToString(), last, avg, jitter, loss);
    }

    public void Dispose()
    {
        _timer?.Dispose(); _timer = null;
        lock (_gate) { _generation++; _latest = null; }
    }
}

/// <summary>The current Wi-Fi connection from wlanapi.dll. Read only.</summary>
static class Wifi
{
    [DllImport("wlanapi.dll")] static extern uint WlanOpenHandle(uint version, IntPtr reserved, out uint negotiated, out IntPtr handle);
    [DllImport("wlanapi.dll")] static extern uint WlanCloseHandle(IntPtr handle, IntPtr reserved);
    [DllImport("wlanapi.dll")] static extern uint WlanEnumInterfaces(IntPtr handle, IntPtr reserved, out IntPtr list);
    [DllImport("wlanapi.dll")] static extern uint WlanQueryInterface(IntPtr handle, byte[] iface, int opcode, IntPtr reserved, out int size, out IntPtr data, out int type);
    [DllImport("wlanapi.dll")] static extern void WlanFreeMemory(IntPtr memory);

    const int CurrentConnection = 7, ChannelNumber = 8;

    public static WifiInfo? Read()
    {
        var handle = IntPtr.Zero;
        try
        {
            if (WlanOpenHandle(2, IntPtr.Zero, out _, out handle) != 0) return null;
            if (WlanEnumInterfaces(handle, IntPtr.Zero, out var list) != 0) return null;
            try
            {
                // WLAN_INTERFACE_INFO_LIST: a count and an index (8 bytes), then 532 bytes per interface (GUID, name, state).
                var count = Marshal.ReadInt32(list);
                for (var i = 0; i < count; i++)
                {
                    var item = IntPtr.Add(list, 8 + i * 532);
                    if (Marshal.ReadInt32(item, 528) != 1) continue;   // 1 means connected
                    var guid = new byte[16];
                    Marshal.Copy(item, guid, 0, 16);
                    var info = Query(handle, guid);
                    if (info is not null) return info;
                }
            }
            finally { WlanFreeMemory(list); }
        }
        catch (Exception) { /* no WLAN service or no adapter */ }
        finally { if (handle != IntPtr.Zero) WlanCloseHandle(handle, IntPtr.Zero); }
        return null;
    }

    static WifiInfo? Query(IntPtr handle, byte[] guid)
    {
        if (WlanQueryInterface(handle, guid, CurrentConnection, IntPtr.Zero, out _, out var data, out _) != 0) return null;
        try
        {
            // WLAN_CONNECTION_ATTRIBUTES: state (4), mode (4), profile name (512), then the association attributes at 520.
            var blob = new byte[588];
            Marshal.Copy(data, blob, 0, blob.Length);
            var connection = NetworkFacts.ParseConnection(blob);

            int? channel = null;
            if (WlanQueryInterface(handle, guid, ChannelNumber, IntPtr.Zero, out _, out var ch, out _) == 0)
            {
                try { channel = Marshal.ReadInt32(ch); } finally { WlanFreeMemory(ch); }
            }
            return new WifiInfo(connection.Ssid, connection.SignalPct, connection.RxKbps / 1000, connection.TxKbps / 1000,
                NetworkFacts.Standard(connection.Phy), channel, NetworkFacts.Band(channel, connection.Phy));
        }
        finally { WlanFreeMemory(data); }
    }
}
