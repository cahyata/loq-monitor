// LOQ Monitor | Tests for the pure decisions behind the System page
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Text.Json;
using System.Text.Json.Serialization;
using Xunit;

public class SystemFactsTests
{
    [Fact]
    public void Maps_every_known_code_and_falls_back_on_the_unknown_one()
    {
        static void Check<T>(IEnumerable<(long? Code, T Expected)> rows, Func<long?, T> map)
        {
            foreach (var (code, expected) in rows) Assert.Equal(expected, map(code));
        }

        Check([(20, "DDR"), (21, "DDR2"), (24, "DDR3"), (26, "DDR4"), (27, "LPDDR"), (28, "LPDDR2"),
               (29, "LPDDR3"), (30, "LPDDR4"), (34, "DDR5"), (35, "LPDDR5"), (99, "RAM"), (null, "RAM")],
            SystemFacts.MemoryType);
        Check([(8, "DIMM"), (12, "SO-DIMM"), (0, null), (null, null), (99, "Soldered")], SystemFacts.FormFactor);
        Check([(17, "NVMe"), (11, "SATA"), (7, "USB"), (8, "RAID"), (1, "SCSI"), (3, "ATA"), (10, "SAS"), (99, "Other")], SystemFacts.Bus);
        Check([(3, "HDD"), (4, "SSD"), (5, "SCM"), (99, "Unknown")], SystemFacts.Media);
        Check([(0, "Healthy"), (1, "Warning"), (2, "Unhealthy"), (99, "Unknown")], SystemFacts.Health);
        Check([(1, "Other"), (3, "Lead acid"), (4, "Nickel cadmium"), (5, "Nickel metal hydride"),
               (6, "Lithium ion"), (7, "Zinc air"), (8, "Lithium polymer"), (99, null)], SystemFacts.Chem);
    }

    [Fact]
    public void Joins_a_configuration_to_its_adapter_by_index_and_scales_the_speed()
    {
        var speeds = new[]
        {
            new AdapterSpeed(7, 0, "Ethernet", null),                  // another adapter, and a zero speed
            new AdapterSpeed(3, 1_733_000_000, "Wi-Fi", "802.11"),
        };
        var config = new AdapterConfig("Wi-Fi adapter", 3, "00:11:22:33:44:55",
            ["192.168.1.20"], "192.168.1.1", true);

        var joined = SystemFacts.Join(config, speeds);

        Assert.Equal("Wi-Fi adapter", joined.Name);
        Assert.Equal("Wi-Fi", joined.Connection);
        Assert.Equal(1733, joined.SpeedMbps);
        Assert.Equal("192.168.1.1", joined.Gateway);
        Assert.True(joined.Dhcp);

        var unmatched = SystemFacts.Join(config with { Index = 99 }, speeds);
        Assert.Null(unmatched.Connection);
        Assert.Null(unmatched.SpeedMbps);
    }

    [Fact]
    public void Reads_the_three_power_modes_from_the_capability_ids()
    {
        long Key(int feature, int mode) => ((long)feature << 16) | ((long)mode << 8);
        var table = new Dictionary<long, long?>
        {
            [Key(0x0102, 1)] = 45, [Key(0x0101, 1)] = 50, [Key(0x0103, 1)] = 60, [Key(0x0104, 1)] = 95,
            [Key(0x0202, 1)] = 60, [Key(0x0201, 1)] = 65,
            [Key(0x0102, 3)] = 80,
        };

        var modes = SystemFacts.PowerModes(table)!;

        Assert.Equal(3, modes.Length);
        Assert.Equal("Quiet", modes[0].Name);
        Assert.Equal(45, modes[0].CpuSustainedW);
        Assert.Equal(50, modes[0].CpuShortW);
        Assert.Equal(60, modes[0].CpuPeakW);
        Assert.Equal(95, modes[0].CpuTempC);
        Assert.Equal(60, modes[0].GpuBaseW);
        Assert.Equal(65, modes[0].GpuBoostW);
        Assert.Equal("Balanced", modes[1].Name);
        Assert.Null(modes[1].CpuSustainedW);
        Assert.Equal("Performance", modes[2].Name);
        Assert.Equal(80, modes[2].CpuSustainedW);
        Assert.Null(SystemFacts.PowerModes(new Dictionary<long, long?>()));
    }

    [Fact]
    public void The_system_answer_has_camel_case_names_and_no_serial_or_user_field()
    {
        var options = new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
            Converters = { new FiniteFloatConverter(), new FiniteDoubleConverter() },
        };
        var facts = new SystemInfoData(1,
            new DeviceFacts("LENOVO", "83JC", "LOQ", "LOQ 15APH8", "Desktop", "LOQ", 16_000_000_000,
                new BoardFacts("LENOVO", "LNVNB161216")),
            new FirmwareFacts(new BiosFacts("LENOVO", "1.0", "2026-01-01", "2.8"), true, true),
            new OsFacts("Windows", "10.0", "26100", "1234", "24H2", "64-bit", "2026-01-01", 2000),
            new CpuFacts("Ryzen 7", "AMD", 8, 16, 5000, 512, 16384, "FP8", true),
            [new GpuFacts("RTX 4060", "NVIDIA", "1.0", "2026-01-01", 1920, 1080, 165)],
            [new MemoryFacts("DIMM 1", 16_000_000_000, "DDR5", "SO-DIMM", 5600, "Samsung", "PART")],
            [new DriveFacts("SSD", "SSD", "NVMe", "Healthy", 1_000_000_000_000, "1.0")],
            [new VolumeFacts("C:", "Windows", "NTFS", 1_000_000_000_000, 500_000_000_000)],
            [new AdapterFacts("Wi-Fi", "Wi-Fi", "00:11:22:33:44:55", ["192.168.1.20"], "192.168.1.1", true, 866)],
            new BatteryFacts("Battery", "Lithium ion", 15_000, 100),
            [new PowerModeFacts("Quiet", 45, 50, 60, 95, 60, 65)]);

        using var json = JsonDocument.Parse(JsonSerializer.Serialize(facts, options));

        Assert.True(json.RootElement.TryGetProperty("collectedAt", out _));
        Assert.True(json.RootElement.TryGetProperty("powerModes", out _));
        Assert.DoesNotContain(Names(json.RootElement), name =>
            name.Contains("serial", StringComparison.OrdinalIgnoreCase) ||
            name.Contains("user", StringComparison.OrdinalIgnoreCase));
    }

    static IEnumerable<string> Names(JsonElement element)
    {
        if (element.ValueKind == JsonValueKind.Object)
        {
            foreach (var property in element.EnumerateObject())
            {
                yield return property.Name;
                foreach (var name in Names(property.Value)) yield return name;
            }
        }
        else if (element.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in element.EnumerateArray())
                foreach (var name in Names(item)) yield return name;
        }
    }
}
