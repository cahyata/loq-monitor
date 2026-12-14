// LOQ Monitor | Tests for the Event Log reads described by EventHistory
// Author: cahyata
// Copyright (c) 2026 cahyata
using Xunit;

public class EventHistoryTests
{
    const long Base = 1_700_000_000_000;
    const string MemoryXml = "<Event><UserData><ProcessInfo>"
        + "<Process_0><Name>chrome.exe</Name><CommitCharge>2147483648</CommitCharge></Process_0>"
        + "</ProcessInfo></UserData></Event>";

    [Fact]
    public void Maps_each_kind_to_the_right_title_kind_level_and_detail()
    {
        var source = new FakeSource()
            .With(EventHistory.Reads.Whea,
                Row(Base, 17, "Microsoft-Windows-WHEA-Logger", 2),
                Row(Base + 1_000, 47, "Microsoft-Windows-WHEA-Logger", 3))
            .With(EventHistory.Reads.Display, Row(Base + 2_000, 4101, "Display", null, "nvlddmkm.sys"))
            .With(EventHistory.Reads.DisplayDriver, Row(Base + 3_000, 1234, "nvlddmkm", 2))
            .With(EventHistory.Reads.Disk,
                Row(Base + 4_000, 7, "disk", null, "Disk 0"),
                Row(Base + 5_000, 153, "disk", null))
            .With(EventHistory.Reads.Storage,
                Row(Base + 6_000, 129, "stornvme", null),
                Row(Base + 7_000, 129, "storahci", null))
            .With(EventHistory.Reads.Ntfs, Row(Base + 8_000, 55, "Ntfs", null))
            .With(EventHistory.Reads.Memory, RowWithXml(Base + 9_000, 2004,
                "Microsoft-Windows-Resource-Exhaustion-Detector", MemoryXml))
            .With(EventHistory.Reads.Service, Row(Base + 10_000, 7034, "Service Control Manager", null,
                "Clipboard User Service_1a2b3"))
            .With(EventHistory.Reads.CpuLimit, Row(Base + 11_000, 37, "Microsoft-Windows-Kernel-Processor-Power", null))
            .With(EventHistory.Reads.UpdateFailed,
                Row(Base + 12_000, 20, "Microsoft-Windows-WindowsUpdateClient", null, "-2147023293", "Security Update (KB123)"),
                Row(Base + 13_000, 20, "Microsoft-Windows-WindowsUpdateClient", null, "0", "9PLM9XGG6VKS-Store.App"));

        var result = Collect(source);

        AssertFields(result, Base, "hardware", "hot", "Hardware error that was not corrected", "PCI Express");
        Assert.Equal("Microsoft-Windows-WHEA-Logger", At(result, Base).Source);
        Assert.Equal(17, At(result, Base).Id);
        AssertFields(result, Base + 1_000, "hardware", "warn", "Hardware error that was corrected", "Memory");
        AssertFields(result, Base + 2_000, "graphics", "warn", "Graphics driver stopped responding and recovered", "nvlddmkm.sys");
        AssertFields(result, Base + 3_000, "graphics", "warn", "NVIDIA driver reported an error", "Driver event 1234");
        AssertFields(result, Base + 4_000, "drive", "hot", "Drive has a bad block", "Disk 0");
        AssertFields(result, Base + 5_000, "drive", "warn", "Drive operation had to be repeated", null);
        AssertFields(result, Base + 6_000, "drive", "warn", "Drive did not answer and was reset", "NVMe drive");
        AssertFields(result, Base + 7_000, "drive", "warn", "Drive did not answer and was reset", "SATA drive");
        AssertFields(result, Base + 8_000, "drive", "hot", "File system damage found", "Run a disk check on the volume");
        AssertFields(result, Base + 9_000, "memory", "warn", "Windows ran low on memory", "Using most: chrome.exe (2.0 GB)");
        AssertFields(result, Base + 10_000, "service", "warn", "A Windows service stopped unexpectedly", "Clipboard User Service");
        AssertFields(result, Base + 11_000, "cpulimit", "warn", "Firmware limited the processor speed", null);
        AssertFields(result, Base + 12_000, "update", "warn", "A Windows update failed to install", "Security Update (KB123) (error 0x80070643)");
        Assert.DoesNotContain(result.Events, e => e.Time == Base + 13_000);
        Assert.DoesNotContain(result.Events, e => e.Title == "Blue screen");
    }

