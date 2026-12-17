// LOQ Monitor | FpsMeter (frame rate of the game in front)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Diagnostics;
using System.Runtime.InteropServices;

/// <summary>
/// Measures the frame rate of the program that has the foreground window, using PresentMon.
/// PresentMon only reads Windows trace events about presented frames. It injects nothing into the
/// game, so anti-cheat systems have nothing to object to. It starts when the first client asks for
/// frame data and stops when the last one lets go, because tracing has a small cost.
/// </summary>
sealed class FpsMeter : IOnDemand, IDisposable
{
    const string SessionName = "LOQMonitorFps";
    const int KeepMs = 6000;      // how much frame history to keep
    const int WindowMs = 1000;    // frames averaged for FPS and frame time
    const int StaleMs = 2000;     // no frames for this long means nothing is presenting

    readonly object _gate = new();
    readonly Dictionary<int, Queue<(long At, double Ms)>> _frames = new();
    readonly string? _exe;
    readonly CountedDemand _demand;
    Process? _proc;
    IntPtr _job;

    public FpsMeter()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "PresentMon.exe");
        _exe = File.Exists(path) ? path : null;
        _demand = new CountedDemand(_gate,
            start: () => { if (_proc is null) Start(); },
            stop: () => { if (_proc is not null) Stop(); },
            now: () => Environment.TickCount64, stopDelayMs: 5000);
    }

    /// <summary>False when PresentMon.exe is not next to the service.</summary>
    public bool Available => _exe is not null;

    public void Acquire() => _demand.Acquire();

    public void Release() => _demand.Release();

    /// <summary>Called once per second: stops PresentMon a few seconds after the last client let go.</summary>
    public void Tick() => _demand.Tick();

    void Start()
    {
        if (_exe is null) return;
        try
        {
            var psi = new ProcessStartInfo(_exe)
            {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true,
                WorkingDirectory = Path.GetDirectoryName(_exe)!,
            };
            foreach (var a in new[] { "--output_stdout", "--no_console_stats", "--stop_existing_session", "--session_name", SessionName,
                                      "--no_track_input", "--no_track_gpu" })
                psi.ArgumentList.Add(a);
            var p = Process.Start(psi);
            if (p is null) return;
            _proc = p;
            Log("PresentMon started, pid " + p.Id);
            AttachToJob(p);
            _ = Task.Run(() => ReadLoop(p));
        }
        catch (Exception e) { Log("PresentMon failed to start: " + e.Message); _proc = null; }
    }

    void Stop()
    {
        var p = _proc; _proc = null;
        Log("PresentMon stopped");
        try { if (p is { HasExited: false }) p.Kill(true); } catch { }
        finally { p?.Dispose(); }   // Kill does not release the process handle; every start/stop would leak one
        lock (_frames) _frames.Clear();
    }

    void ReadLoop(Process p)
    {
        try
        {
            FrameFacts.FrameColumns? columns = null;
            string? line;
            while ((line = p.StandardOutput.ReadLine()) is not null)
            {
                var f = FrameFacts.SplitLine(line);
                if (columns is null)
                {
                    columns = FrameFacts.FindColumns(f);
                    if (columns is null) continue;   // not the header yet
                    continue;
                }
                var row = FrameFacts.ParseRow(f, columns);
                if (row is null) continue;
                var now = Environment.TickCount64;
                lock (_frames)
                {
                    var isNew = !_frames.TryGetValue(row.Pid, out var q);
                    if (isNew) _frames[row.Pid] = q = new Queue<(long, double)>();
                    q!.Enqueue((now, row.Ms));
                    while (q.Count > 0 && now - q.Peek().At > KeepMs) q.Dequeue();
                    // A program that stopped presenting keeps its queue forever otherwise. Pruning after the
                    // enqueue keeps the queue just created, which is no longer empty.
                    if (isNew) FrameFacts.PruneStale(_frames, now, KeepMs);
                }
            }
        }
        catch { /* the process was stopped */ }
    }

    /// <summary>The latest reading for the program in front, or null when nothing is presenting.</summary>
    public FpsInfo? Current()
    {
        if (_proc is null) return null;
        var fg = ForegroundPid();
        if (fg == 0) return null;
        (long At, double Ms)[] all;
        lock (_frames)
        {
            FrameFacts.PruneStale(_frames, Environment.TickCount64, KeepMs);
            if (!_frames.TryGetValue(fg, out var q) || q.Count == 0) return null;
            all = q.ToArray();
        }
        var stats = FrameFacts.Compute(all.Select(x => new FrameFacts.FramePoint(x.At, x.Ms)).ToArray(),
            Environment.TickCount64, WindowMs, StaleMs);
        if (stats is null) return null;

        string? name = null;
        try { name = Process.GetProcessById(fg).ProcessName; } catch { }
        return new FpsInfo(name, stats.Fps, stats.FrameMs, stats.Low1Fps);
    }

    public void Dispose() { lock (_gate) { _demand.Reset(); Stop(); } if (_job != IntPtr.Zero) CloseHandle(_job); }

    static void Log(string msg)
    {
        try { File.AppendAllText(Path.Combine(AppContext.BaseDirectory, "service.log"), $"{DateTime.Now:s} {msg}{Environment.NewLine}"); } catch { }
    }

    // ---- foreground window and child process cleanup ----
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

    static int ForegroundPid()
    {
        var h = GetForegroundWindow();
        if (h == IntPtr.Zero) return 0;
        GetWindowThreadProcessId(h, out var pid);
        return (int)pid;
    }

    // A job object makes Windows end PresentMon when the service exits, even if it is killed.
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attrs, string? name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, int size);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimits { public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags; public UIntPtr MinWs, MaxWs; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint Priority, Scheduling; }
    [StructLayout(LayoutKind.Sequential)]
    struct IoCounters { public ulong a, b, c, d, e, f; }
    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimits { public BasicLimits Basic; public IoCounters Io; public UIntPtr ProcessMem, JobMem, PeakProcessMem, PeakJobMem; }

    void AttachToJob(Process p)
    {
        try
        {
            if (_job == IntPtr.Zero)
            {
                _job = CreateJobObject(IntPtr.Zero, null);
                var info = new ExtendedLimits { Basic = { LimitFlags = 0x2000 } };   // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                var size = Marshal.SizeOf<ExtendedLimits>();
                var ptr = Marshal.AllocHGlobal(size);
                try { Marshal.StructureToPtr(info, ptr, false); SetInformationJobObject(_job, 9, ptr, size); }   // 9 = extended limit information
                finally { Marshal.FreeHGlobal(ptr); }
            }
            AssignProcessToJobObject(_job, p.Handle);
        }
        catch (Exception e) { Log("job object failed: " + e.Message); }
    }
}
