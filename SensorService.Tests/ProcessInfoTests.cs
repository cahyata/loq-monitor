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

    static readonly JsonSerializerOptions Wire = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };

    [Fact]
    public void The_program_list_is_left_out_unless_it_was_asked_for()
    {
        var json = JsonSerializer.Serialize(new ProcessInfo([], [], [], [], []), Wire);

        Assert.DoesNotContain("\"all\"", json);
    }

    [Fact]
    public void The_program_list_carries_every_measure_and_leaves_out_a_refused_traffic_measure()
    {
        var all = new[] { new ProgramRow("chrome", 12, 4.5f, 1800.2f, 0f, 1.25f, 52000), new ProgramRow("code", 3, 0.1f, 400f, 0f, null, null) };

        var json = JsonSerializer.Serialize(new ProcessInfo([], [], [], null, null, all), Wire);

        Assert.Contains("\"all\":[{\"name\":\"chrome\",\"count\":12,\"cpu\":4.5,\"memMB\":1800.2,\"gpu\":0,\"diskMBs\":1.25,\"netPerSecond\":52000}", json);
        Assert.Contains("{\"name\":\"code\",\"count\":3,\"cpu\":0.1,\"memMB\":400,\"gpu\":0}", json);
    }

    [Fact]
    public void The_program_list_writes_pids()
    {
        var all = new[] { new ProgramRow("chrome", 2, 1f, 10f, 0f, null, null, [7, 9]) };

        var json = JsonSerializer.Serialize(new ProcessInfo([], [], [], null, null, all), Wire);

        Assert.Contains("\"pids\":[7,9]", json);
    }

    sealed class Counted : IOnDemand
    {
        public int Acquired, Released;
        public void Acquire() => Acquired++;
        public void Release() => Released++;
    }

    [Fact]
    public void Asking_for_the_program_list_also_asks_for_the_scan_and_releasing_it_releases_both()
    {
        var scan = new Counted();
        var list = new ProgramListDemand(scan);
        Assert.False(list.Wanted);

        list.Acquire();
        Assert.True(list.Wanted);
        Assert.Equal(1, scan.Acquired);

        list.Release();
        Assert.False(list.Wanted);
        Assert.Equal(1, scan.Released);
    }
}
