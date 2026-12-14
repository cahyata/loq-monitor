// LOQ Monitor | Tests of the JSON the app reads
// Author: cahyata
// Copyright (c) 2026 cahyata

using System.Runtime.CompilerServices;
using System.Text.Json;
using Xunit;

/// <summary>
/// The files in Contract/ are what the service writes; the UI tests read the same files, so a renamed field or event
/// kind fails a test on both sides. After an intended change, run the tests once with LOQ_UPDATE_CONTRACT=1.
/// </summary>
public sealed class ContractTests
{
    const long At = 1_700_000_000_000;

    static void Matches(string name, object value, [CallerFilePath] string here = "")
    {
        var path = Path.Combine(Path.GetDirectoryName(here)!, "Contract", name);
        var written = JsonSerializer.Serialize(value, value.GetType(), new JsonSerializerOptions(ServiceJson.Options) { WriteIndented = true })
            .ReplaceLineEndings("\n") + "\n";
        if (Environment.GetEnvironmentVariable("LOQ_UPDATE_CONTRACT") == "1") File.WriteAllText(path, written);
        Assert.Equal(File.ReadAllText(path).ReplaceLineEndings("\n"), written);
    }

    [Fact]
    public void Snapshot_of_the_recorded_laptop() => Matches("snapshot.json", SnapshotBuilderTests.Recorded());

    [Fact]
    public void Snapshot_of_a_machine_without_sensors() => Matches("snapshot-bare.json", SnapshotBuilderTests.Build([]));

    [Fact]
    public void Events_the_findings_read()
    {
        static EventHistory.Row Row(long at, int id, string provider, int? level, params string?[] properties) =>
            new(at, id, provider, level, properties);
        var source = new EventHistoryTests.FakeSource()
            .With(EventHistory.Reads.Whea, Row(At, 17, "Microsoft-Windows-WHEA-Logger", 2))
            .With(EventHistory.Reads.Display, Row(At + 1_000, 4101, "Display", null, "nvlddmkm.sys"))
            .With(EventHistory.Reads.Disk, Row(At + 2_000, 7, "disk", null, "Disk 0"))
            .With(EventHistory.Reads.Service, Row(At + 3_000, 7034, "Service Control Manager", null, "Example Service"))
            .With(EventHistory.Reads.Memory, new EventHistory.Row(At + 3_500, 2004, "Microsoft-Windows-Resource-Exhaustion-Detector", null, [],
                "<Event><UserData><ProcessInfo><Process_0><Name>example.exe</Name><CommitCharge>2147483648</CommitCharge></Process_0></ProcessInfo></UserData></Event>"))
            .With(EventHistory.Reads.CpuLimit, Row(At + 4_000, 37, "Microsoft-Windows-Kernel-Processor-Power", null))
            .With(EventHistory.Reads.UpdateFailed, Row(At + 5_000, 20, "Microsoft-Windows-WindowsUpdateClient", null, "-2147023293", "Security Update (KB123)"))
            .With(EventHistory.Reads.KernelPower, Row(At + 6_000, 41, "Microsoft-Windows-Kernel-Power", 1, "0"));
        var result = EventHistory.Collect(7, source, _ => []);
        Matches("events.json", result with { CollectedAt = At + 60_000 });
    }
}
