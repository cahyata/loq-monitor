// LOQ Monitor | SensorValues (safe conversions of raw hardware values)
// Author: cahyata
// Copyright (c) 2026 cahyata

// The WMI and ACPI calls stay in SensorReader. These decisions use plain values, so a missing or sentinel
// reading can be tested without opening a handle to the hardware.
static class SensorValues
{
    /// <summary>An absent WMI property is no reading, not zero degrees or zero watts.</summary>
    public static int? WmiInt(object? value) => value is null ? null : Convert.ToInt32(value);

    /// <summary>
    /// BatteryStatus rates are milliwatts in a uint, where 0xFFFFFFFF means unknown. Converting that directly
    /// to int throws, which would drop the whole Windows battery source; clamp instead and report unknown as null.
    /// </summary>
    public static float? BatteryRateWatts(object? value) => value switch
    {
        uint u when u != uint.MaxValue => Math.Min(u, (uint)int.MaxValue) / 1000f,
        int i => i / 1000f,
        long l when l >= 0 && l < long.MaxValue => Math.Min(l, (long)int.MaxValue) / 1000f,
        _ => null,
    };

    /// <summary>
    /// ACPI zones report tenths of a kelvin. Zero is the unset value, and anything below -40 C is not a
    /// plausible temperature, so neither becomes a reading the app could show as -273.2 C.
    /// </summary>
    public static float? AcpiTempC(object? value)
    {
        if (value is null) return null;
        var tenths = Convert.ToInt32(value);
        if (tenths <= 0) return null;
        var c = MathF.Round(tenths / 10f - 273.15f, 1);
        return c >= -40f ? c : null;
    }
}
