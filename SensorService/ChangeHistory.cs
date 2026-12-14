// LOQ Monitor | ChangeHistory (changes before a problem: successful updates and display drivers)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;

/// <summary>
/// Pure helpers for the change timeline. They judge the text Windows writes (event XML and .inf
/// files) without reading the Event Log or the file system themselves, so the rules can be tested.
/// The only exception is Drivers, which lists a folder the caller points at; it never throws.
/// </summary>
static class ChangeHistory
{
    public record Change(long Time, string Kind, string Title, string? Detail);

    // Store apps and Defender definition updates are routine; they are not interesting changes.
    public static bool IsRoutine(string title) =>
        title is not null &&
        (title.Contains("KB2267602", StringComparison.OrdinalIgnoreCase) ||
         Regex.IsMatch(title, "^[0-9A-Z]{12}-", RegexOptions.CultureInvariant));

    /// <summary>The three programs using most memory in a Resource-Exhaustion-Detector 2004 event.</summary>
    public static string? MemoryHogs(string eventXml)
    {
        try
        {
            var doc = XDocument.Parse(eventXml);
            var parts = new List<string>();
            // The detector places these under its own namespace; match by local name so the exact
            // shape of ToXml() does not matter.
            foreach (var process in doc.Descendants()
                                       .Where(e => e.Name.LocalName == "ProcessInfo")
                                       .SelectMany(e => e.Elements())
                                       .Where(e => e.Name.LocalName.StartsWith("Process_", StringComparison.Ordinal)))
            {
                var name = Child(process, "Name");
                if (string.IsNullOrEmpty(name)) continue;
                var bytes = ulong.TryParse(Child(process, "CommitCharge"), NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? v : 0UL;
                var gb = bytes / 1073741824.0;   // 1024^3
                parts.Add(name + " (" + gb.ToString("F1", CultureInfo.InvariantCulture) + " GB)");
                if (parts.Count == 3) break;
            }
            return parts.Count == 0 ? null : "Using most: " + string.Join(", ", parts);
        }
        catch { return null; }
    }

    /// <summary>Drops the per-user suffix Service Control Manager adds to some service names.</summary>
    public static string ServiceName(string name)
    {
        if (string.IsNullOrEmpty(name)) return name;
        return Regex.Replace(name, "_[0-9A-Fa-f]{4,}$", "", RegexOptions.CultureInvariant);
    }

    /// <summary>Reads the provider from a driver-store folder name and the version from a display .inf.</summary>
    public static (string? Provider, string? Version) Inf(string folderName, IEnumerable<string> lines)
    {
        string? cls = null;
        string? driverVer = null;
        foreach (var line in lines)
        {
            var text = line;
            var comment = text.IndexOf(';');
            if (comment >= 0) text = text[..comment];
            var eq = text.IndexOf('=');
            if (eq < 0) continue;
            var key = text[..eq].Trim();
            var value = text[(eq + 1)..].Trim().Trim('"').Trim();
            if (key.Equals("Class", StringComparison.OrdinalIgnoreCase)) cls = value;
            else if (key.Equals("DriverVer", StringComparison.OrdinalIgnoreCase)) driverVer = value;
        }

        var provider = Provider(folderName);
        if (!string.Equals(cls, "Display", StringComparison.OrdinalIgnoreCase)) return (provider, null);
        if (driverVer is null) return (provider, null);
        var comma = driverVer.IndexOf(',');
        var version = comma < 0 ? driverVer : driverVer[(comma + 1)..].Trim();
        return (provider, version.Length == 0 ? null : version);
    }

    /// <summary>Display driver packages whose folder was created after the window. Never throws.</summary>
    public static List<Change> Drivers(string repositoryFolder, DateTime sinceUtc)
    {
        var result = new List<Change>();
        try
        {
            var repository = new DirectoryInfo(repositoryFolder);
            if (!repository.Exists) return result;
            // The listing already carries each folder's creation time, so the about 1,000 old folders cost no
            // extra call each.
            foreach (var info in repository.EnumerateDirectories())
            {
                try
                {
                    if (info.CreationTimeUtc <= sinceUtc) continue;
                    var infFile = info.EnumerateFiles("*.inf")
                                      .OrderBy(f => f.Name, StringComparer.OrdinalIgnoreCase)
                                      .FirstOrDefault();
                    if (infFile is null) continue;
                    var (provider, version) = Inf(info.Name, File.ReadLines(infFile.FullName));
                    // Only the graphics makers: Windows ships display drivers of its own, which arrive with every update.
                    if (version is null || provider is null) continue;
                    var detail = provider + ", version " + version;
                    result.Add(new Change(
                        new DateTimeOffset(info.CreationTimeUtc).ToUnixTimeMilliseconds(),
                        "driver", "Graphics driver installed", detail));
                }
                catch { /* skip a folder that cannot be read */ }
            }
        }
        catch { /* the repository may be missing or not accessible */ }
        return result.OrderByDescending(c => c.Time).ToList();
    }

    static string? Provider(string folderName)
    {
        if (folderName.StartsWith("nv", StringComparison.OrdinalIgnoreCase)) return "NVIDIA";
        if (folderName.StartsWith("u0", StringComparison.OrdinalIgnoreCase) || folderName.StartsWith("amd", StringComparison.OrdinalIgnoreCase)) return "AMD";
        if (folderName.StartsWith("iigd", StringComparison.OrdinalIgnoreCase)) return "Intel";
        return null;
    }

    static string? Child(XElement parent, string localName) =>
        parent.Elements().FirstOrDefault(e => e.Name.LocalName == localName)?.Value.Trim();
}
