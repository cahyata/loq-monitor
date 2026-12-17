// LOQ Monitor | FlightRecorder (keeps the readings from just before a crash)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Text.Json;
using System.Text.Json.Serialization;

/// <summary>
/// One reading of the flight recorder. A missing or non-finite sensor is null and left out of the JSON line.
/// The fields are a flat copy of a Snapshot: no program names, serial numbers or user name are kept.
/// </summary>
record FlightSample(long T, float? CpuTemp, float? CpuLoad, float? CpuClock, float? CpuPower, int? CpuFan,
    float? GpuTemp, float? GpuHotspot, float? GpuLoad, float? GpuPower, float? GpuClock, int? GpuFan,
    float? VramUsed, float? RamLoad, int? Throttle, float? Battery, bool? Ac, int? Mode)
{
    public static FlightSample From(Snapshot s) => new(
        s.Ts,
        Finite(s.Cpu.TempC), Finite(s.Cpu.Load), Finite(s.Cpu.ClockMHz), Finite(s.Cpu.PowerW), s.Cpu.FanRpm,
        Finite(s.Gpu.TempC), Finite(s.Gpu.HotspotC), Finite(s.Gpu.Load), Finite(s.Gpu.PowerW),
        Finite(s.Gpu.CoreClockMHz), s.Gpu.FanRpm, Finite(s.Gpu.VramUsedMB), Finite(s.Ram.LoadPct),
        s.Gpu.ThrottleMask, Finite(s.Battery?.LevelPct), s.Battery?.AcOnline, s.PowerMode);

    static float? Finite(float? value) => value.HasValue && float.IsFinite(value.Value) ? value : null;
}

/// <summary>
/// Writes one JSON line per second into two live segment files. On the next start, the last 600 samples of
/// the previous run become a run-&lt;end&gt;.jsonl record; the 10 newest records are kept. There is no clean
/// shutdown marker, because Windows does not reliably tell the process that it is closing. Every file error
/// is swallowed and logged at most once per 30 seconds, so a full disk never stops the sensor loop.
/// </summary>
sealed class FlightRecorder : IDisposable
{
    public const int SegmentSize = 600, KeepRecords = 10, FlushEvery = 5;

    static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    readonly string _folder;
    readonly Action<string>? _log;
    FileStream? _stream;
    StreamWriter? _writer;
    int _inSegment;
    int _added;
    long _lastLog = -30_000;   // allows the first failure to be reported
    bool _disposed;

    public FlightRecorder(string folder, Action<string>? log = null)
    {
        _folder = folder;
        _log = log;
        try
        {
            Directory.CreateDirectory(folder);
            ArchivePrevious();
        }
        catch (Exception e) { Report("start failed: " + e.Message); }
    }

    public void Add(FlightSample sample)
    {
        if (_disposed) return;
        try
        {
            if (_inSegment >= SegmentSize) Roll();
            EnsureWriter();
            _writer!.WriteLine(JsonSerializer.Serialize(sample, JsonOptions));
            _inSegment++;
            if (++_added % FlushEvery == 0)
            {
                _writer.Flush();
                _stream!.Flush(true);
            }
        }
        catch (Exception e) { Report("write failed: " + e.Message); }
    }

    /// <summary>The past runs, newest first, in the shape the app reads: {"records":[{start,end,samples}]}.</summary>
    public string Json()
    {
        var records = new List<object>();
        try
        {
            foreach (var (_, path) in RunFiles())
            {
                var samples = ReadSamples(path);
                if (samples.Count == 0) continue;
                records.Add(new { start = samples[0].T, end = samples[samples.Count - 1].T, samples });
            }
        }
        catch (Exception e) { Report("read failed: " + e.Message); }
        return JsonSerializer.Serialize(new { records }, JsonOptions);
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        try
        {
            if (_writer is not null)
            {
                _writer.Flush();
                _stream?.Flush(true);
            }
        }
        catch (Exception e) { Report("close failed: " + e.Message); }
        CloseWriter();
    }

    void EnsureWriter()
    {
        if (_writer is not null) return;
        _stream = new FileStream(Path.Combine(_folder, "live.jsonl"), FileMode.Append, FileAccess.Write, FileShare.Read);
        _writer = new StreamWriter(_stream);
    }

    // A full first segment replaces the older one; the new samples go into a fresh live file.
    // When the move fails the recorder keeps appending to the live file and tries the roll again after
    // RetryRollAfter more samples, so a locked or full folder never stops the recording.
    const int RetryRollAfter = 30;

    void Roll()
    {
        CloseWriter();
        try
        {
            File.Move(Path.Combine(_folder, "live.jsonl"), Path.Combine(_folder, "live-old.jsonl"), true);
            _inSegment = 0;
        }
        catch (Exception e)
        {
            _inSegment = SegmentSize - RetryRollAfter;
            Report("roll failed: " + e.Message);
        }
    }

    void CloseWriter()
    {
        try { _writer?.Dispose(); } catch { }
        _writer = null;
        _stream = null;
    }

    void ArchivePrevious()
    {
        var live = Path.Combine(_folder, "live.jsonl");
        var old = Path.Combine(_folder, "live-old.jsonl");

        var samples = new List<FlightSample>();
        if (File.Exists(old)) samples.AddRange(ReadSamples(old));
        if (File.Exists(live)) samples.AddRange(ReadSamples(live));
        if (samples.Count > 0)
        {
            var kept = samples.Count > SegmentSize ? samples.GetRange(samples.Count - SegmentSize, SegmentSize) : samples;
            var run = Path.Combine(_folder, $"run-{kept[kept.Count - 1].T}.jsonl");
            using (var stream = new FileStream(run, FileMode.Create, FileAccess.Write, FileShare.Read))
            using (var writer = new StreamWriter(stream))
            {
                foreach (var sample in kept) writer.WriteLine(JsonSerializer.Serialize(sample, JsonOptions));
                writer.Flush();
                stream.Flush(true);
            }
        }
        // Only now, so a failed write leaves the live files for the next start.
        TryDelete(live);
        TryDelete(old);
        TrimRecords();
    }

    void TrimRecords()
    {
        foreach (var (_, path) in RunFiles().Skip(KeepRecords)) TryDelete(path);
    }

    IEnumerable<(long End, string Path)> RunFiles()
    {
        var found = new List<(long End, string Path)>();
        foreach (var file in Directory.GetFiles(_folder, "run-*.jsonl"))
        {
            var name = Path.GetFileNameWithoutExtension(file);
            if (name.StartsWith("run-", StringComparison.Ordinal) && long.TryParse(name.AsSpan(4), out var end))
                found.Add((end, file));
        }
        return found.OrderByDescending(x => x.End);
    }

    static List<FlightSample> ReadSamples(string path)
    {
        var list = new List<FlightSample>();
        foreach (var line in File.ReadLines(path))
        {
            try
            {
                if (JsonSerializer.Deserialize<FlightSample>(line, JsonOptions) is { } sample) list.Add(sample);
            }
            catch (JsonException) { }   // a torn or NUL-filled last line is skipped
        }
        return list;
    }

    static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { }
    }

    void Report(string message)
    {
        if (_log is null) return;
        var tick = Environment.TickCount64;
        if (tick - _lastLog < 30_000) return;
        _lastLog = tick;
        try { _log("flight recorder: " + message); } catch { }
    }
}