    [Fact]
    public void Maps_blue_screens_shutdowns_restarts_and_changes()
    {
        var source = new FakeSource()
            .With(EventHistory.Reads.KernelPower,
                Row(Base, 41, "Microsoft-Windows-Kernel-Power", null, "3221225477"),
                Row(Base + 5_000_000, 41, "Microsoft-Windows-Kernel-Power", null, "0"))
            .With(EventHistory.Reads.Wer, Row(Base + 3_000_000, 1001,
                "Microsoft-Windows-WER-SystemErrorReporting", null, "0xC0000005 other text"))
            .With(EventHistory.Reads.Restart, Row(Base + 6_000_000, 1074, "User32", null,
                @"C:\WINDOWS\system32\winlogon.exe (HOST)", null, "No title for this reason could be found", "0x500ff", "restart"))
            .With(EventHistory.Reads.UpdateSucceeded,
                Row(Base + 7_000_000, 19, "Microsoft-Windows-WindowsUpdateClient", null, "2026-12 Security Update (KB5143579)"),
                Row(Base + 7_000_001, 19, "Microsoft-Windows-WindowsUpdateClient", null, "9PLM9XGG6VKS-Store.App"));

        var result = Collect(source);

        AssertFields(result, Base, "crash", "hot", "Blue screen", "Stop code 0xC0000005");
        AssertFields(result, Base + 3_000_000, "crash", "hot", "Blue screen", "Stop code 0xC0000005");
        AssertFields(result, Base + 5_000_000, "crash", "warn", "Shut down without warning",
            "Power loss, a forced shutdown or a freeze");

        var blue = Assert.Single(result.PowerEvents, p => p.Time == Base && p.Action == "Blue screen");
        Assert.Equal("Stop code 0xC0000005", blue.Cause);
        var wer = Assert.Single(result.PowerEvents, p => p.Time == Base + 3_000_000);
        Assert.Equal("Blue screen", wer.Action);
        Assert.Equal("Stop code 0xC0000005", wer.Cause);
        Assert.Equal("Recorded at the next start", wer.Detail);
        var unexpected = Assert.Single(result.PowerEvents, p => p.Time == Base + 5_000_000);
        Assert.Equal("Unexpected shutdown", unexpected.Action);

        var restart = Assert.Single(result.PowerEvents, p => p.Time == Base + 6_000_000);
        Assert.Equal("winlogon.exe", restart.Program);
        Assert.Equal("Sign-in screen or power button", restart.Cause);

        var change = Assert.Single(result.Changes);
        Assert.Equal(Base + 7_000_000, change.Time);
        Assert.Equal("update", change.Kind);
        Assert.Equal("2026-12 Security Update (KB5143579)", change.Title);
        Assert.Null(change.Detail);
        Assert.DoesNotContain("HOST", string.Join("|", result.PowerEvents.Select(p => p.Detail + p.Program)));
        Assert.DoesNotContain(@"C:\", string.Join("|", result.PowerEvents.Select(p => p.Detail + p.Program)));
    }

    [Fact]
    public void Limits_each_kind_separately_and_reads_more_successful_updates()
    {
        var whea = Enumerable.Range(0, 600)
            .Select(i => Row(Base + i, 17, "Microsoft-Windows-WHEA-Logger", 2)).ToArray();
        var display = Enumerable.Range(0, 600)
            .Select(i => Row(Base + i, 4101, "Display", null, "nvlddmkm.sys")).ToArray();
        var source = new FakeSource().With(EventHistory.Reads.Whea, whea).With(EventHistory.Reads.Display, display);

        var result = Collect(source);

        Assert.Equal(500, result.Events.Count(e => e.Kind == "hardware"));
        Assert.Equal(500, result.Events.Count(e => e.Kind == "graphics"));
        Assert.Equal(1000, result.Events.Length);
        Assert.All(source.Queries.Where(q => q.Name != EventHistory.Reads.UpdateSucceeded), q => Assert.Equal(500, q.Limit));
        Assert.Equal(5000, source.Queries.Single(q => q.Name == EventHistory.Reads.UpdateSucceeded).Limit);
    }

    [Fact]
    public void Keeps_a_wer_blue_screen_only_without_a_near_kernel_power_one_in_any_query_order()
    {
        static EventHistory.Result Run(bool reverse, bool withKernelPower)
        {
            var source = new FakeSource()
                .With(EventHistory.Reads.Wer, Row(Base + 1_000, 1001, "WER", null, "0xC0000005 boom"));
            if (withKernelPower)
                source.With(EventHistory.Reads.KernelPower,
                    Row(Base, 41, "Microsoft-Windows-Kernel-Power", null, "3221225477"));
            var reads = EventHistory.Queries();
            return Collect(source, reads: reverse ? reads.Reverse().ToArray() : reads);
        }

        foreach (var reverse in new[] { false, true })
        {
            var withCrash = Run(reverse, true);
            Assert.DoesNotContain(withCrash.Events, e => e.Time == Base + 1_000);
            Assert.DoesNotContain(withCrash.PowerEvents, p => p.Time == Base + 1_000);
            AssertFields(withCrash, Base, "crash", "hot", "Blue screen", "Stop code 0xC0000005");

            var withoutCrash = Run(reverse, false);
            AssertFields(withoutCrash, Base + 1_000, "crash", "hot", "Blue screen", "Stop code 0xC0000005");
            var wer = Assert.Single(withoutCrash.PowerEvents);
            Assert.Equal("Blue screen", wer.Action);
            Assert.Equal("Stop code 0xC0000005", wer.Cause);
            Assert.Equal("Recorded at the next start", wer.Detail);
        }
    }

    [Fact]
    public void Aggregates_programs_with_the_newest_module_and_code_in_any_row_order()
    {
        static EventHistory.Row Crash(long at, string path, string module, string code) =>
            new(at, 1000, "Application Error", null, [path, null, null, module, null, null, code]);
        static EventHistory.Row Hang(long at, string path) =>
            new(at, 1002, "Application Hang", null, [path, "Not responding", null, null]);

        foreach (var newestFirst in new[] { true, false })
        {
            var old = Crash(Base + 1_000, @"C:\Games\old\game.exe", "old.dll", "11111111");
            var newCrash = Crash(Base + 3_000, @"C:\Games\new\game.exe", "new.dll", "22222222");
            var source = new FakeSource()
                .With(EventHistory.Reads.Crash, newestFirst ? [newCrash, old] : [old, newCrash])
                .With(EventHistory.Reads.Crash, Crash(Base + 5_000, @"C:\Tools\tool.exe", "tool.dll", "33333333"))
                .With(EventHistory.Reads.Hang,
                    Hang(Base + 2_000, @"C:\Games\game.exe"),
                    Hang(Base + 4_000, @"C:\Games\game.exe"));

            var result = Collect(source);
            var game = Assert.Single(result.Programs, p => p.Name == "game.exe");
            Assert.Equal(2, game.Crashes);
            Assert.Equal(2, game.Hangs);
            Assert.Equal(Base + 4_000, game.Last);   // a later hang also moves Last
            Assert.Equal("new.dll", game.Module);
            Assert.Equal("0x22222222", game.Code);
            Assert.DoesNotContain(@"\", game.Name);
            Assert.Equal(1, Assert.Single(result.Programs, p => p.Name == "tool.exe").Crashes);
        }
    }

    [Fact]
    public void Records_a_log_that_cannot_be_read_in_failed()
    {
        var unreadable = new FakeSource()
            .With(EventHistory.Reads.Whea, Row(Base, 17, "WHEA", 2))
            .Unreadable(EventHistory.Reads.Display);
        var result = Collect(unreadable);
        Assert.Equal(new[] { "System" }, result.Failed);
        AssertFields(result, Base, "hardware", "hot", "Hardware error that was not corrected", "PCI Express");

        var throwing = new FakeSource().Throwing(EventHistory.Reads.Service);
        Assert.Equal(new[] { "System" }, Collect(throwing).Failed);
    }

    [Fact]
    public void Builds_the_xpath_from_each_filter_and_the_window()
    {
        var source = new FakeSource();
        Collect(source, days: 7);

        Assert.Equal(16, source.Xpaths.Count);
        Assert.All(source.Xpaths, xpath =>
        {
            Assert.StartsWith("*[System[", xpath);
            Assert.EndsWith("and TimeCreated[timediff(@SystemTime) <= 604800000]]]", xpath);
        });
        Assert.Contains(source.Xpaths, x => x.Contains("EventID=1001"));
        Assert.Contains(source.Xpaths, x => x.Contains("EventID=1000"));
    }

    static EventHistory.Result Collect(FakeSource source, int days = 7, IReadOnlyList<EventHistory.Query>? reads = null) =>
        EventHistory.Collect(days, source, _ => [], reads);

    static EventHistory.Row Row(long time, int id, string provider, int? level, params string?[] properties) =>
        new(time, id, provider, level, properties);

    static EventHistory.Row RowWithXml(long time, int id, string provider, string xml, params string?[] properties) =>
        new(time, id, provider, null, properties, xml);

    static EventHistory.Event At(EventHistory.Result result, long time) =>
        result.Events.Single(e => e.Time == time);

    static void AssertFields(EventHistory.Result result, long time, string kind, string level, string title, string? detail)
    {
        var e = At(result, time);
        Assert.Equal(kind, e.Kind);
        Assert.Equal(level, e.Level);
        Assert.Equal(title, e.Title);
        Assert.Equal(detail, e.Detail);
    }

    /// <summary>Fake source: rows are supplied per read name, with optional unreadable or throwing reads.</summary>
    internal sealed class FakeSource : EventHistory.ISource
    {
        readonly Dictionary<string, List<EventHistory.Row>> _rows = new(StringComparer.Ordinal);
        readonly HashSet<string> _unreadable = new(StringComparer.Ordinal);
        readonly HashSet<string> _throwing = new(StringComparer.Ordinal);

        public readonly List<EventHistory.Query> Queries = new();
        public readonly List<string> Xpaths = new();

        public FakeSource With(string name, params EventHistory.Row[] rows)
        {
            if (!_rows.TryGetValue(name, out var list)) _rows[name] = list = new List<EventHistory.Row>();
            list.AddRange(rows);
            return this;
        }

        public FakeSource Unreadable(string name)
        {
            _unreadable.Add(name);
            return this;
        }

        public FakeSource Throwing(string name)
        {
            _throwing.Add(name);
            return this;
        }

        public void Read(EventHistory.Query query, string xpath, Action<EventHistory.Row> take, Action<string> failed)
        {
            lock (Queries)   // the reads run at the same time
            {
                Queries.Add(query);
                Xpaths.Add(xpath);
            }
            if (_unreadable.Contains(query.Name)) { failed(query.Log); return; }
            if (_throwing.Contains(query.Name)) throw new InvalidOperationException("unreadable log");
            if (_rows.TryGetValue(query.Name, out var rows))
                foreach (var row in rows.Take(query.Limit)) take(row);
        }
    }
}
