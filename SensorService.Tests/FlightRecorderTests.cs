// LOQ Monitor | Tests for the recorder that keeps the readings from just before a crash
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Text.Json;
using Xunit;

public sealed class FlightRecorderTests
{
    // Each test owns its own folder, so one run cannot see another's live files or records.
    sealed class TempFolder : IDisposable
    {
        public string Path { get; }
        public TempFolder()
        {
            Path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "loq-flight-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(Path);
        }
        public void Dispose() { try { Directory.Delete(Path, true); } catch { } }
    }

    static FlightSample Sample(long t, float? cpuTemp = null) => new(t, cpuTemp, null, null, null, null,
        null, null, null, null, null, null, null, null, null, null, null, null);

    static JsonElement Records(string json)
    {
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.GetProperty("records").Clone();
    }

    [Fact]
    public void ArchivesPreviousRunOnStart()
    {
        using var dir = new TempFolder();
        using (var rec = new FlightRecorder(dir.Path))
        {
            rec.Add(Sample(1, 50));
            rec.Add(Sample(2, 51));
            rec.Add(Sample(3, 52));
        }

        using var next = new FlightRecorder(dir.Path);
        var records = Records(next.Json());
        Assert.Equal(1, records.GetArrayLength());
        var record = records[0];
        Assert.Equal(1, record.GetProperty("start").GetInt64());
        Assert.Equal(3, record.GetProperty("end").GetInt64());
        var samples = record.GetProperty("samples");
        Assert.Equal(3, samples.GetArrayLength());
        Assert.Equal(50f, samples[0].GetProperty("cpuTemp").GetSingle());
    }

    [Fact]
    public void CurrentRunIsNotListed()
    {
        using var dir = new TempFolder();
        using var rec = new FlightRecorder(dir.Path);
        rec.Add(Sample(1, 50));
        Assert.Equal(0, Records(rec.Json()).GetArrayLength());
    }

    [Fact]
    public void KeepsLast600AcrossSegments()
    {
        using var dir = new TempFolder();
        using (var rec = new FlightRecorder(dir.Path))
            for (var t = 1; t <= 1500; t++) rec.Add(Sample(t));

        using var next = new FlightRecorder(dir.Path);
        var record = Records(next.Json())[0];
        var samples = record.GetProperty("samples");
        Assert.Equal(600, samples.GetArrayLength());
        Assert.Equal(901, samples[0].GetProperty("t").GetInt64());
        Assert.Equal(901, record.GetProperty("start").GetInt64());
        Assert.Equal(1500, samples[samples.GetArrayLength() - 1].GetProperty("t").GetInt64());
        Assert.Equal(1500, record.GetProperty("end").GetInt64());
    }

    [Fact]
    public void SkipsTornLine()
    {
        using var dir = new TempFolder();
        using (var rec = new FlightRecorder(dir.Path))
        {
            rec.Add(Sample(1));
            rec.Add(Sample(2));
            rec.Add(Sample(3));
        }
        // A power cut left an unfinished line and NUL padding at the end of the live file.
        File.AppendAllText(System.IO.Path.Combine(dir.Path, "live.jsonl"), "{\"t\":4" + new string('\0', 16) + Environment.NewLine);

        using var next = new FlightRecorder(dir.Path);
        var record = Records(next.Json())[0];
        Assert.Equal(3, record.GetProperty("end").GetInt64());
        Assert.Equal(3, record.GetProperty("samples").GetArrayLength());
    }

    [Fact]
    public void KeepsTenNewestRecords()
    {
        using var dir = new TempFolder();
        for (var i = 0; i < 12; i++)
        {
            using var rec = new FlightRecorder(dir.Path);
            var t = i * 10;
            rec.Add(Sample(t + 1));
            rec.Add(Sample(t + 2));
            rec.Add(Sample(t + 3));
        }

        using var final = new FlightRecorder(dir.Path);   // archives the twelfth run
        var records = Records(final.Json());
        Assert.Equal(10, records.GetArrayLength());
        Assert.Equal(113, records[0].GetProperty("end").GetInt64());
        Assert.Equal(23, records[records.GetArrayLength() - 1].GetProperty("end").GetInt64());
    }

    [Fact]
    public void UnwritableFolderDoesNotThrow()
    {
        using var dir = new TempFolder();
        var asFile = System.IO.Path.Combine(dir.Path, "a-file");
        File.WriteAllText(asFile, "not a folder");

        using var rec = new FlightRecorder(asFile, _ => { });
        rec.Add(Sample(1));
        Assert.Contains("records", rec.Json());
    }

    [Fact]
    public void FromDropsNonFinite()
    {
        var snap = new Snapshot(1,
            new CpuInfo("cpu", 10f, float.NaN, 1000, 3000f, 25f, []),
            new GpuInfo("gpu", 20f, 60f, 70f, 65f, 2000, 100f, 1500f, 7000f, 1000f, 8000f, 1f, 1f),
            new RamInfo(50f, 8f, 8f), [], null, null, []);

        var sample = FlightSample.From(snap);
        Assert.Null(sample.CpuTemp);
        Assert.Equal(60f, sample.GpuTemp);
        Assert.Equal(1500f, sample.GpuClock);
        Assert.Equal(1000f, sample.VramUsed);
    }

    [Fact]
    public void KeepsRecordingWhenTheSegmentCannotBeRolled()
    {
        using var dir = new TempFolder();
        // A non-empty folder where the old segment goes makes File.Move fail.
        var blocker = Path.Combine(dir.Path, "live-old.jsonl");
        Directory.CreateDirectory(blocker);
        File.WriteAllText(Path.Combine(blocker, "x"), "x");

        using (var rec = new FlightRecorder(dir.Path))
            for (var t = 1; t <= FlightRecorder.SegmentSize + 10; t++) rec.Add(Sample(t));

        var lines = File.ReadAllLines(Path.Combine(dir.Path, "live.jsonl"));
        Assert.Equal(FlightRecorder.SegmentSize + 10, lines.Length);
    }
}
