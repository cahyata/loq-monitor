// LOQ Monitor | PowerHistory (restart and shutdown classification from Windows Event Log)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Globalization;

/// <summary>
/// Turns raw Windows Event Log fields (User32 1074, Kernel-Power 41, WER 1001) into plain restart
/// and shutdown entries without folder paths, computer names or user names. Pure, so tests run directly.
/// </summary>
static class PowerHistory
{
    public record PowerEvent(long Time, string Action, string Cause, string? Detail, string? Program, string Level, string Source, int Id);

    static readonly HashSet<string> UpdateProcesses = new(StringComparer.OrdinalIgnoreCase)
    {
        "MoUsoCoreWorker.exe", "UsoClient.exe", "TrustedInstaller.exe", "TiWorker.exe",
        "wuauclt.exe", "MusNotificationUx.exe", "WaasMedicAgent.exe", "WaaSMedicSvc.exe", "setuphost.exe",
    };

    static readonly HashSet<string> UserProcesses = new(StringComparer.OrdinalIgnoreCase)
    {
        "explorer.exe", "StartMenuExperienceHost.exe", "ShellExperienceHost.exe",
    };

    /// <summary>Parses a User32 event 1074 (initiated restart or shutdown). Never reads computer or user fields.</summary>
    public static PowerEvent? Parse1074(long time, string? rawProcess, string? reasonTitle, string? reasonCode, string? actionRaw, string source = "User32", int id = 1074)
    {
        var action = NormalizeAction(actionRaw);
        if (action is null) return null;

        var program = ProgramName(rawProcess);
        var (cause, detail) = Classify1074(program, reasonTitle, reasonCode);
        return new PowerEvent(time, action, cause, detail, program, "ok", source, id);
    }

    /// <summary>Drops the follow-up winlogon.exe 0x500ff entry that Windows logs right after a user or app shutdown.</summary>
    public static PowerEvent[] Deduplicate(IEnumerable<PowerEvent> items)
    {
        var all = items.ToList();
        var initiators = all.Where(x => x.Id == 1074 && !IsWinlogon(x.Program)).ToArray();

        return all.Where(x =>
        {
            if (x.Id != 1074 || !IsWinlogon(x.Program) || x.Cause != "Sign-in screen or power button") return true;
            return !initiators.Any(other => other.Action == x.Action && Math.Abs(x.Time - other.Time) <= 60_000);
        }).OrderByDescending(x => x.Time).ToArray();
    }

    static bool IsWinlogon(string? program) =>
        string.Equals(program, "winlogon.exe", StringComparison.OrdinalIgnoreCase);

    /// <summary>Extracts only the executable name, stripping any folder path or trailing "(HOSTNAME)".</summary>
    public static string? ProgramName(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var s = raw.Trim();
        if (s.EndsWith(')'))
        {
            var paren = s.LastIndexOf(" (", StringComparison.Ordinal);
            if (paren > 0) s = s[..paren].TrimEnd();
        }
        var slash = s.LastIndexOfAny(['\\', '/']);
        var name = slash >= 0 ? s[(slash + 1)..] : s;
        return string.IsNullOrWhiteSpace(name) ? null : name;
    }

    static string? NormalizeAction(string? actionRaw)
    {
        var s = actionRaw?.Trim();
        if (string.IsNullOrEmpty(s)) return "Shut down";
        if (s.Equals("restart", StringComparison.OrdinalIgnoreCase)) return "Restart";
        if (s.Equals("power off", StringComparison.OrdinalIgnoreCase) || s.Equals("shutdown", StringComparison.OrdinalIgnoreCase)) return "Shut down";
        if (s.Equals("logoff", StringComparison.OrdinalIgnoreCase)) return null;
        return char.ToUpperInvariant(s[0]) + s[1..];
    }

    static (string Cause, string? Detail) Classify1074(string? program, string? reasonTitle, string? reasonCode)
    {
        var hasCode = TryHex(reasonCode, out var code);
        var osUpdateCause = hasCode ? OsUpdateLabel(code) : null;
        var cleanTitle = CleanTitle(reasonTitle);

        if ((program is not null && UpdateProcesses.Contains(program)) || osUpdateCause is not null)
            return (osUpdateCause ?? "Windows Update", cleanTitle);

        if (program is not null && UserProcesses.Contains(program))
            return ("User", cleanTitle ?? "Start menu or desktop");

        if (IsWinlogon(program) && ((hasCode && code == 0x500ff) || cleanTitle is null))
            return ("Sign-in screen or power button", null);

        var cause = hasCode && (code & 0x00FF0000) == 0x00040000 ? "Application"
            : hasCode && (code & 0x00FF0000) == 0x00010000 ? "Hardware"
            : program is not null ? "Application or script"
            : "System";
        var detail = cleanTitle ?? (program is not null ? "Requested by " + program : null);
        return (cause, detail);
    }

    static string? OsUpdateLabel(uint code)
    {
        if ((code & 0x00FF0000) != 0x00020000) return null;
        return (code & 0xFFFF) switch
        {
            0x0003 => "Windows Update (OS upgrade)",
            0x0010 or 0x0013 => "Windows Update",
            0x0011 => "Windows Update (hotfix)",
            0x0012 => "Windows Update (security)",
            0x0002 or 0x0004 => "Windows system update",
            _ => null,
        };
    }

    static bool TryHex(string? text, out uint value)
    {
        value = 0;
        if (string.IsNullOrWhiteSpace(text)) return false;
        var s = text.Trim();
        if (s.StartsWith("0x", StringComparison.OrdinalIgnoreCase)) s = s[2..];
        return uint.TryParse(s, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out value);
    }

    static string? CleanTitle(string? title)
    {
        var s = title?.Trim();
        if (string.IsNullOrEmpty(s)) return null;
        if (s.Equals("No title for this reason could be found", StringComparison.OrdinalIgnoreCase)
            || s.Equals("Other (Unplanned)", StringComparison.OrdinalIgnoreCase)
            || s.Equals("Other (Planned)", StringComparison.OrdinalIgnoreCase))
            return null;
        return s;
    }
}
