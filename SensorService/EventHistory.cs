// LOQ Monitor | EventHistory (problems recorded in the Windows Event Log)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Globalization;

/// <summary>
/// Reads the Windows Event Log for the Diagnosis page: hardware errors (WHEA), blue screens and
/// shutdowns without warning, graphics driver and drive errors, restart and shutdown history, and
/// programs that crashed or stopped responding. It only reads. Program entries carry the file name,
/// the faulting module and the exception code, and leave out folder paths and user names on purpose.
/// Every read is described as a <see cref="Query"/> and run through an <see cref="ISource"/>; the
/// deciding happens after all reads, so their order cannot change the answer.
/// </summary>
static partial class EventHistory
{
    const int PerQuery = 500;    // newest entries of one kind, so a log full of one error stays quick to read
    const int MaxPrograms = 30;
    const long BlueScreenWindow = 600_000;

    public record Event(long Time, string Kind, string Level, string Title, string? Detail, string Source, int Id);
    public record Program(string Name, int Crashes, int Hangs, long Last, string? Module, string? Code);
    public record Result(long CollectedAt, int Days, Event[] Events, Program[] Programs, PowerHistory.PowerEvent[] PowerEvents, string[] Failed, ChangeHistory.Change[] Changes);

    /// <summary>One Event Log record reduced to what the mapping needs; tests need no EventRecord.</summary>
    public sealed record Row(long Time, int Id, string Provider, int? Level, string?[] Properties, string? Xml = null);

    /// <summary>One read: where to read, what to filter, how many rows to take and what a row becomes.</summary>
    public sealed record Query(string Name, string Log, string Filter, int Limit, bool IncludeXml, Action<Row, State> Map);

    /// <summary>What the reads accumulate; it becomes the answer only after every read has run.</summary>
    public sealed class State
    {
        public readonly List<Event> Events = new();
        public readonly List<PowerHistory.PowerEvent> PowerEvents = new();
        public readonly List<ChangeHistory.Change> Changes = new();
        public readonly List<Row> Crashes = new();
        public readonly List<Row> Hangs = new();
        public readonly List<Row> Wer = new();
        public readonly HashSet<string> Failed = new(StringComparer.Ordinal);
    }

    /// <summary>The row source behind the reads: the Windows Event Log or the fake used in tests.</summary>
    public interface ISource
    {
        void Read(Query query, string xpath, Action<Row> take, Action<string> failed);
    }

    /// <summary>Stable names for the reads, so a caller can say which rows it supplies.</summary>
    public static class Reads
    {
        public const string Whea = "whea";
        public const string KernelPower = "kernelPower";
        public const string Wer = "wer";
        public const string Restart = "restart";
        public const string Display = "display";
        public const string DisplayDriver = "displayDriver";
        public const string Disk = "disk";
        public const string Storage = "storage";
        public const string Ntfs = "ntfs";
        public const string Memory = "memory";
        public const string Service = "service";
        public const string CpuLimit = "cpuLimit";
        public const string UpdateFailed = "updateFailed";
        public const string UpdateSucceeded = "updateSucceeded";
        public const string Crash = "crash";
        public const string Hang = "hang";
    }

