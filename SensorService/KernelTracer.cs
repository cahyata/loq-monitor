// LOQ Monitor | KernelTracer (which programs use the drives and the network)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Diagnostics;
using System.Net;
using Microsoft.Diagnostics.Tracing.Parsers;
using Microsoft.Diagnostics.Tracing.Session;

/// <summary>
/// Listens to the Windows kernel's disk and network events (ETW). The disk events count only data that really goes
/// to or from a drive, and the TCP and UDP events only name the process and the size, so no content is seen. The
/// per-process I/O counters of Windows cannot do this: they mix pipes, network and cached reads. Needs
/// administrator rights. The trace session runs only while this object exists.
/// </summary>
sealed class KernelTracer : IDisposable
{
    const string SessionName = "LOQMonitorDisk";   // also covers the network; the name stays so that an update still stops an older trace

    readonly ProgramTraffic _disk = new(), _network = new();
    readonly Stopwatch _clock = Stopwatch.StartNew();
    readonly TraceEventSession _session;

    KernelTracer(TraceEventSession session) => _session = session;

    /// <summary>Starts the trace, or returns null when Windows does not allow it.</summary>
    public static KernelTracer? Start()
    {
        TraceEventSession? session = null;
        try
        {
            session = new TraceEventSession(SessionName);   // replaces a session left behind by an earlier run
            // Process and thread events are needed to tell which process a disk request belongs to.
            session.EnableKernelProvider(KernelTraceEventParser.Keywords.DiskIO | KernelTraceEventParser.Keywords.NetworkTCPIP
                | KernelTraceEventParser.Keywords.Process | KernelTraceEventParser.Keywords.Thread);
            var tracer = new KernelTracer(session);
            tracer.Listen(session.Source.Kernel);
            var source = session.Source;
            new Thread(() => { try { source.Process(); } catch { /* the session was closed */ } }) { IsBackground = true, Name = "kernel trace" }.Start();
            return tracer;
        }
        catch
        {
            session?.Dispose();
            return null;
        }
    }

    void Listen(KernelTraceEventParser kernel)
    {
        kernel.DiskIORead += e => _disk.Add(e.ProcessID, e.ProcessName, e.TransferSize, 0);
        kernel.DiskIOWrite += e => _disk.Add(e.ProcessID, e.ProcessName, 0, e.TransferSize);

        kernel.TcpIpRecv += e => Network(e.ProcessID, e.ProcessName, e.saddr, e.daddr, e.size, 0);
        kernel.TcpIpRecvIPV6 += e => Network(e.ProcessID, e.ProcessName, e.saddr, e.daddr, e.size, 0);
        kernel.UdpIpRecv += e => Network(e.ProcessID, e.ProcessName, e.saddr, e.daddr, e.size, 0);
        kernel.UdpIpRecvIPV6 += e => Network(e.ProcessID, e.ProcessName, e.saddr, e.daddr, e.size, 0);
        kernel.TcpIpSend += e => Network(e.ProcessID, e.ProcessName, e.saddr, e.daddr, 0, e.size);
        kernel.TcpIpSendIPV6 += e => Network(e.ProcessID, e.ProcessName, e.saddr, e.daddr, 0, e.size);
        kernel.UdpIpSend += e => Network(e.ProcessID, e.ProcessName, e.saddr, e.daddr, 0, e.size);
        kernel.UdpIpSendIPV6 += e => Network(e.ProcessID, e.ProcessName, e.saddr, e.daddr, 0, e.size);
    }

    void Network(int pid, string name, IPAddress source, IPAddress destination, int received, int sent)
    {
        if (ProgramTraffic.LeavesTheMachine(source, destination)) _network.Add(pid, name, received, sent);
    }

    /// <summary>Stops a session that outlived the service, for example after the process was ended.</summary>
    public static void StopLeftover()
    {
        try { using var old = TraceEventSession.GetActiveSession(SessionName); old?.Stop(); }
        catch { /* none, or not allowed */ }
    }

    /// <summary>The busiest programs on the drives and on the network since the last call (see <see cref="ProgramTraffic.Drain"/>).</summary>
    public (TrafficRow[] Disk, TrafficRow[] Network) Drain(IReadOnlyDictionary<int, string> nameOfPid,
        (double MinPerSecond, int Top) disk, (double MinPerSecond, int Top) network)
    {
        var seconds = _clock.Elapsed.TotalSeconds;
        _clock.Restart();
        return (_disk.Drain(seconds, nameOfPid, disk.MinPerSecond, disk.Top),
                _network.Drain(seconds, nameOfPid, network.MinPerSecond, network.Top));
    }

    public void Dispose() => _session.Dispose();
}
