// LOQ Monitor | Tests for ranking programs by their resource use
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Collections.Concurrent;
using Xunit;

public class ProgramRankingTests
{
    const double MiB = 1048576;

    static (DiskRow[]? Disk, NetRow[]? Network) NoTraffic(
        IReadOnlyDictionary<int, string> nameOfPid,
        IReadOnlyDictionary<string, int> processCount,
        int top) => (null, null);

    [Fact]
    public void First_update_returns_null_but_still_calls_traffic()
    {
        var ranking = new ProgramRanking(cores: 4);
        var trafficCalled = false;
        IReadOnlyDictionary<int, string>? seenPids = null;
        IReadOnlyDictionary<string, int>? seenCounts = null;
        int seenTop = -1;

        var result = ranking.Update(
            [new ProcessCounters(10, "app", 100, 1000, 50 * MiB)],
            [],
            (pids, counts, top) =>
            {
                trafficCalled = true;
                seenPids = pids;
                seenCounts = counts;
                seenTop = top;
                return (null, null);
            },
            wantAll: false);

        Assert.Null(result);
        Assert.True(trafficCalled);
        Assert.Equal("app", seenPids![10]);
        Assert.Equal(1, seenCounts!["app"]);
        Assert.Equal(10, seenTop);
    }

    [Fact]
    public void Computes_cpu_rate_divided_by_cores_across_two_samples()
    {
        var ranking = new ProgramRanking(cores: 4);
        ranking.Update([new ProcessCounters(1, "worker", 1000, 1000, 10 * MiB)], [], NoTraffic, wantAll: false);

        // (1800 - 1000) / (2000 - 1000) * 100 / 4 = 20.0%
        var info = ranking.Update([new ProcessCounters(1, "worker", 1800, 2000, 10 * MiB)], [], NoTraffic, wantAll: false);

        Assert.NotNull(info);
        var row = Assert.Single(info.Cpu);
        Assert.Equal("worker", row.Name);
        Assert.Equal(1, row.Count);
        Assert.Equal(20.0f, row.Value);
    }

    [Fact]
    public void Combines_numbered_instances_into_one_program()
    {
        var ranking = new ProgramRanking(cores: 4);
        ranking.Update([
            new ProcessCounters(1, "chrome", 100, 1000, 10 * MiB),
            new ProcessCounters(2, "chrome#1", 200, 1000, 20 * MiB),
            new ProcessCounters(3, "chrome#2", 300, 1000, 30 * MiB),
        ], [], NoTraffic, wantAll: false);

        var info = ranking.Update([
            new ProcessCounters(1, "chrome", 500, 2000, 15 * MiB),    // 10%
            new ProcessCounters(2, "chrome#1", 600, 2000, 25 * MiB),  // 10%
            new ProcessCounters(3, "chrome#2", 1100, 2000, 40 * MiB), // 20%
        ], [], NoTraffic, wantAll: false);

        Assert.NotNull(info);
        Assert.Equal(new ProcRow("chrome", 3, 40.0f), Assert.Single(info.Cpu));
        Assert.Equal(new ProcRow("chrome", 3, 80.0f), Assert.Single(info.MemMB));
    }

    [Fact]
    public void Ignores_total_idle_and_empty_instances()
    {
        var ranking = new ProgramRanking(cores: 4);
        IReadOnlyDictionary<int, string>? seenPids = null;

        ranking.Update([
            new ProcessCounters(0, "_Total", 100, 1000, 100 * MiB),
            new ProcessCounters(0, "Idle", 100, 1000, 100 * MiB),
            new ProcessCounters(99, "", 100, 1000, 100 * MiB),
            new ProcessCounters(1, "app", 100, 1000, 10 * MiB),
        ], [], NoTraffic, wantAll: false);

        var info = ranking.Update([
            new ProcessCounters(0, "_Total", 900, 2000, 100 * MiB),
            new ProcessCounters(0, "Idle", 900, 2000, 100 * MiB),
            new ProcessCounters(99, "", 900, 2000, 100 * MiB),
            new ProcessCounters(1, "app", 500, 2000, 10 * MiB),
        ], [], (pids, _, _) => { seenPids = pids; return (null, null); }, wantAll: true);

        Assert.NotNull(info);
        Assert.Single(seenPids!);
        Assert.Equal("app", Assert.Single(info.All!).Name);
    }

