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

    public static IEnumerable<object[]> ScissorRoutes()
    {
        yield return new object[]
        {
            "XO-HK",
            GuidewayDirection.Gd0,
            new[] { "E-UP-HK-PF", "E-UP-HK-THROAT", "E-XO-HK-GD0", "E-DN-MID", "E-DN-DIH-PF" },
        };
        yield return new object[]
        {
            "XO-HK",
            GuidewayDirection.Gd1,
            new[] { "E-DN-DIH-PF", "E-DN-MID", "E-XO-HK-GD1", "E-UP-HK-THROAT", "E-UP-HK-PF" },
        };
        yield return new object[]
        {
            "XO-DIH",
            GuidewayDirection.Gd0,
            new[] { "E-DN-DIH-PF", "E-DN-DIH-THROAT", "E-XO-DIH-GD0", "E-UP-DIH-DEP" },
        };
        yield return new object[]
        {
            "XO-DIH",
            GuidewayDirection.Gd1,
            new[] { "E-UP-DIH-DEP", "E-XO-DIH-GD1", "E-DN-DIH-THROAT", "E-DN-DIH-PF" },
        };
    }

    public static IEnumerable<object[]> UTurnRoutes()
    {
        yield return new object[]
        {
            GuidewayDirection.Gd0,
            "E-UP-HK-THROAT",
            0d,
            new[] { "E-UP-HK-THROAT", "E-XO-HK-GD0", "E-DN-HK-THROAT" },
            "HK",
            "E-XO-HK-GD0",
            45d,
            105d,
            "E-DN-HK-THROAT",
        };
        yield return new object[]
        {
            GuidewayDirection.Gd1,
            "E-DN-MID",
            200d,
            new[] { "E-DN-MID", "E-XO-HK-GD1", "E-UP-MID" },
            "HK",
            "E-XO-HK-GD1",
            45d,
            245d,
            "E-UP-MID",
        };
        yield return new object[]
        {
            GuidewayDirection.Gd0,
            "E-DN-DIH-THROAT",
            0d,
            new[] { "E-DN-DIH-THROAT", "E-XO-DIH-GD0", "E-UP-DIH-THROAT" },
            "DIH",
            "E-XO-DIH-GD0",
            45d,
            105d,
            "E-UP-DIH-THROAT",
        };
        yield return new object[]
        {
            GuidewayDirection.Gd1,
            "E-UP-DIH-DEP",
            120d,
            new[] { "E-UP-DIH-DEP", "E-XO-DIH-GD1", "E-DN-DIH-DEP" },
            "DIH",
            "E-XO-DIH-GD1",
            45d,
            165d,
            "E-DN-DIH-DEP",
        };
    }

    [Theory]
    [MemberData(nameof(ScissorRoutes))]
    public void Scissor_route_keeps_the_commanded_gd(string crossover, GuidewayDirection gd, string[] ordered)
    {
        var switches = crossover == "XO-HK"
            ? new[] { ("SW-HK-UP", SwitchPosition.Reverse), ("SW-HK-DN", SwitchPosition.Reverse) }
            : new[] { ("SW-DIH-DN", SwitchPosition.Reverse), ("SW-DIH-UP", SwitchPosition.Reverse) };
        var start = GuidewayFixture.Graph.Edges[ordered[0]];
        var offset = gd == GuidewayDirection.Gd0 ? 0 : start.LengthM;
        var train = GuidewayFixture.Pose("T1", start.Id, offset, gd);
        var route = GuidewayFixture.Route("T1", ordered, switches);

        var result = MovementAuthorityScan.Scan(GuidewayFixture.Graph, GuidewayFixture.Request(gd, train, route));

        var end = GuidewayFixture.Graph.Edges[ordered[^1]];
        var crossingId = ordered.Single(id => id.StartsWith("E-XO-", StringComparison.Ordinal));
        var crossing = GuidewayFixture.Graph.Edges[crossingId];
        Assert.Equal(MaEndReason.EndOfLock, result.End.Reason);
        Assert.Equal(gd, result.CommandedGd);
        Assert.Equal(end.Id, result.End.EdgeId);
        Assert.Equal(EdgeRole.Running, end.Role);
        Assert.Equal(EdgeAlignment.Gd0, end.Alignment);
        GuidewayFixture.Eq(gd == GuidewayDirection.Gd0 ? end.LengthM : 0, result.End.OffsetM);
        GuidewayFixture.Eq(ordered.Sum(id => GuidewayFixture.Graph.Edges[id].LengthM), result.End.DistanceFromFrontM);
        var granted = Assert.Single(result.CivilSegments, segment => segment.EdgeId == crossingId);
        Assert.Equal(gd, granted.Gd);
        Assert.Equal(EdgeRole.Crossing, crossing.Role);
        Assert.Equal(gd == GuidewayDirection.Gd0 ? EdgeAlignment.Gd0 : EdgeAlignment.Gd1, crossing.Alignment);
        GuidewayFixture.Eq(8, granted.SpeedMps);
        Assert.All(result.CivilSegments, segment => Assert.Equal(gd, segment.Gd));
        Assert.NotEqual(start.TrackId, end.TrackId);
    }

    [Theory]
    [MemberData(nameof(UTurnRoutes))]
    public void U_turn_through_a_scissor_is_not_a_valid_route(
        GuidewayDirection gd,
        string startEdge,
        double startOffset,
        string[] path,
        string station,
        string crossingId,
        double endOffset,
        double distance,
        string flippedEdge)
    {
        var switches = station == "HK"
            ? new[] { ("SW-HK-UP", SwitchPosition.Reverse), ("SW-HK-DN", SwitchPosition.Reverse) }
            : new[] { ("SW-DIH-DN", SwitchPosition.Reverse), ("SW-DIH-UP", SwitchPosition.Reverse) };
        var train = GuidewayFixture.Pose("T1", startEdge, startOffset, gd);
        var route = GuidewayFixture.Route("T1", path, switches);

        var result = MovementAuthorityScan.Scan(
            GuidewayFixture.Graph,
            GuidewayFixture.Request(gd, train, route));

        Assert.Equal(MaEndReason.DirectionReversed, result.End.Reason);
        Assert.NotEqual(MaEndReason.EndOfLock, result.End.Reason);
        Assert.Equal(crossingId, result.End.EdgeId);
        GuidewayFixture.Eq(endOffset, result.End.OffsetM);
        GuidewayFixture.Eq(distance, result.End.DistanceFromFrontM);
        Assert.Contains(result.CivilSegments, segment => segment.EdgeId == crossingId);
        Assert.DoesNotContain(result.CivilSegments, segment => segment.EdgeId == flippedEdge);
        Assert.All(result.CivilSegments, segment => Assert.Equal(gd, segment.Gd));
    }

    [Theory]
    [InlineData(GuidewayDirection.Gd0, "E-UP-HK-THROAT", 0d, "E-XO-HK-GD1", 60d, 60d)]
    [InlineData(GuidewayDirection.Gd1, "E-DN-MID", 200d, "E-XO-HK-GD0", 0d, 200d)]
    [InlineData(GuidewayDirection.Gd0, "E-DN-DIH-THROAT", 0d, "E-XO-DIH-GD1", 60d, 60d)]
    [InlineData(GuidewayDirection.Gd1, "E-UP-DIH-DEP", 120d, "E-XO-DIH-GD0", 0d, 120d)]
    public void Opposite_scissor_edge_is_not_a_valid_route(
        GuidewayDirection gd,
        string startEdge,
        double startOffset,
        string oppositeEdge,
        double endOffset,
        double distance)
    {
        var switches = oppositeEdge.Contains("-HK-", StringComparison.Ordinal)
            ? new[] { ("SW-HK-UP", SwitchPosition.Reverse), ("SW-HK-DN", SwitchPosition.Reverse) }
            : new[] { ("SW-DIH-DN", SwitchPosition.Reverse), ("SW-DIH-UP", SwitchPosition.Reverse) };
        var train = GuidewayFixture.Pose("T1", startEdge, startOffset, gd);
        var route = GuidewayFixture.Route("T1", [startEdge, oppositeEdge], switches);

        var result = MovementAuthorityScan.Scan(
            GuidewayFixture.Graph,
            GuidewayFixture.Request(gd, train, route));

        Assert.Equal(MaEndReason.DirectionReversed, result.End.Reason);
        Assert.NotEqual(MaEndReason.EndOfLock, result.End.Reason);
        Assert.Equal(startEdge, result.End.EdgeId);
        GuidewayFixture.Eq(endOffset, result.End.OffsetM);
        GuidewayFixture.Eq(distance, result.End.DistanceFromFrontM);
        Assert.DoesNotContain(result.CivilSegments, segment => segment.EdgeId == oppositeEdge);
        Assert.All(result.CivilSegments, segment => Assert.Equal(gd, segment.Gd));
    }

    [Fact]
    public void Reverse_not_locked_stops_at_the_hin_keng_up_toe()
    {
        var train = GuidewayFixture.Pose("T1", "E-UP-HK-THROAT", 0, GuidewayDirection.Gd0);
        var route = GuidewayFixture.Route(
            "T1",
            ["E-UP-HK-THROAT", "E-XO-HK-GD0"],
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
            ["E-UP-HK-PF", "E-UP-HK-THROAT", "E-XO-HK-GD0", "E-DN-MID", "E-DN-DIH-PF"],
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
