using Seltrac.Guideway;
using Seltrac.Guideway.Ma;

namespace Seltrac.Guideway.Tests;

public sealed class MaScanTests
{
    public static IEnumerable<object[]> StraightCases()
    {
        yield return ["UP", GuidewayDirection.Gd0];
        yield return ["UP", GuidewayDirection.Gd1];
        yield return ["DN", GuidewayDirection.Gd0];
        yield return ["DN", GuidewayDirection.Gd1];
    }

    public static IEnumerable<object[]> CrossoverCases()
    {
        yield return ["XO-HK", GuidewayDirection.Gd0];
        yield return ["XO-HK", GuidewayDirection.Gd1];
        yield return ["XO-DIH", GuidewayDirection.Gd0];
        yield return ["XO-DIH", GuidewayDirection.Gd1];
    }

    [Theory]
    [MemberData(nameof(StraightCases))]
    public void Straight_route_runs_through_each_platform_in_the_commanded_gd(string track, GuidewayDirection gd)
    {
        var lowToHigh = track == "UP" ? GuidewayFixture.UpEdges : GuidewayFixture.DnEdges;
        var switches = track == "UP"
            ? new[] { ("SW-HK-UP", SwitchPosition.Normal), ("SW-DIH-UP", SwitchPosition.Normal) }
            : new[] { ("SW-HK-DN", SwitchPosition.Normal), ("SW-DIH-DN", SwitchPosition.Normal) };
        var ordered = gd == GuidewayDirection.Gd0
            ? lowToHigh
            : lowToHigh.Reverse().ToArray();
        var start = GuidewayFixture.Graph.Edges[ordered[0]];
        var offset = gd == GuidewayDirection.Gd0 ? 0 : start.LengthM;
        var train = GuidewayFixture.Pose("T1", start.Id, offset, gd);
        var route = GuidewayFixture.Route("T1", ordered, switches);

        var result = MovementAuthorityScan.Scan(GuidewayFixture.Graph, GuidewayFixture.Request(gd, train, route));

        var end = GuidewayFixture.Graph.Edges[ordered[^1]];
        Assert.Equal(MaEndReason.EndOfLock, result.End.Reason);
        Assert.Equal(gd, result.CommandedGd);
        Assert.Equal(end.Id, result.End.EdgeId);
        GuidewayFixture.Eq(gd == GuidewayDirection.Gd0 ? end.LengthM : 0, result.End.OffsetM);
        GuidewayFixture.Eq(lowToHigh.Sum(id => GuidewayFixture.Graph.Edges[id].LengthM), result.End.DistanceFromFrontM);
        Assert.Contains(result.CivilSegments, segment => segment.EdgeId == lowToHigh[1]);
        Assert.Contains(result.CivilSegments, segment => segment.EdgeId == lowToHigh[4]);
        Assert.All(result.CivilSegments, segment => Assert.Equal(gd, segment.Gd));
        Assert.Equal(EdgeAlignment.Gd0, end.Alignment);
    }

    [Theory]
    [MemberData(nameof(CrossoverCases))]
    public void Crossover_route_keeps_the_commanded_gd(string crossover, GuidewayDirection gd)
    {
        string[] lowToHigh = crossover == "XO-HK"
            ? ["E-UP-HK-PF", "E-UP-HK-THROAT", "E-XO-HK", "E-DN-MID", "E-DN-DIH-PF"]
            : ["E-DN-DIH-PF", "E-DN-DIH-THROAT", "E-XO-DIH", "E-UP-DIH-DEP"];
        var switches = crossover == "XO-HK"
            ? new[] { ("SW-HK-UP", SwitchPosition.Reverse), ("SW-HK-DN", SwitchPosition.Reverse) }
            : new[] { ("SW-DIH-DN", SwitchPosition.Reverse), ("SW-DIH-UP", SwitchPosition.Reverse) };
        var ordered = gd == GuidewayDirection.Gd0
            ? lowToHigh
            : lowToHigh.Reverse().ToArray();
        var start = GuidewayFixture.Graph.Edges[ordered[0]];
        var offset = gd == GuidewayDirection.Gd0 ? 0 : start.LengthM;
        var train = GuidewayFixture.Pose("T1", start.Id, offset, gd);
        var route = GuidewayFixture.Route("T1", ordered, switches);

        var result = MovementAuthorityScan.Scan(GuidewayFixture.Graph, GuidewayFixture.Request(gd, train, route));

        var end = GuidewayFixture.Graph.Edges[ordered[^1]];
        Assert.Equal(MaEndReason.EndOfLock, result.End.Reason);
        Assert.Equal(gd, result.CommandedGd);
        Assert.Equal(end.Id, result.End.EdgeId);
        Assert.Equal(EdgeAlignment.Gd0, end.Alignment);
        GuidewayFixture.Eq(gd == GuidewayDirection.Gd0 ? end.LengthM : 0, result.End.OffsetM);
        GuidewayFixture.Eq(lowToHigh.Sum(id => GuidewayFixture.Graph.Edges[id].LengthM), result.End.DistanceFromFrontM);
        var lateral = Assert.Single(result.CivilSegments, segment => segment.EdgeId.StartsWith("E-XO-", StringComparison.Ordinal));
        Assert.Equal(gd, lateral.Gd);
        GuidewayFixture.Eq(8, lateral.SpeedMps);
        Assert.All(result.CivilSegments, segment => Assert.Equal(gd, segment.Gd));
        Assert.NotEqual(GuidewayFixture.Graph.Edges[ordered[0]].TrackId, end.TrackId);
    }

