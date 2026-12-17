// LOQ Monitor | Tests for the pure PresentMon header, row and frame decisions
// Author: cahyata
// Copyright (c) 2026 cahyata
using Xunit;

public class FrameFactsTests
{
    [Fact]
    public void Finds_the_columns_in_a_header_with_a_bom_and_parses_a_row()
    {
        var columns = FrameFacts.FindColumns(FrameFacts.SplitLine("\uFEFFApplication,ProcessID,MsBetweenPresents,FrameType"));

        Assert.NotNull(columns);
        Assert.Equal(0, columns.Application);
        Assert.Equal(1, columns.ProcessId);
        Assert.Equal(2, columns.MsBetweenPresents);
        Assert.Null(FrameFacts.FindColumns(FrameFacts.SplitLine("Application,ProcessID,FrameType")));

        var row = FrameFacts.ParseRow(["game.exe", "1234", "16.667", "Presented"], columns)!;
        Assert.Equal(1234, row.Pid);
        Assert.Equal(16.667, row.Ms);
        Assert.Null(FrameFacts.ParseRow(["game.exe", "1234"], columns));           // too short
        Assert.Null(FrameFacts.ParseRow(["game.exe", "not-a-pid", "16.6"], columns));
        Assert.Null(FrameFacts.ParseRow(["game.exe", "1234", "0"], columns));      // not a frame
    }

    [Fact]
    public void Uses_the_slowest_frame_as_the_one_percent_low_with_fewer_than_a_hundred_frames()
    {
        var frames = Enumerable.Range(0, 10).Select(_ => new FrameFacts.FramePoint(1000, 10.0)).ToList();
        frames[4] = new FrameFacts.FramePoint(1000, 50.0);

        var stats = FrameFacts.Compute(frames, 1000)!;

        Assert.Equal(14, stats.FrameMs);     // (9 * 10 + 50) / 10
        Assert.Equal(20f, stats.Low1Fps);    // 1000 / 50 ms, the single slowest frame
        Assert.Equal(71.4f, stats.Fps);      // 1000 / 14 ms averaged over the last second
    }

    [Fact]
    public void Averages_only_the_last_second_but_takes_the_low_over_all_kept_frames()
    {
        var frames = new[]
        {
            new FrameFacts.FramePoint(100, 200.0),    // too old for the average, still in the history
            new FrameFacts.FramePoint(900, 20.0),
            new FrameFacts.FramePoint(1000, 20.0),
        };

        var stats = FrameFacts.Compute(frames, 1000, windowMs: 500)!;

        Assert.Equal(20, stats.FrameMs);
        Assert.Equal(50f, stats.Fps);
        Assert.Equal(5f, stats.Low1Fps);    // 1000 / 200 ms
    }

    [Fact]
    public void Prunes_the_frame_queues_of_processes_that_stopped_presenting()
    {
        var frames = new Dictionary<int, Queue<(long At, double Ms)>>
        {
            [1] = new([(9000, 16.0)]),                   // last frame too old
            [2] = new([(15000, 16.0)]),                  // still presenting
            [3] = new(),                                 // nothing ever presented
            [4] = new([(10000, 16.0)]),                  // exactly at the limit, still kept
        };

        Assert.Equal(2, FrameFacts.PruneStale(frames, now: 16000, keepMs: 6000));
        Assert.Equal(new[] { 2, 4 }, frames.Keys.OrderBy(x => x));
    }

    [Fact]
    public void Returns_null_for_stale_frames_or_an_empty_history()
    {
        Assert.Null(FrameFacts.Compute([], 1000));
        Assert.Null(FrameFacts.Compute([new FrameFacts.FramePoint(1000 - 2001, 16.0)], 1000));
        Assert.Null(FrameFacts.Compute([new FrameFacts.FramePoint(1000 - 2000, 16.0)], 1000));  // not stale, but outside the window
        Assert.Equal(62.5f, FrameFacts.Compute([new FrameFacts.FramePoint(1000 - 500, 16.0)], 1000)!.Fps);
    }
}
