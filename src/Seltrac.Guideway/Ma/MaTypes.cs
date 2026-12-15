using Seltrac.Guideway;

namespace Seltrac.Guideway.Ma;

public static class MaScanConstants
{
    /// <summary>Sandbox braking rate for the speed profile. Not a claimed train performance.</summary>
    public const double DecelerationMps2 = 1.0;

    /// <summary>Gap kept before the nearest obstructing occupancy, measured along the locked path.</summary>
    public const double TrainAheadMarginM = 25.0;
}

public enum MaEndReason
{
    EndOfLock,
    TrainAhead,
    SwitchNotSet,
    SectorBoundary,
    NoRoute,
    WrongDirection,
    PathDiscontinuous,
    DirectionReversed,
}

public sealed record TrainPose(
    string TrainId,
    string EdgeId,
    double OffsetM,
    GuidewayDirection Facing,
    double LengthM);

public sealed record RouteLock(
    string RouteId,
    string TrainId,
    IReadOnlyList<string> EdgeIds,
    IReadOnlyDictionary<string, SwitchPosition> SwitchPositions);

public sealed record MaScanRequest(
    string SubjectTrainId,
    GuidewayDirection CommandedGd,
    IReadOnlyList<TrainPose> Trains,
    IReadOnlyList<RouteLock> RouteLocks);

public sealed record MaEnd(
    string EdgeId,
    double OffsetM,
    MaEndReason Reason,
    double DistanceFromFrontM);

public sealed record CivilSegment(
    double StartDistanceM,
    double EndDistanceM,
    double SpeedMps,
    string EdgeId,
    GuidewayDirection Gd);

public sealed record SpeedPoint(double DistanceFromFrontM, double SpeedMps);

public sealed record MaScanResult(
    string TrainId,
    GuidewayDirection CommandedGd,
    MaEnd End,
    double DecelerationMps2,
    IReadOnlyList<CivilSegment> CivilSegments,
    IReadOnlyList<SpeedPoint> SpeedProfile)
{
    /// <summary>
    /// Permitted speed at <paramref name="distanceFromFrontM"/> along the authority.
    /// Samples in <see cref="SpeedProfile"/> use this value; between samples the limit is
    /// the braking curve under the active civil cap, not a straight line.
    /// </summary>
    public double PermittedSpeedMps(double distanceFromFrontM)
    {
        if (!double.IsFinite(distanceFromFrontM)
            || distanceFromFrontM < 0
            || distanceFromFrontM > End.DistanceFromFrontM)
        {
            throw new ArgumentOutOfRangeException(nameof(distanceFromFrontM));
        }

        if (End.DistanceFromFrontM <= 0 || distanceFromFrontM >= End.DistanceFromFrontM)
        {
            return 0;
        }

        var remaining = End.DistanceFromFrontM - distanceFromFrontM;
        var brake = Math.Sqrt(2d * DecelerationMps2 * remaining);
        return Math.Min(CivilCap(distanceFromFrontM), brake);
    }

    private double CivilCap(double distanceFromFrontM)
    {
        foreach (var segment in CivilSegments)
        {
            if (distanceFromFrontM >= segment.StartDistanceM && distanceFromFrontM < segment.EndDistanceM)
            {
                return segment.SpeedMps;
            }
        }

        throw new InvalidOperationException("Distance is not covered by a civil segment.");
    }
}
