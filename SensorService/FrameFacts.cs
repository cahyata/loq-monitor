// LOQ Monitor | FrameFacts (pure decisions about the PresentMon frame stream)
// Author: cahyata
// Copyright (c) 2026 cahyata

// FpsMeter starts PresentMon and reads its output; everything decided from a line of CSV and the kept
// frame times lives here, so header discovery, row parsing and the statistics can be tested in isolation.
using System.Globalization;

static class FrameFacts
{
    public record FramePoint(long At, double Ms);
    public record FrameResult(float Fps, float FrameMs, float Low1Fps);
    public record FrameColumns(int Application, int ProcessId, int MsBetweenPresents);
    public record FrameRow(int Pid, double Ms);

    /// <summary>PresentMon can start a line with a UTF-8 BOM.</summary>
    public static string[] SplitLine(string line) => line.TrimStart('\uFEFF').Split(',');

    public static FrameColumns? FindColumns(string[] fields)
    {
        var app = Array.IndexOf(fields, "Application");
        var pid = Array.IndexOf(fields, "ProcessID");
        var ms = Array.IndexOf(fields, "MsBetweenPresents");
        return app < 0 || pid < 0 || ms < 0 ? null : new FrameColumns(app, pid, ms);
    }

    public static FrameRow? ParseRow(string[] fields, FrameColumns columns)
    {
        if (fields.Length <= Math.Max(columns.ProcessId, columns.MsBetweenPresents)) return null;
        if (!int.TryParse(fields[columns.ProcessId], out var pid)) return null;
        if (!double.TryParse(fields[columns.MsBetweenPresents], NumberStyles.Float, CultureInfo.InvariantCulture, out var ms) || ms <= 0) return null;
        return new FrameRow(pid, ms);
    }

    /// <summary>
    /// Drops the queues of processes whose newest frame is older than <paramref name="keepMs"/>, so a
    /// process that stops presenting does not keep a frame queue for the rest of the tracing session.
    /// Returns how many queues were dropped.
    /// </summary>
    public static int PruneStale(Dictionary<int, Queue<(long At, double Ms)>> frames, long now, int keepMs)
    {
        var stale = frames.Where(kv => kv.Value.Count == 0 || now - kv.Value.Last().At > keepMs)
            .Select(kv => kv.Key).ToArray();
        foreach (var pid in stale) frames.Remove(pid);
        return stale.Length;
    }

    /// <summary>
    /// The frames the program in front presented: null when none is recent, and otherwise the rate and
    /// frame time over the last second plus the 1% low over all kept frames.
    /// </summary>
    public static FrameResult? Compute(IReadOnlyList<FramePoint> frames, long now, int windowMs = 1000, int staleMs = 2000)
    {
        if (frames.Count == 0) return null;
        if (now - frames[^1].At > staleMs) return null;
        var recent = frames.Where(x => now - x.At <= windowMs).Select(x => x.Ms).ToArray();
        if (recent.Length == 0) return null;
        var avg = recent.Average();

        // 1% low: the average frame time of the slowest 1% of frames in the kept history.
        var sorted = frames.Select(x => x.Ms).OrderByDescending(x => x).ToArray();
        var worst = Math.Max(1, sorted.Length / 100);
        var low = sorted.Take(worst).Average();
        return new FrameResult((float)Math.Round(1000 / avg, 1), (float)Math.Round(avg, 1), (float)Math.Round(1000 / low, 1));
    }
}
