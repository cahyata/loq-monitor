// LOQ Monitor | SystemInfo (static facts about the machine)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Management;
using Microsoft.Win32;

/// <summary>
/// Collects the facts the System page shows: device, firmware, operating system, processor, graphics,
/// memory modules, drives, network adapters and battery. Everything comes from Windows (WMI and the
/// registry) and is read-only. It leaves out serial numbers and the user name on purpose. The read
/// takes a second or two, so the service keeps the result and the page asks for it once. The labels,
/// the adapter join and the power-mode math are pure and live in SystemFacts.
/// </summary>
static class SystemInfo
{
    public static SystemInfoData Collect()
    {
        // Each part waits on its own WMI queries, so the parts run at the same time.
        var device = Task.Run(Device);
        var firmware = Task.Run(Firmware);
        var os = Task.Run(Os);
        var cpu = Task.Run(Cpu);
        var gpus = Task.Run(Gpus);
        var memory = Task.Run(Memory);
        var drives = Task.Run(Drives);
        var volumes = Task.Run(Volumes);
        var network = Task.Run(Network);
        var battery = Task.Run(Battery);
        var powerTable = Task.Run(PowerTable);
        return new(
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            device.Result, firmware.Result, os.Result, cpu.Result, gpus.Result, memory.Result, drives.Result,
            volumes.Result, network.Result, battery.Result, SystemFacts.PowerModes(powerTable.Result));
    }

    static List<T> Query<T>(string scope, string wql, Func<ManagementObject, T> map)
    {
        var list = new List<T>();
        try
        {
            using var s = new ManagementObjectSearcher(scope, wql);
            foreach (ManagementObject o in s.Get()) using (o) { try { list.Add(map(o)); } catch { /* skip an entry that does not map */ } }
        }
        catch { /* the class is missing on this machine */ }
        return list;
    }