    internal static Result Collect(int days, ISource source, Func<DateTime, IEnumerable<ChangeHistory.Change>> drivers,
        IReadOnlyList<Query>? reads = null)
    {
        var window = (long)TimeSpan.FromDays(days).TotalMilliseconds;
        var state = new State();
        var queries = reads ?? Queries();
        var sinceUtc = DateTime.UtcNow.AddDays(-days);
        var driverChanges = Task.Run(() => drivers(sinceUtc).ToArray());

        // Each read waits on the Event Log service, about 65 ms even when it finds nothing, so the reads
        // run at the same time. Their rows are kept per read and mapped afterwards in the usual order.
        var taken = new (List<Row> Rows, bool Failed)[queries.Count];
        Parallel.For(0, queries.Count, new ParallelOptions { MaxDegreeOfParallelism = Math.Max(1, queries.Count) }, i =>
        {
            var query = queries[i];
            var xpath = string.Create(CultureInfo.InvariantCulture,
                $"*[System[{query.Filter} and TimeCreated[timediff(@SystemTime) <= {window}]]]");
            var rows = new List<Row>();
            var failed = false;
            try { source.Read(query, xpath, rows.Add, _ => failed = true); }
            catch { failed = true; }
            taken[i] = (rows, failed);
        });
        for (var i = 0; i < queries.Count; i++)
        {
            if (taken[i].Failed) state.Failed.Add(queries[i].Log);
            foreach (var row in taken[i].Rows)
                try { queries[i].Map(row, state); } catch { /* skip an entry that does not map */ }
        }

        // A WER 1001 blue screen duplicates the Kernel-Power 41 entry when one is near in time.
        // Deciding after every read makes this independent of the order in which the reads ran.
        var blueScreens = state.Events.Where(x => x.Title == "Blue screen").Select(x => x.Time).ToArray();
        foreach (var row in state.Wer.OrderByDescending(x => x.Time))
        {
            if (blueScreens.Any(t => Math.Abs(t - row.Time) < BlueScreenWindow)) continue;
            var code = Text(row, 0)?.Split(' ')[0];
            var cause = code is null ? "System error" : "Stop code " + code;
            state.PowerEvents.Add(new PowerHistory.PowerEvent(row.Time, "Blue screen", cause,
                "Recorded at the next start", null, "hot", row.Provider, row.Id));
            state.Events.Add(new Event(row.Time, "crash", "hot", "Blue screen",
                code is null ? null : "Stop code " + code, row.Provider, row.Id));
        }

        // Counts are per program; module and code come from the newest crash, not from whichever row
        // a reader happened to hand over first.
        var programs = new Dictionary<string, Program>(StringComparer.OrdinalIgnoreCase);
        var rows = state.Crashes.Select(r => (Row: r, Hang: false))
            .Concat(state.Hangs.Select(r => (Row: r, Hang: true)))
            .Where(x => ProgramName(x.Row) is not null);
        foreach (var group in rows.GroupBy(x => ProgramName(x.Row)!, StringComparer.OrdinalIgnoreCase))
        {
            var crashes = group.Where(x => !x.Hang).Select(x => x.Row).OrderByDescending(x => x.Time).ToArray();
            var newest = crashes.FirstOrDefault();
            var withModule = crashes.FirstOrDefault(r => FileName(Text(r, 3)) is not null) ?? newest;
            programs[group.Key] = new Program(
                group.Key, crashes.Length, group.Count(x => x.Hang),
                group.Max(x => x.Row.Time),
                withModule is null ? null : FileName(Text(withModule, 3)),
                withModule is null || Text(withModule, 6) is not { } c ? null : "0x" + c);
        }

        return new Result(
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), days,
            state.Events.OrderByDescending(x => x.Time).ToArray(),
            programs.Values.OrderByDescending(p => p.Crashes + p.Hangs).ThenByDescending(p => p.Last).Take(MaxPrograms).ToArray(),
            PowerHistory.Deduplicate(state.PowerEvents),
            state.Failed.ToArray(),
            state.Changes.Concat(driverChanges.Result)
                .OrderByDescending(c => c.Time).ToArray());
    }

    /// <summary>The reads as data, in their usual order; a caller may run them in another order.</summary>
    internal static IReadOnlyList<Query> Queries() =>
    [
        new Query(Reads.Whea, "System", "Provider[@Name='Microsoft-Windows-WHEA-Logger'] and (Level=1 or Level=2 or Level=3)",
            PerQuery, false, (r, s) => Add(s, r, Whea(r))),
        new Query(Reads.KernelPower, "System", "Provider[@Name='Microsoft-Windows-Kernel-Power'] and EventID=41",
            PerQuery, false, KernelPower),
        // A blue screen is normally covered by the entry above. Keep this one only when that entry is missing.
        new Query(Reads.Wer, "System", "Provider[@Name='Microsoft-Windows-WER-SystemErrorReporting'] and EventID=1001",
            PerQuery, false, (r, s) => s.Wer.Add(r)),
        new Query(Reads.Restart, "System", "Provider[@Name='User32'] and EventID=1074", PerQuery, false, Restart),
        new Query(Reads.Display, "System", "Provider[@Name='Display'] and EventID=4101", PerQuery, false,
            (r, s) => Add(s, r, ("graphics", "warn", "Graphics driver stopped responding and recovered", Text(r, 0)))),
        new Query(Reads.DisplayDriver, "System", "Provider[@Name='nvlddmkm'] and (Level=1 or Level=2 or Level=3)", PerQuery, false,
            (r, s) => Add(s, r, ("graphics", "warn", "NVIDIA driver reported an error", "Driver event " + r.Id))),
        new Query(Reads.Disk, "System", "Provider[@Name='disk'] and (EventID=7 or EventID=11 or EventID=51 or EventID=153)",
            PerQuery, false, (r, s) => Add(s, r, Disk(r))),
        new Query(Reads.Storage, "System", "(Provider[@Name='stornvme'] or Provider[@Name='storahci']) and EventID=129", PerQuery, false,
            (r, s) => Add(s, r, ("drive", "warn", "Drive did not answer and was reset",
                r.Provider == "stornvme" ? "NVMe drive" : "SATA drive"))),
        new Query(Reads.Ntfs, "System", "(Provider[@Name='Ntfs'] or Provider[@Name='Microsoft-Windows-Ntfs']) and EventID=55", PerQuery, false,
            (r, s) => Add(s, r, ("drive", "hot", "File system damage found", "Run a disk check on the volume"))),
        // Windows names the three programs that used the most memory when it ran short.
        new Query(Reads.Memory, "System", "Provider[@Name='Microsoft-Windows-Resource-Exhaustion-Detector'] and EventID=2004",
            PerQuery, true, (r, s) => Add(s, r, ("memory", "warn", "Windows ran low on memory",
                r.Xml is { } xml ? ChangeHistory.MemoryHogs(xml) : null))),
        // Service Control Manager adds a per-user suffix to some names; the plain name is more useful.
        new Query(Reads.Service, "System", "Provider[@Name='Service Control Manager'] and (EventID=7031 or EventID=7034)",
            PerQuery, false, (r, s) => Add(s, r, Service(r))),
        // Firmware capped the processor speed, for example when the laptop is hot or unplugged.
        new Query(Reads.CpuLimit, "System", "Provider[@Name='Microsoft-Windows-Kernel-Processor-Power'] and EventID=37",
            PerQuery, false, (r, s) => Add(s, r, ("cpulimit", "warn", "Firmware limited the processor speed", null))),
        // Event 20 is a failed update: the title names it, the code says why it failed.
        new Query(Reads.UpdateFailed, "System", "Provider[@Name='Microsoft-Windows-WindowsUpdateClient'] and EventID=20",
            PerQuery, false, (r, s) => Add(s, r, FailedUpdate(r))),
        // Successful updates are changes, not problems. Nearly every entry is routine, so this read goes
        // further than the others.
        new Query(Reads.UpdateSucceeded, "System", "Provider[@Name='Microsoft-Windows-WindowsUpdateClient'] and EventID=19",
            PerQuery * 10, false, SucceededUpdate),
        new Query(Reads.Crash, "Application", "Provider[@Name='Application Error'] and EventID=1000",
            PerQuery, false, (r, s) => s.Crashes.Add(r)),
        new Query(Reads.Hang, "Application", "Provider[@Name='Application Hang'] and EventID=1002",
            PerQuery, false, (r, s) => s.Hangs.Add(r)),
    ];

    static void Add(State s, Row r, (string Kind, string Level, string Title, string? Detail)? map)
    {
        if (map is { } m) s.Events.Add(new Event(r.Time, m.Kind, m.Level, m.Title, m.Detail, r.Provider, r.Id));
    }

    static (string, string, string, string?)? Whea(Row r)
    {
        var part = r.Id switch { 17 => "PCI Express", 18 or 19 => "Processor", 47 => "Memory", _ => "Hardware" };
        return r.Level <= 2
            ? ("hardware", "hot", "Hardware error that was not corrected", part)
            : ("hardware", "warn", "Hardware error that was corrected", part);
    }

    static void KernelPower(Row r, State s)
    {
        var code = Number(r, 0);
        if (code is > 0)
        {
            var detail = "Stop code 0x" + code.Value.ToString("X8");
            s.PowerEvents.Add(new PowerHistory.PowerEvent(r.Time, "Blue screen", detail,
                "Recorded at the next start", null, "hot", r.Provider, r.Id));
            s.Events.Add(new Event(r.Time, "crash", "hot", "Blue screen", detail, r.Provider, r.Id));
        }
        else
        {
            const string cause = "Power loss, a forced shutdown or a freeze";
            s.PowerEvents.Add(new PowerHistory.PowerEvent(r.Time, "Unexpected shutdown", cause,
                "Recorded at the next start", null, "warn", r.Provider, r.Id));
            s.Events.Add(new Event(r.Time, "crash", "warn", "Shut down without warning", cause, r.Provider, r.Id));
        }
    }

    static void Restart(Row r, State s)
    {
        if (PowerHistory.Parse1074(r.Time, Text(r, 0), Text(r, 2), Text(r, 3), Text(r, 4), r.Provider, r.Id) is { } p)
            s.PowerEvents.Add(p);
    }

    static (string, string, string, string?)? Disk(Row r) => r.Id switch
    {
        7 => ("drive", "hot", "Drive has a bad block", Text(r, 0)),
        11 => ("drive", "hot", "Drive controller error", Text(r, 0)),
        51 => ("drive", "warn", "Error while moving data to or from a drive", Text(r, 0)),
        _ => ("drive", "warn", "Drive operation had to be repeated", null),
    };

    static (string, string, string, string?)? Service(Row r)
    {
        var name = Text(r, 0);
        return ("service", "warn", "A Windows service stopped unexpectedly",
            name is null ? null : ChangeHistory.ServiceName(name));
    }

    static (string, string, string, string?)? FailedUpdate(Row r)
    {
        // Windows stores the code as a signed number; its own pages name it in hexadecimal.
        var code = int.TryParse(Text(r, 0), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var n)
            ? "0x" + unchecked((uint)n).ToString("X8") : Text(r, 0);
        var title = Text(r, 1);
        if (title is not null && ChangeHistory.IsRoutine(title)) return null;
        var detail = title is null
            ? (code is null ? null : "error " + code)
            : (code is null ? title : title + " (error " + code + ")");
        return ("update", "warn", "A Windows update failed to install", detail);
    }

    static void SucceededUpdate(Row r, State s)
    {
        var title = Text(r, 0);
        if (title is not null && !ChangeHistory.IsRoutine(title))
            s.Changes.Add(new ChangeHistory.Change(r.Time, "update", title, null));
    }

    static string? Text(Row r, int i) => i < r.Properties.Length ? r.Properties[i] : null;

    static ulong? Number(Row r, int i) =>
        ulong.TryParse(Text(r, i), NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? v : null;

    static string? ProgramName(Row r) => FileName(Text(r, 0));

    /// <summary>The last part of a name, in case an entry holds a whole path.</summary>
    static string? FileName(string? text) => text is null ? null : Path.GetFileName(text) is { Length: > 0 } n ? n : null;
}