    [Fact]
    public void Process_appearing_only_in_second_sample_has_zero_cpu()
    {
        var ranking = new ProgramRanking(cores: 4);
        ranking.Update([new ProcessCounters(1, "first", 100, 1000, 5 * MiB)], [], NoTraffic, wantAll: false);

        var info = ranking.Update([
            new ProcessCounters(1, "first", 500, 2000, 5 * MiB),
            new ProcessCounters(2, "newcomer", 9999, 2000, 20 * MiB),
        ], [], NoTraffic, wantAll: true);

        Assert.NotNull(info);
        Assert.Equal("first", Assert.Single(info.Cpu).Name);
        var newcomer = Assert.Single(info.All!, r => r.Name == "newcomer");
        Assert.Equal(0f, newcomer.Cpu);
        Assert.Equal(20f, newcomer.MemMB);
    }

    [Fact]
    public void Gpu_takes_max_engine_type_per_pid_caps_at_100_sums_per_program_and_skips_unknown_pids()
    {
        var ranking = new ProgramRanking(cores: 4);
        ranking.Update([
            new ProcessCounters(10, "game", 100, 1000, 10 * MiB),
            new ProcessCounters(11, "game#1", 100, 1000, 10 * MiB),
            new ProcessCounters(12, "editor", 100, 1000, 10 * MiB),
        ], [
            new GpuEngineCounters("pid_10_luid_0x0_phys_0_eng_0_engtype_3D", 100, 1000),
            new GpuEngineCounters("pid_10_luid_0x0_phys_0_eng_1_engtype_VideoDecode", 100, 1000),
            new GpuEngineCounters("pid_11_luid_0x0_phys_0_eng_0_engtype_3D", 100, 1000),
            new GpuEngineCounters("pid_12_luid_0x0_phys_0_eng_0_engtype_3D", 100, 1000),
            new GpuEngineCounters("pid_999_luid_0x0_phys_0_eng_0_engtype_3D", 100, 1000),
        ], NoTraffic, wantAll: false);

        var info = ranking.Update([
            new ProcessCounters(10, "game", 100, 2000, 10 * MiB),
            new ProcessCounters(11, "game#1", 100, 2000, 10 * MiB),
            new ProcessCounters(12, "editor", 100, 2000, 10 * MiB),
        ], [
            // pid 10: 3D = 20%, VideoDecode = 60% -> max is 60%
            new GpuEngineCounters("pid_10_luid_0x0_phys_0_eng_0_engtype_3D", 300, 2000),
            new GpuEngineCounters("pid_10_luid_0x0_phys_0_eng_1_engtype_VideoDecode", 700, 2000),
            // pid 11: 3D = 60% -> game total = 60 + 60 = 120 -> capped at 100
            new GpuEngineCounters("pid_11_luid_0x0_phys_0_eng_0_engtype_3D", 700, 2000),
            // pid 12: 3D = 150% -> capped at 100 per pid
            new GpuEngineCounters("pid_12_luid_0x0_phys_0_eng_0_engtype_3D", 1600, 2000),
            // pid 999: not in process table -> skipped
            new GpuEngineCounters("pid_999_luid_0x0_phys_0_eng_0_engtype_3D", 900, 2000),
        ], NoTraffic, wantAll: true);

        Assert.NotNull(info);
        Assert.Equal(2, info.Gpu.Length);
        Assert.All(info.Gpu, r => Assert.Equal(100f, r.Value));
        Assert.Equal(2, Assert.Single(info.Gpu, r => r.Name == "game").Count);
        Assert.Equal(1, Assert.Single(info.Gpu, r => r.Name == "editor").Count);
    }