    [Fact]
    public void Path_that_would_flip_gd_stops_as_direction_reversed()
    {
        var train = GuidewayFixture.Pose("T1", "E-XO-HK", 45, GuidewayDirection.Gd0);
        var route = GuidewayFixture.Route(
            "T1",
            ["E-XO-HK", "E-DN-HK-THROAT"],
            ("SW-HK-DN", SwitchPosition.Reverse));

        var result = MovementAuthorityScan.Scan(
            GuidewayFixture.Graph,
            GuidewayFixture.Request(GuidewayDirection.Gd0, train, route));

        Assert.Equal(MaEndReason.DirectionReversed, result.End.Reason);
        GuidewayFixture.Eq(0, result.End.DistanceFromFrontM);
        Assert.Equal("E-XO-HK", result.End.EdgeId);
        GuidewayFixture.Eq(45, result.End.OffsetM);
    }

    [Fact]
    public void Reverse_not_locked_stops_at_the_hin_keng_up_toe()
    {
        var train = GuidewayFixture.Pose("T1", "E-UP-HK-THROAT", 0, GuidewayDirection.Gd0);
        var route = GuidewayFixture.Route(
            "T1",
            ["E-UP-HK-THROAT", "E-XO-HK"],
            ("SW-HK-UP", SwitchPosition.Normal));

        var result = MovementAuthorityScan.Scan(
            GuidewayFixture.Graph,
            GuidewayFixture.Request(GuidewayDirection.Gd0, train, route));

        Assert.Equal(MaEndReason.SwitchNotSet, result.End.Reason);
        Assert.Equal("E-UP-HK-THROAT", result.End.EdgeId);
        GuidewayFixture.Eq(60, result.End.OffsetM);
        GuidewayFixture.Eq(60, result.End.DistanceFromFrontM);
    }

    [Fact]
    public void Train_ahead_on_the_hin_keng_platform_keeps_the_margin()
    {
        var subject = GuidewayFixture.Pose("T1", "E-UP-HK-APPR", 100, GuidewayDirection.Gd0);
        var ahead = GuidewayFixture.Pose("T9", "E-UP-HK-PF", 80, GuidewayDirection.Gd0, length: 30);
        var route = GuidewayFixture.Route("T1", ["E-UP-HK-APPR", "E-UP-HK-PF", "E-UP-HK-THROAT"]);

        var result = MovementAuthorityScan.Scan(
            GuidewayFixture.Graph,
            GuidewayFixture.Request(GuidewayDirection.Gd0, subject, route, ahead));

        Assert.Equal(MaEndReason.TrainAhead, result.End.Reason);
        GuidewayFixture.Eq(75, result.End.DistanceFromFrontM);
        Assert.Equal("E-UP-HK-PF", result.End.EdgeId);
        GuidewayFixture.Eq(25, result.End.OffsetM);
    }

    [Fact]
    public void Facing_opposite_the_command_stays_at_the_front()
    {
        var train = GuidewayFixture.Pose("T1", "E-UP-HK-PF", 30, GuidewayDirection.Gd1);
        var route = GuidewayFixture.Route("T1", ["E-UP-HK-PF"]);

        var result = MovementAuthorityScan.Scan(
            GuidewayFixture.Graph,
            GuidewayFixture.Request(GuidewayDirection.Gd0, train, route));

        Assert.Equal(MaEndReason.WrongDirection, result.End.Reason);
        GuidewayFixture.Eq(0, result.End.DistanceFromFrontM);
        GuidewayFixture.Eq(30, result.End.OffsetM);
    }

