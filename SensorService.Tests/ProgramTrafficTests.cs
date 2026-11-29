// LOQ Monitor | Tests for the traffic each program moves
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Net;
using Xunit;

public class ProgramTrafficTests
{
    static readonly Dictionary<int, string> Running = new() { [1] = "browser", [2] = "browser", [3] = "editor" };

    [Fact]
    public void Adds_the_processes_of_a_program_and_ranks_by_both_directions()
    {
        var traffic = new ProgramTraffic();
        traffic.Add(1, "", 3000, 0);
        traffic.Add(2, "", 1000, 2000);
        traffic.Add(3, "", 0, 4000);

        var rows = traffic.Drain(seconds: 2, Running, minPerSecond: 1, top: 5);

        Assert.Equal(new[] { new TrafficRow("browser", 2000, 1000, 4000, 2000), new TrafficRow("editor", 0, 2000, 0, 4000) }, rows);
    }

    [Fact]
    public void A_drain_starts_a_new_window_and_keeps_the_totals()
    {
        var traffic = new ProgramTraffic();
        traffic.Add(3, "", 1000, 0);
        traffic.Drain(1, Running, 1, 5);
        Assert.Empty(traffic.Drain(1, Running, 1, 5));

        traffic.Add(3, "", 500, 0);

        Assert.Equal(new TrafficRow("editor", 500, 0, 1500, 0), Assert.Single(traffic.Drain(1, Running, 1, 5)));
    }

    [Fact]
    public void Leaves_out_quiet_programs_and_keeps_only_the_top_ones()
    {
        var traffic = new ProgramTraffic();
        traffic.Add(1, "", 9000, 0);
        traffic.Add(3, "", 5000, 0);
        traffic.Add(4, "quiet", 10, 0);

        Assert.Equal("browser", Assert.Single(traffic.Drain(1, Running, 1000, 1)).Name);
    }

    [Fact]
    public void An_ended_process_keeps_the_name_it_was_seen_with()
    {
        var traffic = new ProgramTraffic();
        traffic.Add(7, "installer", 2000, 0);
        traffic.Add(7, "", 1000, 0);
        traffic.Add(8, "", 1000, 0);

        Assert.Equal(new[] { "installer", "Unknown" }, traffic.Drain(1, Running, 1, 5).Select(r => r.Name));
    }

    [Fact]
    public void A_very_short_window_counts_as_half_a_second()
    {
        var traffic = new ProgramTraffic();
        traffic.Add(3, "", 1000, 0);

        Assert.Equal(2000, traffic.Drain(0.01, Running, 1, 5)[0].InPerSecond);
    }

    [Theory]
    [InlineData("192.168.1.5", "93.184.215.14", true)]
    [InlineData("192.168.1.5", "192.168.1.1", true)]
    [InlineData("127.0.0.1", "127.0.0.1", false)]
    [InlineData("::1", "::1", false)]
    [InlineData("::ffff:127.0.0.1", "::ffff:127.0.0.1", false)]
    [InlineData("192.168.1.5", "192.168.1.5", false)]
    public void Only_traffic_that_leaves_the_machine_counts(string source, string destination, bool counts) =>
        Assert.Equal(counts, ProgramTraffic.LeavesTheMachine(IPAddress.Parse(source), IPAddress.Parse(destination)));
}