    [Fact]
    public void Null_gpu_engines_gives_zero_gpu()
    {
        var ranking = new ProgramRanking(cores: 4);
        ranking.Update([new ProcessCounters(1, "app", 100, 1000, 10 * MiB)], null, NoTraffic, wantAll: false);

        var info = ranking.Update([new ProcessCounters(1, "app", 500, 2000, 10 * MiB)], null, NoTraffic, wantAll: true);

        Assert.NotNull(info);
        Assert.Empty(info.Gpu);
        Assert.Equal(0f, Assert.Single(info.All!).Gpu);
    }

    [Fact]
    public void Thresholds_drop_quiet_programs()
    {
        var ranking = new ProgramRanking(cores: 1);
        ranking.Update([
            new ProcessCounters(1, "quiet", 1000, 10000, 0.9 * MiB),
            new ProcessCounters(2, "edge", 1000, 10000, 1.0 * MiB),
        ], [
            new GpuEngineCounters("pid_1_luid_0x0_engtype_3D", 1000, 10000),
            new GpuEngineCounters("pid_2_luid_0x0_engtype_3D", 1000, 10000),
        ], NoTraffic, wantAll: false);

        var info = ranking.Update([
            new ProcessCounters(1, "quiet", 1009, 20000, 0.9 * MiB), // 0.09% CPU, 0.9 MB
            new ProcessCounters(2, "edge", 1010, 20000, 1.0 * MiB),  // 0.10% CPU, 1.0 MB
        ], [
            new GpuEngineCounters("pid_1_luid_0x0_engtype_3D", 1009, 20000),  // 0.09% GPU
            new GpuEngineCounters("pid_2_luid_0x0_engtype_3D", 1010, 20000),  // 0.10% GPU
        ], NoTraffic, wantAll: false);

        Assert.NotNull(info);
        Assert.Equal("edge", Assert.Single(info.Cpu).Name);
        Assert.Equal("edge", Assert.Single(info.MemMB).Name);
        Assert.Equal("edge", Assert.Single(info.Gpu).Name);
    }

    [Fact]
    public void Keeps_only_top_10_per_ranking()
    {
        var ranking = new ProgramRanking(cores: 1);
        var first = Enumerable.Range(1, 12)
            .Select(i => new ProcessCounters(i, $"p{i:D2}", 0, 1000, i * 10 * MiB))
            .ToArray();
        var second = Enumerable.Range(1, 12)
            .Select(i => new ProcessCounters(i, $"p{i:D2}", i * 10, 2000, i * 10 * MiB))
            .ToArray();
        var gpus1 = Enumerable.Range(1, 12)
            .Select(i => new GpuEngineCounters($"pid_{i}_luid_0x0_engtype_3D", 0, 1000))
            .ToArray();
        var gpus2 = Enumerable.Range(1, 12)
            .Select(i => new GpuEngineCounters($"pid_{i}_luid_0x0_engtype_3D", i * 10, 2000))
            .ToArray();

        ranking.Update(first, gpus1, NoTraffic, wantAll: false);
        var info = ranking.Update(second, gpus2, (pids, counts, top) => (
            Enumerable.Range(1, 12).Select(i => new DiskRow($"p{i:D2}", 1, i, 0, i, 0)).ToArray(),
            Enumerable.Range(1, 12).Select(i => new NetRow($"p{i:D2}", 1, i * 100, 0)).ToArray()
        ), wantAll: false);

        Assert.NotNull(info);
        Assert.Equal(10, info.Cpu.Length);
        Assert.Equal("p12", info.Cpu[0].Name);
        Assert.Equal("p03", info.Cpu[9].Name);
        Assert.Equal(10, info.MemMB.Length);
        Assert.Equal(10, info.Gpu.Length);
        Assert.Equal(10, info.Disk!.Length);
        Assert.Equal(10, info.Net!.Length);
    }