    static string? S(ManagementBaseObject o, string name)
    {
        var v = o[name]?.ToString()?.Trim();
        return string.IsNullOrEmpty(v) ? null : v;
    }
    static long? L(ManagementBaseObject o, string name) => o[name] is null ? null : Convert.ToInt64(o[name]);
    static string? Date(ManagementBaseObject o, string name)
    {
        var v = S(o, name);
        if (v is null) return null;
        try { return ManagementDateTimeConverter.ToDateTime(v).ToString("yyyy-MM-dd"); } catch { return null; }
    }
    static object? Reg(string key, string name) => Registry.GetValue(@"HKEY_LOCAL_MACHINE\" + key, name, null);

    static DeviceFacts? Device()
    {
        var cs = Query(@"root\CIMV2", "SELECT Manufacturer, Model, SystemFamily, SystemType, Name, TotalPhysicalMemory FROM Win32_ComputerSystem",
            o => new { Manufacturer = S(o, "Manufacturer"), Model = S(o, "Model"), Family = S(o, "SystemFamily"), Type = S(o, "SystemType"), Name = S(o, "Name"), RamBytes = L(o, "TotalPhysicalMemory") }).FirstOrDefault();
        // The product name on the box ("LOQ 15APH8") sits in Version, the model code ("83JC") in Model.
        var product = Query(@"root\CIMV2", "SELECT Version FROM Win32_ComputerSystemProduct", o => S(o, "Version")).FirstOrDefault();
        var board = Query(@"root\CIMV2", "SELECT Manufacturer, Product FROM Win32_BaseBoard", o => new { Manufacturer = S(o, "Manufacturer"), Product = S(o, "Product") }).FirstOrDefault();
        return cs is null ? null : new DeviceFacts(cs.Manufacturer, cs.Model, cs.Family, product, cs.Type, cs.Name, cs.RamBytes,
            board is null ? null : new BoardFacts(board.Manufacturer, board.Product));
    }

    static FirmwareFacts Firmware()
    {
        var bios = Query(@"root\CIMV2", "SELECT Manufacturer, SMBIOSBIOSVersion, ReleaseDate, SMBIOSMajorVersion, SMBIOSMinorVersion FROM Win32_BIOS", o => new
        {
            Vendor = S(o, "Manufacturer"), Version = S(o, "SMBIOSBIOSVersion"), ReleaseDate = Date(o, "ReleaseDate"),
            Smbios = $"{S(o, "SMBIOSMajorVersion")}.{S(o, "SMBIOSMinorVersion")}",
        }).FirstOrDefault();
        // The key exists only on UEFI machines.
        var secureBoot = Reg(@"SYSTEM\CurrentControlSet\Control\SecureBoot\State", "UEFISecureBootEnabled");
        return new FirmwareFacts(
            bios is null ? null : new BiosFacts(bios.Vendor, bios.Version, bios.ReleaseDate, bios.Smbios),
            secureBoot is not null, secureBoot is int i ? i == 1 : (bool?)null);
    }

    static OsFacts? Os()
    {
        var os = Query(@"root\CIMV2", "SELECT Caption, Version, BuildNumber, OSArchitecture, InstallDate, LastBootUpTime, Locale FROM Win32_OperatingSystem", o => new
        {
            Name = S(o, "Caption"), Version = S(o, "Version"), Build = S(o, "BuildNumber"), Architecture = S(o, "OSArchitecture"),
            Installed = Date(o, "InstallDate"),
            BootTime = S(o, "LastBootUpTime") is { } b ? new DateTimeOffset(ManagementDateTimeConverter.ToDateTime(b)).ToUnixTimeMilliseconds() : (long?)null,
        }).FirstOrDefault();
        const string cv = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
        return os is null ? null : new OsFacts(os.Name, os.Version, os.Build, Reg(cv, "UBR")?.ToString(), Reg(cv, "DisplayVersion")?.ToString(),
            os.Architecture, os.Installed, os.BootTime);
    }

    static CpuFacts? Cpu() => Query(@"root\CIMV2",
        "SELECT Name, Manufacturer, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed, L2CacheSize, L3CacheSize, SocketDesignation, VirtualizationFirmwareEnabled FROM Win32_Processor",
        o => new CpuFacts(
            S(o, "Name"), S(o, "Manufacturer"), L(o, "NumberOfCores"), L(o, "NumberOfLogicalProcessors"),
            L(o, "MaxClockSpeed"), L(o, "L2CacheSize"), L(o, "L3CacheSize"), S(o, "SocketDesignation"),
            o["VirtualizationFirmwareEnabled"] as bool?)).FirstOrDefault();

    static GpuFacts[] Gpus() => Query(@"root\CIMV2",
        "SELECT Name, AdapterCompatibility, DriverVersion, DriverDate, CurrentHorizontalResolution, CurrentVerticalResolution, CurrentRefreshRate, VideoProcessor FROM Win32_VideoController",
        o => new GpuFacts(
            S(o, "Name"), S(o, "AdapterCompatibility"), S(o, "DriverVersion"), Date(o, "DriverDate"),
            L(o, "CurrentHorizontalResolution"), L(o, "CurrentVerticalResolution"), L(o, "CurrentRefreshRate"))).ToArray();

    static MemoryFacts[] Memory() => Query(@"root\CIMV2",
        "SELECT BankLabel, DeviceLocator, Capacity, Speed, ConfiguredClockSpeed, Manufacturer, PartNumber, SMBIOSMemoryType, FormFactor FROM Win32_PhysicalMemory",
        o => new MemoryFacts(
            S(o, "DeviceLocator") ?? S(o, "BankLabel"), L(o, "Capacity"),
            SystemFacts.MemoryType(L(o, "SMBIOSMemoryType")), SystemFacts.FormFactor(L(o, "FormFactor")),
            L(o, "ConfiguredClockSpeed") ?? L(o, "Speed"), S(o, "Manufacturer"), S(o, "PartNumber"))).ToArray();

    static DriveFacts[] Drives() => Query(@"root\Microsoft\Windows\Storage",
        "SELECT FriendlyName, MediaType, BusType, HealthStatus, Size, FirmwareVersion FROM MSFT_PhysicalDisk",
        o => new DriveFacts(S(o, "FriendlyName"), SystemFacts.Media(L(o, "MediaType")), SystemFacts.Bus(L(o, "BusType")),
            SystemFacts.Health(L(o, "HealthStatus")), L(o, "Size"), S(o, "FirmwareVersion"))).ToArray();

    static VolumeFacts[] Volumes() => Query(@"root\CIMV2",
        "SELECT DeviceID, VolumeName, FileSystem, Size, FreeSpace FROM Win32_LogicalDisk WHERE DriveType = 3",
        o => new VolumeFacts(S(o, "DeviceID"), S(o, "VolumeName"), S(o, "FileSystem"), L(o, "Size"), L(o, "FreeSpace"))).ToArray();

    static AdapterFacts[] Network()
    {
        // MSFT_NetAdapter lists the same adapters as Win32_NetworkAdapter in about a tenth of the time
        // (60 ms against 600 ms). The two lists are joined on the interface index.
        var speeds = Query(@"root\StandardCimv2", "SELECT InterfaceIndex, Speed, Name FROM MSFT_NetAdapter",
            o => new AdapterSpeed(L(o, "InterfaceIndex"), o["Speed"] is ulong bps && bps <= long.MaxValue ? (long)bps : null, S(o, "Name"), null));
        return Query(@"root\CIMV2",
            "SELECT InterfaceIndex, Description, MACAddress, IPAddress, DefaultIPGateway, DHCPEnabled FROM Win32_NetworkAdapterConfiguration WHERE IPEnabled = TRUE",
            o => SystemFacts.Join(new AdapterConfig(
                S(o, "Description"), L(o, "InterfaceIndex"), S(o, "MACAddress"), (o["IPAddress"] as string[])?.ToArray(),
                (o["DefaultIPGateway"] as string[])?.FirstOrDefault(), o["DHCPEnabled"] as bool?), speeds)).ToArray();
    }

    static BatteryFacts? Battery()
    {
        var b = Query(@"root\CIMV2", "SELECT Name, Chemistry, DesignVoltage FROM Win32_Battery",
            o => new { Name = S(o, "Name"), Chemistry = SystemFacts.Chem(L(o, "Chemistry")), DesignMilliVolts = L(o, "DesignVoltage") }).FirstOrDefault();
        if (b is null) return null;
        var cycles = Query(@"root\WMI", "SELECT CycleCount FROM BatteryCycleCount", o => L(o, "CycleCount")).FirstOrDefault();
        return new BatteryFacts(b.Name, b.Chemistry, b.DesignMilliVolts, cycles is > 0 ? cycles : null);
    }

    static Dictionary<long, long?> PowerTable() => Query(@"root\WMI", "SELECT IDs, DefaultValue FROM LENOVO_CAPABILITY_DATA_01",
        o => (Id: L(o, "IDs"), Value: L(o, "DefaultValue")))
        .Where(x => x.Id is not null && x.Value is not null).GroupBy(x => x.Id!.Value).ToDictionary(g => g.Key, g => g.First().Value);
}