    [Fact]
    public void No_route_stays_at_the_front()
    {
        var subject = GuidewayFixture.Pose("T1", "E-UP-HK-PF", 30, GuidewayDirection.Gd0);
        var other = GuidewayFixture.Pose("T9", "E-DN-HK-PF", 10, GuidewayDirection.Gd0);
        var foreign = GuidewayFixture.Route("T9", ["E-DN-HK-PF"]);
        var request = new MaScanRequest(subject.TrainId, GuidewayDirection.Gd0, [subject, other], [foreign]);

        var result = MovementAuthorityScan.Scan(GuidewayFixture.Graph, request);

        Assert.Equal(MaEndReason.NoRoute, result.End.Reason);
        GuidewayFixture.Eq(0, result.End.DistanceFromFrontM);
    }

    [Fact]
    public void Path_that_leaves_the_sector_stops_on_the_boundary_edge()
    {
        var train = GuidewayFixture.Pose("T1", "E-UP-DIH-DEP", 0, GuidewayDirection.Gd0);
        var route = GuidewayFixture.Route("T1", ["E-UP-DIH-DEP", "E-OUTSIDE"]);

        var result = MovementAuthorityScan.Scan(
            GuidewayFixture.Graph,
            GuidewayFixture.Request(GuidewayDirection.Gd0, train, route));

        Assert.Equal(MaEndReason.SectorBoundary, result.End.Reason);
        Assert.Equal("E-UP-DIH-DEP", result.End.EdgeId);
        GuidewayFixture.Eq(120, result.End.OffsetM);
    }

    [Fact]
    public void Discontinuous_path_stops_at_the_last_connected_edge()
    {
        var train = GuidewayFixture.Pose("T1", "E-UP-HK-APPR", 0, GuidewayDirection.Gd0);
        var route = GuidewayFixture.Route("T1", ["E-UP-HK-APPR", "E-DN-HK-PF"]);

        var result = MovementAuthorityScan.Scan(
            GuidewayFixture.Graph,
            GuidewayFixture.Request(GuidewayDirection.Gd0, train, route));

        Assert.Equal(MaEndReason.PathDiscontinuous, result.End.Reason);
        Assert.Equal("E-UP-HK-APPR", result.End.EdgeId);
        GuidewayFixture.Eq(150, result.End.OffsetM);
    }

    [Fact]
    public void Unknown_switch_in_a_lock_is_rejected()
    {
        var train = GuidewayFixture.Pose("T1", "E-UP-HK-APPR", 0, GuidewayDirection.Gd0);
        var route = GuidewayFixture.Route("T1", ["E-UP-HK-APPR"], ("SW-NOPE", SwitchPosition.Normal));

        var ex = Assert.Throws<ArgumentException>(() =>
            MovementAuthorityScan.Scan(
                GuidewayFixture.Graph,
                GuidewayFixture.Request(GuidewayDirection.Gd0, train, route)));
        Assert.Contains("SW-NOPE", ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Same_inputs_scan_to_the_same_result()
    {
        var train = GuidewayFixture.Pose("T1", "E-UP-HK-PF", 0, GuidewayDirection.Gd0);
        var route = GuidewayFixture.Route(
            "T1",
            ["E-UP-HK-PF", "E-UP-HK-THROAT", "E-XO-HK", "E-DN-MID", "E-DN-DIH-PF"],
            ("SW-HK-UP", SwitchPosition.Reverse),
            ("SW-HK-DN", SwitchPosition.Reverse));
        var request = GuidewayFixture.Request(GuidewayDirection.Gd0, train, route);

        var first = MovementAuthorityScan.Scan(GuidewayFixture.Graph, request);
        var second = MovementAuthorityScan.Scan(GuidewayFixture.Graph, request);

        Assert.Equal(first.End.Reason, second.End.Reason);
        Assert.Equal(first.End.EdgeId, second.End.EdgeId);
        GuidewayFixture.Eq(first.End.OffsetM, second.End.OffsetM);
        GuidewayFixture.Eq(first.End.DistanceFromFrontM, second.End.DistanceFromFrontM);
        Assert.Equal(first.SpeedProfile.Count, second.SpeedProfile.Count);
    }
}