    [Fact]
    public void Want_all_passes_max_int_to_traffic_and_orders_all_by_cpu_desc_then_name()
    {
        var ranking = new ProgramRanking(cores: 1);
        ranking.Update([
            new ProcessCounters(1, "zeta", 0, 1000, 10 * MiB),
            new ProcessCounters(2, "alpha", 0, 1000, 10 * MiB),
            new ProcessCounters(3, "busy", 0, 1000, 10 * MiB),
        ], [], NoTraffic, wantAll: false);

        int seenTop = -1;
        var info = ranking.Update([
            new ProcessCounters(1, "zeta", 100, 2000, 10 * MiB),  // 10%
            new ProcessCounters(2, "alpha", 100, 2000, 10 * MiB), // 10%
            new ProcessCounters(3, "busy", 200, 2000, 10 * MiB),  // 20%
        ], [], (_, _, top) => { seenTop = top; return (null, null); }, wantAll: true);

        Assert.Equal(int.MaxValue, seenTop);
        Assert.NotNull(info?.All);
        Assert.Equal(["busy", "alpha", "zeta"], info.All.Select(r => r.Name));
    }

    [Fact]
    public void All_combines_traffic_measures_and_uses_zero_or_null_as_appropriate()
    {
        var ranking = new ProgramRanking(cores: 1);
        ranking.Update([
            new ProcessCounters(1, "noisy", 0, 1000, 10 * MiB),
            new ProcessCounters(2, "quiet", 0, 1000, 10 * MiB),
        ], [], NoTraffic, wantAll: false);

        var withTraffic = ranking.Update([
            new ProcessCounters(1, "noisy", 100, 2000, 10 * MiB),
            new ProcessCounters(2, "quiet", 50, 2000, 10 * MiB),
        ], [], (_, _, _) => (
            [new DiskRow("noisy", 1, 1.234f, 2.345f, 10, 20)],
            [new NetRow("noisy", 1, 100.4, 200.2)]
        ), wantAll: true);

        var noisy = Assert.Single(withTraffic!.All!, r => r.Name == "noisy");
        Assert.Equal(3.58f, noisy.DiskMBs);
        Assert.Equal(301.0, noisy.NetPerSecond);

        var quiet = Assert.Single(withTraffic.All!, r => r.Name == "quiet");
        Assert.Equal(0f, quiet.DiskMBs);
        Assert.Equal(0.0, quiet.NetPerSecond);

        var withoutTraffic = ranking.Update([
            new ProcessCounters(1, "noisy", 200, 3000, 10 * MiB),
        ], [], NoTraffic, wantAll: true);

        var noTraceRow = Assert.Single(withoutTraffic!.All!);
        Assert.Null(noTraceRow.DiskMBs);
        Assert.Null(noTraceRow.NetPerSecond);
    }

    [Fact]
    public void Reset_forgets_previous_samples()
    {
        var ranking = new ProgramRanking(cores: 4);
        ranking.Update([new ProcessCounters(1, "app", 100, 1000, 10 * MiB)], [], NoTraffic, wantAll: false);
        Assert.NotNull(ranking.Update([new ProcessCounters(1, "app", 500, 2000, 10 * MiB)], [], NoTraffic, wantAll: false));

        ranking.Reset();

        Assert.Null(ranking.Update([new ProcessCounters(1, "app", 900, 3000, 10 * MiB)], [], NoTraffic, wantAll: false));
    }

