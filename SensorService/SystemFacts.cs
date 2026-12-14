// LOQ Monitor | SystemFacts (pure decisions about the facts the System page shows)
// Author: cahyata
// Copyright (c) 2026 cahyata

// The records the /system answer is built from, and the decisions made from plain values. There are no
// Windows calls here: SystemInfo reads WMI and the registry and hands the values over, so the labels,
// the adapter join and the power-mode math can be tested without a machine.

// The property order is the order of the anonymous objects this replaced, so the JSON is unchanged.
record SystemInfoData(long CollectedAt, DeviceFacts? Device, FirmwareFacts Firmware, OsFacts? Os,
    CpuFacts? Cpu, GpuFacts[] Gpus, MemoryFacts[] Memory, DriveFacts[] Drives, VolumeFacts[] Volumes,
    AdapterFacts[] Network, BatteryFacts? Battery, PowerModeFacts[]? PowerModes);
record DeviceFacts(string? Manufacturer, string? Model, string? Family, string? ProductName, string? Type,
    string? Name, long? RamBytes, BoardFacts? Board);
record BoardFacts(string? Manufacturer, string? Product);
record FirmwareFacts(BiosFacts? Bios, bool Uefi, bool? SecureBoot);
record BiosFacts(string? Vendor, string? Version, string? ReleaseDate, string? Smbios);
record OsFacts(string? Name, string? Version, string? Build, string? Revision, string? Release,
    string? Architecture, string? Installed, long? BootTime);
record CpuFacts(string? Name, string? Vendor, long? Cores, long? Threads, long? MaxMHz, long? L2KB,
    long? L3KB, string? Socket, bool? Virtualization);
record GpuFacts(string? Name, string? Vendor, string? Driver, string? DriverDate, long? Width,
    long? Height, long? RefreshHz);
record MemoryFacts(string? Slot, long? Bytes, string Type, string? FormFactor, long? SpeedMTs,
    string? Manufacturer, string? PartNumber);
record DriveFacts(string? Name, string Media, string Bus, string Health, long? Bytes, string? Firmware);
record VolumeFacts(string? Drive, string? Label, string? FileSystem, long? Bytes, long? FreeBytes);
record AdapterFacts(string? Name, string? Connection, string? Mac, string[]? Ip, string? Gateway,
    bool? Dhcp, long? SpeedMbps);
record BatteryFacts(string? Name, string? Chemistry, long? DesignMilliVolts, long? CycleCount);
record PowerModeFacts(string Name, long? CpuSustainedW, long? CpuShortW, long? CpuPeakW, long? CpuTempC,
    long? GpuBaseW, long? GpuBoostW);

/// <summary>Plain values read from WMI, before a label is chosen or two queries are joined.</summary>
record AdapterConfig(string? Name, long? Index, string? Mac, string[]? Ip, string? Gateway, bool? Dhcp);
record AdapterSpeed(long? Index, long? Speed, string? Connection, string? Type);

static class SystemFacts
{
    public static string MemoryType(long? code) => code switch
    {
        20 => "DDR", 21 => "DDR2", 24 => "DDR3", 26 => "DDR4", 27 => "LPDDR", 28 => "LPDDR2", 29 => "LPDDR3", 30 => "LPDDR4", 34 => "DDR5", 35 => "LPDDR5",
        _ => "RAM",
    };

    public static string? FormFactor(long? code) => code switch { 8 => "DIMM", 12 => "SO-DIMM", 0 or null => null, _ => "Soldered" };

    public static string Bus(long? code) => code switch { 17 => "NVMe", 11 => "SATA", 7 => "USB", 8 => "RAID", 1 => "SCSI", 3 => "ATA", 10 => "SAS", _ => "Other" };

    public static string Media(long? code) => code switch { 3 => "HDD", 4 => "SSD", 5 => "SCM", _ => "Unknown" };

    public static string Health(long? code) => code switch { 0 => "Healthy", 1 => "Warning", 2 => "Unhealthy", _ => "Unknown" };

    public static string? Chem(long? code) => code switch
    {
        1 => "Other", 3 => "Lead acid", 4 => "Nickel cadmium", 5 => "Nickel metal hydride",
        6 => "Lithium ion", 7 => "Zinc air", 8 => "Lithium polymer", _ => null,
    };

    /// <summary>The enabled configuration joined to its physical adapter on the WMI Index.</summary>
    public static AdapterFacts Join(AdapterConfig config, IReadOnlyList<AdapterSpeed> speeds)
    {
        var speed = speeds.FirstOrDefault(x => x.Index == config.Index);
        return new AdapterFacts(config.Name, speed?.Connection, config.Mac, config.Ip, config.Gateway, config.Dhcp,
            speed is { Speed: > 0 } ? speed.Speed / 1_000_000 : null);
    }

    /// <summary>
    /// What each Lenovo power mode allows by default. The firmware lists capability data, one entry per
    /// feature and mode; the mode is the second byte of the ID (1 quiet, 2 balanced, 3 performance).
    /// </summary>
    public static PowerModeFacts[]? PowerModes(IReadOnlyDictionary<long, long?> table)
    {
        if (table.Count == 0) return null;
        long? V(long feature, int mode) => table.TryGetValue((feature << 16) | ((long)mode << 8), out var v) ? v : null;
        PowerModeFacts Mode(string name, int mode) => new(name,
            V(0x0102, mode), V(0x0101, mode), V(0x0103, mode), V(0x0104, mode), V(0x0202, mode), V(0x0201, mode));
        return [Mode("Quiet", 1), Mode("Balanced", 2), Mode("Performance", 3)];
    }
}
