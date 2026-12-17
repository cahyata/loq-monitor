// LOQ Monitor | Tests for the safe conversions of raw hardware values
// Author: cahyata
// Copyright (c) 2026 cahyata
using Xunit;

public sealed class SensorValuesTests
{
    [Fact]
    public void A_missing_wmi_value_is_no_reading_rather_than_zero()
    {
        Assert.Null(SensorValues.WmiInt(null));
        Assert.Equal(0, SensorValues.WmiInt(0));
        Assert.Equal(55, SensorValues.WmiInt(55));
    }

    [Fact]
    public void Battery_rates_in_milliwatts_become_watts_and_unknown_is_null()
    {
        Assert.Equal(15.5f, SensorValues.BatteryRateWatts(15500u));
        Assert.Null(SensorValues.BatteryRateWatts(uint.MaxValue));
        Assert.Null(SensorValues.BatteryRateWatts(null));
        Assert.NotNull(SensorValues.BatteryRateWatts(3_000_000_000u));   // above int.MaxValue: clamped, not thrown
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-5)]
    [InlineData(1)]      // 0.1 K is -273 C
    public void An_unset_or_implausible_acpi_zone_is_no_reading(int tenthsKelvin) =>
        Assert.Null(SensorValues.AcpiTempC(tenthsKelvin));

    [Fact]
    public void An_acpi_zone_in_tenths_of_a_kelvin_becomes_celsius()
    {
        Assert.Equal(26.9f, SensorValues.AcpiTempC(3000u));
        Assert.Null(SensorValues.AcpiTempC(null));
    }
}