    [Fact]
    public void Concurrent_updates_and_resets_never_throw_and_leave_a_usable_baseline()
    {
        var ranking = new ProgramRanking(cores: 4);
        var errors = new ConcurrentQueue<Exception>();

        Parallel.For(0, 8, _ =>
        {
            try
            {
                for (var i = 1; i <= 2000; i++)
                {
                    ProcessCounters[] sample = [
                        new(1, "app", i * 10, i * 100, 10 * MiB),
                        new(2, "app#1", i * 10, i * 100, 20 * MiB),
                    ];
                    ranking.Update(sample, [], NoTraffic, wantAll: false);
                    if (i % 5 == 0) ranking.Reset();   // like the Programs page closing during a scan
                }
            }
            catch (Exception e) { errors.Enqueue(e); }
        });

        Assert.Empty(errors);

        ranking.Reset();
        Assert.Null(ranking.Update([new ProcessCounters(1, "app", 100, 1000, 10 * MiB)], [], NoTraffic, wantAll: false));
        var info = ranking.Update([new ProcessCounters(1, "app", 500, 2000, 10 * MiB)], [], NoTraffic, wantAll: false);
        Assert.NotNull(info);
        Assert.Single(info.Cpu);
    }

    [Fact]
    public void Reset_during_a_scan_discards_that_scans_result_and_baseline()
    {
        var ranking = new ProgramRanking(cores: 4);
        ranking.Update([new ProcessCounters(1, "app", 100, 1000, 10 * MiB)], [], NoTraffic, wantAll: false);

        // Closing the Programs page resets the ranking while the scan is draining the tracer.
        var result = ranking.Update(
            [new ProcessCounters(1, "app", 500, 2000, 10 * MiB)],
            [],
            (_, _, _) => { ranking.Reset(); return (null, null); },
            wantAll: false);

        Assert.Null(result);
        Assert.Null(ranking.Update([new ProcessCounters(1, "app", 900, 3000, 10 * MiB)], [], NoTraffic, wantAll: false));
    }

    [Fact]
    public void The_program_list_gives_each_program_its_process_ids_biggest_memory_first()
    {
        var ranking = new ProgramRanking(cores: 4);
        ranking.Update([
            new ProcessCounters(1, "chrome", 100, 1000, 10 * MiB),
            new ProcessCounters(2, "chrome#1", 100, 1000, 30 * MiB),
            new ProcessCounters(3, "chrome#2", 100, 1000, 20 * MiB),
            new ProcessCounters(4, "solo", 100, 1000, 5 * MiB),
        ], [], NoTraffic, wantAll: false);

        var info = ranking.Update([
            new ProcessCounters(1, "chrome", 200, 2000, 10 * MiB),
            new ProcessCounters(2, "chrome#1", 200, 2000, 30 * MiB),
            new ProcessCounters(3, "chrome#2", 200, 2000, 20 * MiB),
            new ProcessCounters(4, "solo", 200, 2000, 5 * MiB),
        ], [], NoTraffic, wantAll: true);

        Assert.NotNull(info);
        var chrome = Assert.Single(info.All!, r => r.Name == "chrome");
        Assert.Equal(new[] { 2, 3, 1 }, chrome.Pids);
        var solo = Assert.Single(info.All!, r => r.Name == "solo");
        Assert.Equal(new[] { 4 }, solo.Pids);
    }

    [Fact]
    public void The_process_ids_of_a_program_stop_at_64()
    {
        var ranking = new ProgramRanking(cores: 4);
        static ProcessCounters[] Sample(long at, double cpu) => Enumerable.Range(1, 70)
            .Select(n => new ProcessCounters(n, n == 1 ? "worker" : $"worker#{n - 1}", cpu, at, n * MiB))
            .ToArray();

        ranking.Update(Sample(1000, 0), [], NoTraffic, wantAll: false);

        var info = ranking.Update(Sample(2000, 100), [], NoTraffic, wantAll: true);

        Assert.NotNull(info);
        var worker = Assert.Single(info.All!);
        Assert.Equal(64, worker.Pids!.Length);
        Assert.Equal(70, worker.Pids[0]);
        Assert.Equal(7, worker.Pids[^1]);
    }
}
