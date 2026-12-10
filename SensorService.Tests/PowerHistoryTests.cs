// LOQ Monitor | Tests for restart and shutdown event classification
// Author: cahyata
// Copyright (c) 2026 cahyata
using Xunit;

public class PowerHistoryTests
{
    [Fact]
    public void Strips_paths_and_computer_names_from_process_field()
    {
        Assert.Equal("TrustedInstaller.exe", PowerHistory.ProgramName(@"C:\WINDOWS\servicing\TrustedInstaller.exe (MYHOST)"));
        Assert.Equal("MoUsoCoreWorker.exe", PowerHistory.ProgramName(@"C:\WINDOWS\uus\AMD64\MoUsoCoreWorker.exe (MYHOST)"));
        Assert.Equal("explorer.exe", PowerHistory.ProgramName("explorer.exe"));
        Assert.Null(PowerHistory.ProgramName("   "));
    }

    [Fact]
    public void Classifies_windows_update_restarts_by_process_and_reason_code()
    {
        var cumulative = PowerHistory.Parse1074(
            1000,
            @"C:\WINDOWS\uus\AMD64\MoUsoCoreWorker.exe (HOST)",
            "Operating System: Service pack (Planned)",
            "0x80020010",
            "restart");

        Assert.NotNull(cumulative);
        Assert.Equal("Restart", cumulative.Action);
        Assert.Equal("Windows Update", cumulative.Cause);
        Assert.Equal("Operating System: Service pack (Planned)", cumulative.Detail);
        Assert.Equal("MoUsoCoreWorker.exe", cumulative.Program);
        Assert.Equal("ok", cumulative.Level);

        var upgrade = PowerHistory.Parse1074(
            2000,
            @"C:\WINDOWS\servicing\TrustedInstaller.exe (HOST)",
            "Operating System: Upgrade (Planned)",
            "0x80020003",
            "restart");

        Assert.NotNull(upgrade);
        Assert.Equal("Restart", upgrade.Action);
        Assert.Equal("Windows Update (OS upgrade)", upgrade.Cause);
    }

    [Fact]
    public void Classifies_user_shutdown_and_restart()
    {
        var shutdown = PowerHistory.Parse1074(1000, "explorer.exe", "Other (Unplanned)", "0x0", "power off");
        Assert.NotNull(shutdown);
        Assert.Equal("Shut down", shutdown.Action);
        Assert.Equal("User", shutdown.Cause);
        Assert.Equal("Start menu or desktop", shutdown.Detail);
        Assert.Equal("explorer.exe", shutdown.Program);

        var restart = PowerHistory.Parse1074(
            2000,
            @"C:\WINDOWS\SystemApps\Microsoft.Windows.StartMenuExperienceHost_cw5n1h2txyewy\StartMenuExperienceHost.exe",
            "Other (Unplanned)",
            "0x0",
            "restart");
        Assert.NotNull(restart);
        Assert.Equal("Restart", restart.Action);
        Assert.Equal("User", restart.Cause);
        Assert.Equal("StartMenuExperienceHost.exe", restart.Program);
    }

    [Fact]
    public void Deduplicates_followup_winlogon_shutdown_within_one_minute()
    {
        var explorer = PowerHistory.Parse1074(100_000, "explorer.exe", "Other (Unplanned)", "0x0", "power off")!;
        var winlogonMirror = PowerHistory.Parse1074(110_000, @"C:\WINDOWS\system32\winlogon.exe (HOST)", "No title for this reason could be found", "0x500ff", "power off")!;
        var winlogonStandalone = PowerHistory.Parse1074(500_000, @"C:\WINDOWS\system32\winlogon.exe (HOST)", "No title for this reason could be found", "0x500ff", "power off")!;
        var crash = new PowerHistory.PowerEvent(300_000, "Unexpected shutdown", "Power loss, a forced shutdown or a freeze", "Recorded at the next start", null, "warn", "Microsoft-Windows-Kernel-Power", 41);

        var result = PowerHistory.Deduplicate([winlogonMirror, explorer, winlogonStandalone, crash]);

        Assert.Equal(3, result.Length);
        Assert.Equal([500_000, 300_000, 100_000], result.Select(x => x.Time).ToArray());
        Assert.Equal("Sign-in screen or power button", result[0].Cause);
        Assert.Equal("User", result[2].Cause);
    }

    [Fact]
    public void Ignores_logoff_and_classifies_third_party_application_requests()
    {
        Assert.Null(PowerHistory.Parse1074(1000, "explorer.exe", "Other (Unplanned)", "0x0", "logoff"));

        var app = PowerHistory.Parse1074(2000, "WacOSShell.exe", "Other (Planned)", "0x80000000", "power off");
        Assert.NotNull(app);
        Assert.Equal("Shut down", app.Action);
        Assert.Equal("Application or script", app.Cause);
        Assert.Equal("Requested by WacOSShell.exe", app.Detail);
        Assert.Equal("WacOSShell.exe", app.Program);
    }
}
