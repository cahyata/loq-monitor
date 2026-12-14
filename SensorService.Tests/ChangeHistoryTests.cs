// LOQ Monitor | Tests for the change-history helpers (updates, display drivers, low memory)
// Author: cahyata
// Copyright (c) 2026 cahyata
using Xunit;

public class ChangeHistoryTests
{
    [Fact]
    public void Skips_definition_and_store_updates_but_keeps_security_updates()
    {
        Assert.True(ChangeHistory.IsRoutine("Definition Update for Microsoft Defender Antivirus - KB2267602 (Definition 1.423.0.0)"));
        Assert.True(ChangeHistory.IsRoutine("9PLM9XGG6VKS-OpenAI.Codex"));
        Assert.False(ChangeHistory.IsRoutine("2026-12 Security Update (KB5143579)"));
    }

    [Fact]
    public void Lists_the_three_named_processes_and_skips_an_empty_slot()
    {
        const long gb = 1024L * 1024 * 1024;
        var xml = $"""
            <Event xmlns="http://schemas.microsoft.com/win/2004/08/events/event">
              <UserData>
                <ResourceExhaustionDetector xmlns="http://www.microsoft.com/Windows/Resource/Exhaustion/Detector/Events">
                  <ProcessInfo>
                    <Process_0><Name>python.exe</Name><CommitCharge>{12 * gb}</CommitCharge></Process_0>
                    <Process_1><Name>brave.exe</Name><CommitCharge>{gb + gb / 2}</CommitCharge></Process_1>
                    <Process_2><Name></Name><CommitCharge>{3 * gb}</CommitCharge></Process_2>
                    <Process_3><Name>code.exe</Name><CommitCharge>{gb}</CommitCharge></Process_3>
                  </ProcessInfo>
                </ResourceExhaustionDetector>
              </UserData>
            </Event>
            """;

        Assert.Equal(
            "Using most: python.exe (12.0 GB), brave.exe (1.5 GB), code.exe (1.0 GB)",
            ChangeHistory.MemoryHogs(xml));
    }

    [Fact]
    public void Returns_null_when_low_memory_details_are_not_usable()
    {
        Assert.Null(ChangeHistory.MemoryHogs("not xml at all"));
        Assert.Null(ChangeHistory.MemoryHogs("<Event/>"));
    }

    [Fact]
    public void Strips_the_per_user_suffix_from_a_service_name()
    {
        Assert.Equal("Clipboard User Service", ChangeHistory.ServiceName("Clipboard User Service_1a2b3"));
        Assert.Equal("Windows Camera Frame Server", ChangeHistory.ServiceName("Windows Camera Frame Server"));
    }

    [Fact]
    public void Reads_both_inf_line_styles_and_leaves_a_non_display_class_without_a_version()
    {
        var (nvidiaProvider, nvidiaVersion) = ChangeHistory.Inf("nvlddmkm.inf_amd64_abc", [
            "Class=Display",
            "DriverVer = 12/08/2026,32.0.15.9649",
        ]);
        Assert.Equal("NVIDIA", nvidiaProvider);
        Assert.Equal("32.0.15.9649", nvidiaVersion);

        var (amdProvider, amdVersion) = ChangeHistory.Inf("u031234.inf", [
            "Signature = $Windows NT$",
            "Class       = \"Display\"  ; graphics adapter",
            "DriverVer=10/01/2026,25.8.1",
        ]);
        Assert.Equal("AMD", amdProvider);
        Assert.Equal("25.8.1", amdVersion);

        var (intelProvider, intelVersion) = ChangeHistory.Inf("iigd_dch.inf_amd64_1", [
            "Class=Net",
            "DriverVer = 12/08/2026,32.0.15.9649",
        ]);
        Assert.Equal("Intel", intelProvider);
        Assert.Null(intelVersion);
    }

    [Fact]
    public void Finds_display_driver_folders_created_after_the_window()
    {
        var root = Path.Combine(Path.GetTempPath(), "loq-changehistory-" + Guid.NewGuid().ToString("N"));
        try
        {
            var created = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);
            var since = new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc);

            var nvidia = Path.Combine(root, "nvlddmkm.inf_amd64_abc");
            Directory.CreateDirectory(nvidia);
            File.WriteAllLines(Path.Combine(nvidia, "nvlddmkm.inf"), [
                "Class=Display",
                "DriverVer = 12/08/2026,32.0.15.9649",
            ]);
            new DirectoryInfo(nvidia).CreationTimeUtc = created;

            var old = Path.Combine(root, "amd_old.inf_amd64_1234");
            Directory.CreateDirectory(old);
            File.WriteAllLines(Path.Combine(old, "amd.inf"), [
                "Class=Display",
                "DriverVer = 12/08/2026,1.2.3.4",
            ]);
            new DirectoryInfo(old).CreationTimeUtc = since.AddDays(-1);

            var changes = ChangeHistory.Drivers(root, since);

            var change = Assert.Single(changes);
            Assert.Equal(new DateTimeOffset(created).ToUnixTimeMilliseconds(), change.Time);
            Assert.Equal("driver", change.Kind);
            Assert.Equal("Graphics driver installed", change.Title);
            Assert.Equal("NVIDIA, version 32.0.15.9649", change.Detail);
        }
        finally
        {
            try { Directory.Delete(root, recursive: true); } catch { /* temp folder may already be gone */ }
        }
    }
}
