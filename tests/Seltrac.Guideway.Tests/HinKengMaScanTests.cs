using Seltrac.Guideway;
using Seltrac.Guideway.Ma;

namespace Seltrac.Guideway.Tests;

public sealed class HinKengMaScanTests
{
    [Fact]
    public void Straight_up_route_ends_at_the_east_boundary()
    {
        var train = HinKeng.Pose("T1", "E-UP-WEST", 50, EdgeSense.With);
        var route = HinKeng.Route(
            "T1",
            [HinKeng.With("E-UP-WEST"), HinKeng.With("E-UP-PF"), HinKeng.With("E-UP-THROAT"), HinKeng.With("E-UP-EAST")],
            ("SW-E-UP", SwitchPosition.Normal));

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(train, route));

        Assert.Equal(MaEndReason.EndOfLock, result.End.Reason);
        Assert.Equal("E-UP-EAST", result.End.EdgeId);
        Assert.Equal(120, result.End.OffsetM);
        Assert.Equal(490, result.End.DistanceFromFrontM);
        Assert.Equal(22, result.PermittedSpeedMps(0));
        Assert.Equal(0, result.PermittedSpeedMps(490));
        Assert.Equal(Math.Sqrt(2), result.PermittedSpeedMps(489));
        Assert.Equal(18, result.CivilSegments.Single(s => s.EdgeId == "E-UP-PF").SpeedMps);
        Assert.DoesNotContain(result.CivilSegments, s => s.EdgeId == "E-XO");
        AssertProfileSamples(result);
    }

    [Fact]
    public void Straight_down_route_ends_at_the_west_boundary()
    {
        var train = HinKeng.Pose("T2", "E-DN-EAST", 0, EdgeSense.With);
        var route = HinKeng.Route(
            "T2",
            [HinKeng.With("E-DN-EAST"), HinKeng.With("E-DN-THROAT"), HinKeng.With("E-DN-PF"), HinKeng.With("E-DN-WEST")],
            ("SW-E-DN", SwitchPosition.Normal));

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(train, route));

        Assert.Equal(MaEndReason.EndOfLock, result.End.Reason);
        Assert.Equal("E-DN-WEST", result.End.EdgeId);
        Assert.Equal(150, result.End.OffsetM);
        Assert.Equal(540, result.End.DistanceFromFrontM);
    }

    [Fact]
    public void Crossover_turnback_caps_the_diverging_speed()
    {
        var train = HinKeng.Pose("T3", "E-UP-THROAT", 0, EdgeSense.With, length: 20);
        var route = HinKeng.Route(
            "T3",
            [HinKeng.With("E-UP-THROAT"), HinKeng.With("E-XO"), HinKeng.With("E-DN-THROAT"), HinKeng.With("E-DN-PF")],
            ("SW-E-UP", SwitchPosition.Reverse),
            ("SW-E-DN", SwitchPosition.Reverse));

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(train, route));

        Assert.Equal(MaEndReason.EndOfLock, result.End.Reason);
        Assert.Equal("E-DN-PF", result.End.EdgeId);
        Assert.Equal(210, result.End.OffsetM);
        Assert.Equal(375, result.End.DistanceFromFrontM);

        var crossover = result.CivilSegments.Single(s => s.EdgeId == "E-XO");
        Assert.Equal(60, crossover.StartDistanceM);
        Assert.Equal(105, crossover.EndDistanceM);
        Assert.Equal(8, crossover.SpeedMps);
        Assert.True(HinKeng.Graph.Edges["E-XO"].NominalSpeedMps > crossover.SpeedMps);
        Assert.Equal(8, result.PermittedSpeedMps(60));
        Assert.Equal(18, result.PermittedSpeedMps(0));
    }

    [Fact]
    public void Reverse_not_locked_stops_at_the_up_toe()
    {
        var train = HinKeng.Pose("T1", "E-UP-THROAT", 0, EdgeSense.With);
        var route = HinKeng.Route(
            "T1",
            [HinKeng.With("E-UP-THROAT"), HinKeng.With("E-XO")],
            ("SW-E-UP", SwitchPosition.Normal));

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(train, route));

        Assert.Equal(MaEndReason.SwitchNotSet, result.End.Reason);
        Assert.Equal("E-UP-THROAT", result.End.EdgeId);
        Assert.Equal(60, result.End.OffsetM);
        Assert.Equal(60, result.End.DistanceFromFrontM);
        Assert.DoesNotContain(result.CivilSegments, s => s.EdgeId == "E-XO");
    }

    [Fact]
    public void Omitted_switch_position_stops_at_the_toe()
    {
        var train = HinKeng.Pose("T1", "E-UP-THROAT", 0, EdgeSense.With);
        var route = HinKeng.Route("T1", [HinKeng.With("E-UP-THROAT"), HinKeng.With("E-XO")]);

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(train, route));

        Assert.Equal(MaEndReason.SwitchNotSet, result.End.Reason);
        Assert.Equal(60, result.End.DistanceFromFrontM);
        Assert.Equal(0, result.PermittedSpeedMps(60));
    }

    [Fact]
    public void Train_ahead_on_the_platform_keeps_the_margin()
    {
        var subject = HinKeng.Pose("T1", "E-UP-WEST", 100, EdgeSense.With);
        var ahead = HinKeng.Pose("T9", "E-UP-PF", 80, EdgeSense.With, length: 30);
        var route = HinKeng.Route(
            "T1",
            [HinKeng.With("E-UP-WEST"), HinKeng.With("E-UP-PF"), HinKeng.With("E-UP-THROAT"), HinKeng.With("E-UP-EAST")],
            ("SW-E-UP", SwitchPosition.Normal));

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(subject, route, ahead));

        Assert.Equal(MaEndReason.TrainAhead, result.End.Reason);
        Assert.Equal(75, result.End.DistanceFromFrontM);
        Assert.Equal("E-UP-PF", result.End.EdgeId);
        Assert.Equal(25, result.End.OffsetM);
        Assert.Equal(0, result.PermittedSpeedMps(75));
    }

    [Fact]
    public void Train_inside_the_margin_yields_a_zero_length_authority()
    {
        var subject = HinKeng.Pose("T1", "E-UP-WEST", 140, EdgeSense.With);
        var ahead = HinKeng.Pose("T9", "E-UP-PF", 10, EdgeSense.With, length: 10);
        var route = HinKeng.Route(
            "T1",
            [HinKeng.With("E-UP-WEST"), HinKeng.With("E-UP-PF")],
            ("SW-E-UP", SwitchPosition.Normal));

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(subject, route, ahead));

        Assert.Equal(MaEndReason.TrainAhead, result.End.Reason);
        Assert.Equal(0, result.End.DistanceFromFrontM);
        Assert.Equal("E-UP-WEST", result.End.EdgeId);
        Assert.Equal(140, result.End.OffsetM);
        Assert.Equal(0, result.PermittedSpeedMps(0));
        Assert.Empty(result.CivilSegments);
    }

    [Fact]
    public void Down_line_train_does_not_shorten_an_up_route()
    {
        var subject = HinKeng.Pose("T1", "E-UP-WEST", 50, EdgeSense.With);
        var other = HinKeng.Pose("T9", "E-DN-PF", 40, EdgeSense.With);
        var route = HinKeng.Route(
            "T1",
            [HinKeng.With("E-UP-WEST"), HinKeng.With("E-UP-PF"), HinKeng.With("E-UP-THROAT"), HinKeng.With("E-UP-EAST")],
            ("SW-E-UP", SwitchPosition.Normal));

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(subject, route, other));

        Assert.Equal(MaEndReason.EndOfLock, result.End.Reason);
        Assert.Equal(490, result.End.DistanceFromFrontM);
    }

    [Fact]
    public void Opposing_train_on_the_platform_shortens_the_authority()
    {
        var subject = HinKeng.Pose("T1", "E-UP-PF", 20, EdgeSense.With);
        var opposing = HinKeng.Pose("T9", "E-UP-PF", 100, EdgeSense.Against, length: 20);
        var route = HinKeng.Route(
            "T1",
            [HinKeng.With("E-UP-PF"), HinKeng.With("E-UP-THROAT"), HinKeng.With("E-UP-EAST")],
            ("SW-E-UP", SwitchPosition.Normal));

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(subject, route, opposing));

        Assert.Equal(MaEndReason.TrainAhead, result.End.Reason);
        Assert.Equal(55, result.End.DistanceFromFrontM);
        Assert.Equal("E-UP-PF", result.End.EdgeId);
        Assert.Equal(75, result.End.OffsetM);
    }

    [Fact]
    public void Train_already_passed_does_not_shorten_the_authority()
    {
        var subject = HinKeng.Pose("T1", "E-UP-PF", 150, EdgeSense.With);
        var behind = HinKeng.Pose("T9", "E-UP-PF", 40, EdgeSense.Against, length: 20);
        var route = HinKeng.Route("T1", [HinKeng.With("E-UP-PF")]);

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(subject, route, behind));

        Assert.Equal(MaEndReason.EndOfLock, result.End.Reason);
        Assert.Equal(60, result.End.DistanceFromFrontM);
        Assert.Equal(210, result.End.OffsetM);
    }

    [Fact]
    public void Wrong_road_back_along_the_up_line_reaches_the_platform_entry()
    {
        var train = HinKeng.Pose("T1", "E-UP-EAST", 120, EdgeSense.Against);
        var route = HinKeng.Route(
            "T1",
            [HinKeng.Against("E-UP-EAST"), HinKeng.Against("E-UP-THROAT"), HinKeng.Against("E-UP-PF")],
            ("SW-E-UP", SwitchPosition.Normal));

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(train, route));

        Assert.Equal(MaEndReason.EndOfLock, result.End.Reason);
        Assert.Equal("E-UP-PF", result.End.EdgeId);
        Assert.Equal(0, result.End.OffsetM);
        Assert.Equal(390, result.End.DistanceFromFrontM);
    }

    [Fact]
    public void No_route_stays_at_the_front()
    {
        var subject = HinKeng.Pose("T1", "E-UP-PF", 30, EdgeSense.With);
        var other = HinKeng.Pose("T9", "E-DN-PF", 10, EdgeSense.With);
        var foreign = HinKeng.Route("T9", [HinKeng.With("E-DN-PF")], ("SW-E-DN", SwitchPosition.Normal));
        var request = new MaScanRequest(subject.TrainId, [subject, other], [foreign]);

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, request);

        Assert.Equal(MaEndReason.NoRoute, result.End.Reason);
        Assert.Equal(0, result.End.DistanceFromFrontM);
        Assert.Equal("E-UP-PF", result.End.EdgeId);
        Assert.Equal(30, result.End.OffsetM);
        Assert.Equal(0, Assert.Single(result.SpeedProfile).SpeedMps);
    }

    [Fact]
    public void Wrong_direction_stays_at_the_front()
    {
        var train = HinKeng.Pose("T1", "E-UP-PF", 30, EdgeSense.With);
        var route = HinKeng.Route("T1", [HinKeng.Against("E-UP-PF")]);

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(train, route));

        Assert.Equal(MaEndReason.WrongDirection, result.End.Reason);
        Assert.Equal(0, result.End.DistanceFromFrontM);
        Assert.Equal(30, result.End.OffsetM);
    }

    [Fact]
    public void Path_that_leaves_the_sector_stops_on_the_boundary_edge()
    {
        var train = HinKeng.Pose("T1", "E-UP-EAST", 0, EdgeSense.With);
        var route = HinKeng.Route("T1", [HinKeng.With("E-UP-EAST"), HinKeng.With("E-OUTSIDE")]);

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(train, route));

        Assert.Equal(MaEndReason.SectorBoundary, result.End.Reason);
        Assert.Equal("E-UP-EAST", result.End.EdgeId);
        Assert.Equal(120, result.End.OffsetM);
        Assert.Equal(120, result.End.DistanceFromFrontM);
    }

    [Fact]
    public void Discontinuous_path_stops_at_the_last_connected_edge()
    {
        var train = HinKeng.Pose("T1", "E-UP-WEST", 0, EdgeSense.With);
        var route = HinKeng.Route("T1", [HinKeng.With("E-UP-WEST"), HinKeng.With("E-DN-PF")]);

        var result = MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(train, route));

        Assert.Equal(MaEndReason.PathDiscontinuous, result.End.Reason);
        Assert.Equal("E-UP-WEST", result.End.EdgeId);
        Assert.Equal(150, result.End.OffsetM);
        Assert.Equal(150, result.End.DistanceFromFrontM);
    }

    [Fact]
    public void Unknown_switch_in_a_lock_is_rejected()
    {
        var train = HinKeng.Pose("T1", "E-UP-WEST", 0, EdgeSense.With);
        var route = HinKeng.Route("T1", [HinKeng.With("E-UP-WEST")], ("SW-NOPE", SwitchPosition.Normal));

        var ex = Assert.Throws<ArgumentException>(() =>
            MovementAuthorityScan.Scan(HinKeng.Graph, HinKeng.Request(train, route)));
        Assert.Contains("SW-NOPE", ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Same_inputs_scan_to_the_same_result()
    {
        var train = HinKeng.Pose("T1", "E-UP-WEST", 50, EdgeSense.With);
        var ahead = HinKeng.Pose("T9", "E-UP-PF", 80, EdgeSense.With, length: 30);
        var route = HinKeng.Route(
            "T1",
            [HinKeng.With("E-UP-WEST"), HinKeng.With("E-UP-PF"), HinKeng.With("E-UP-THROAT"), HinKeng.With("E-UP-EAST")],
            ("SW-E-UP", SwitchPosition.Normal));
        var request = HinKeng.Request(train, route, ahead);

        var first = MovementAuthorityScan.Scan(HinKeng.Graph, request);
        var second = MovementAuthorityScan.Scan(HinKeng.Graph, request);

        Assert.Equal(first.End.Reason, second.End.Reason);
        Assert.Equal(first.End.EdgeId, second.End.EdgeId);
        Assert.Equal(first.End.OffsetM, second.End.OffsetM);
        Assert.Equal(first.End.DistanceFromFrontM, second.End.DistanceFromFrontM);
        Assert.Equal(first.SpeedProfile.Count, second.SpeedProfile.Count);
        for (var i = 0; i < first.SpeedProfile.Count; i++)
        {
            Assert.Equal(first.SpeedProfile[i].DistanceFromFrontM, second.SpeedProfile[i].DistanceFromFrontM);
            Assert.Equal(first.SpeedProfile[i].SpeedMps, second.SpeedProfile[i].SpeedMps);
        }
    }

    private static void AssertProfileSamples(MaScanResult result)
    {
        Assert.Equal(result.End.DistanceFromFrontM, result.SpeedProfile[^1].DistanceFromFrontM);
        Assert.Equal(0, result.SpeedProfile[^1].SpeedMps);
        for (var i = 0; i < result.SpeedProfile.Count - 1; i++)
        {
            var point = result.SpeedProfile[i];
            Assert.Equal(result.PermittedSpeedMps(point.DistanceFromFrontM), point.SpeedMps);
        }
    }
}
