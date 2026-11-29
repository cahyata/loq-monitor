// LOQ Monitor | Tests for how the program rankings are sent
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Text.Json;
using System.Text.Json.Serialization;
using Xunit;

public class ProcessInfoTests
{
    [Fact]
    public void A_refused_trace_is_sent_as_null_although_other_nulls_are_left_out()
    {
        var options = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };

        var json = JsonSerializer.Serialize(new ProcessInfo([], [], [], Disk: null, Net: null), options);

        Assert.Contains("\"disk\":null", json);
        Assert.Contains("\"net\":null", json);
    }
}
