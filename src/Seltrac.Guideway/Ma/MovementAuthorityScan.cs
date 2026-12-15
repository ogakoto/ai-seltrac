using Seltrac.Guideway;

namespace Seltrac.Guideway.Ma;

/// <summary>
/// Deterministic movement-authority scan in one commanded GD.
/// A crossover may change tracks. It may not reverse the commanded GD.
/// </summary>
public static class MovementAuthorityScan
{
    public static MaScanResult Scan(GuidewayGraph guideway, MaScanRequest request)
    {
        ArgumentNullException.ThrowIfNull(guideway);
        ArgumentNullException.ThrowIfNull(request);
        var train = RequireSubject(guideway, request);
        if (train.Facing != request.CommandedGd)
        {
            return StopAtFront(train, request.CommandedGd, MaEndReason.WrongDirection);
        }

        var locks = new List<RouteLock>();
        foreach (var route in request.RouteLocks)
        {
            if (route.TrainId == train.TrainId)
            {
                locks.Add(route);
            }
        }

        if (locks.Count > 1)
        {
            throw new InvalidOperationException($"Multiple route locks for train {train.TrainId}.");
        }

        if (locks.Count == 0 || locks[0].EdgeIds.Count == 0)
        {
            return StopAtFront(train, request.CommandedGd, MaEndReason.NoRoute);
        }

        var routeLock = locks[0];
        var index = FindStep(routeLock, train);
        if (index < 0)
        {
            return StopAtFront(train, request.CommandedGd, MaEndReason.NoRoute);
        }

        var sector = guideway.SectorOwning(train.EdgeId);
        var built = BuildSpans(guideway, sector, routeLock, train, index, request.CommandedGd);
        var limit = 0d;
        foreach (var span in built.Spans)
        {
            limit += span.Length;
        }

        var reason = built.Reason;
        var obstruction = NearestObstruction(request, train, built.Spans);
        if (obstruction is double hit)
        {
            var stopped = hit - MaScanConstants.TrainAheadMarginM;
            if (stopped < 0)
            {
                stopped = 0;
            }

            if (stopped < limit)
            {
                limit = stopped;
                reason = MaEndReason.TrainAhead;
            }
        }

        return Finish(train, request.CommandedGd, built.Spans, limit, reason);
    }

    private static TrainPose RequireSubject(GuidewayGraph guideway, MaScanRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.SubjectTrainId))
        {
            throw new ArgumentException("Subject train id is required.", nameof(request));
        }

        if (request.CommandedGd is not (GuidewayDirection.Gd0 or GuidewayDirection.Gd1))
        {
            throw new ArgumentException("Commanded GD must be GD0 or GD1.", nameof(request));
        }

        ArgumentNullException.ThrowIfNull(request.Trains);
        ArgumentNullException.ThrowIfNull(request.RouteLocks);

        var seen = new HashSet<string>(StringComparer.Ordinal);
        TrainPose? subject = null;
        foreach (var train in request.Trains)
        {
            ArgumentNullException.ThrowIfNull(train);
            if (string.IsNullOrWhiteSpace(train.TrainId))
            {
                throw new ArgumentException("Every train needs an id.", nameof(request));
            }

            if (!seen.Add(train.TrainId))
            {
                throw new ArgumentException($"Duplicate train id {train.TrainId}.", nameof(request));
            }

            ValidatePose(guideway, train);
            if (train.TrainId == request.SubjectTrainId)
            {
                subject = train;
            }
        }

        if (subject is null)
        {
            throw new ArgumentException($"Subject train {request.SubjectTrainId} is not in the train set.", nameof(request));
        }

        var subjectLocks = 0;
        foreach (var route in request.RouteLocks)
        {
            ArgumentNullException.ThrowIfNull(route);
            if (string.IsNullOrWhiteSpace(route.RouteId) || string.IsNullOrWhiteSpace(route.TrainId))
            {
                throw new ArgumentException("Every route lock needs a route id and a train id.", nameof(request));
            }

            ArgumentNullException.ThrowIfNull(route.EdgeIds);
            ArgumentNullException.ThrowIfNull(route.SwitchPositions);
            foreach (var edgeId in route.EdgeIds)
            {
                if (string.IsNullOrWhiteSpace(edgeId))
                {
                    throw new ArgumentException($"Route {route.RouteId} has an empty path step.", nameof(request));
                }
            }

            foreach (var switchId in route.SwitchPositions.Keys)
            {
                if (!guideway.Switches.ContainsKey(switchId))
                {
                    throw new ArgumentException($"Route {route.RouteId} names unknown switch {switchId}.", nameof(request));
                }
            }

            if (route.TrainId == subject.TrainId)
            {
                subjectLocks++;
            }
        }

        if (subjectLocks > 1)
        {
            throw new InvalidOperationException($"Multiple route locks for train {subject.TrainId}.");
        }

        return subject;
    }

    private static void ValidatePose(GuidewayGraph guideway, TrainPose train)
    {
        if (!guideway.Edges.TryGetValue(train.EdgeId, out var edge))
        {
            throw new ArgumentException($"Train {train.TrainId} is on unknown edge {train.EdgeId}.");
        }

        if (!double.IsFinite(train.OffsetM) || train.OffsetM < 0 || train.OffsetM > edge.LengthM)
        {
            throw new ArgumentException($"Train {train.TrainId} offset is outside {train.EdgeId}.");
        }

        if (!double.IsFinite(train.LengthM) || train.LengthM <= 0)
        {
            throw new ArgumentException($"Train {train.TrainId} length must be positive.");
        }

        if (train.Facing is not (GuidewayDirection.Gd0 or GuidewayDirection.Gd1))
        {
            throw new ArgumentException($"Train {train.TrainId} has an invalid facing.");
        }
    }

    private static int FindStep(RouteLock route, TrainPose train)
    {
        for (var i = 0; i < route.EdgeIds.Count; i++)
        {
            if (string.Equals(route.EdgeIds[i], train.EdgeId, StringComparison.Ordinal))
            {
                return i;
            }
        }

        return -1;
    }

    private static SpanBuild BuildSpans(
        GuidewayGraph guideway,
        Sector sector,
        RouteLock route,
        TrainPose train,
        int startIndex,
        GuidewayDirection gd)
    {
        var spans = new List<ForwardSpan>();
        var reason = MaEndReason.EndOfLock;
        Edge? previous = null;
        var previousSense = EdgeSense.With;

        for (var i = startIndex; i < route.EdgeIds.Count; i++)
        {
            var edgeId = route.EdgeIds[i];
            if (!guideway.Edges.TryGetValue(edgeId, out var edge) || !guideway.SectorOwns(sector.Id, edgeId))
            {
                reason = MaEndReason.SectorBoundary;
                break;
            }

            if (!TrySense(edge, gd, previous, previousSense, out var sense, out var senseFailure))
            {
                reason = senseFailure;
                break;
            }

            if (previous is not null)
            {
                var toeId = ExitNode(previous, previousSense);
                var sw = guideway.SwitchAtToe(toeId);
                if (sw is not null)
                {
                    var allowed = route.SwitchPositions.TryGetValue(sw.Id, out var position)
                        && sw.Connects(previous.Id, edge.Id, position, gd);
                    if (!allowed)
                    {
                        reason = MaEndReason.SwitchNotSet;
                        break;
                    }
                }
            }

            var entry = previous is null
                ? train.OffsetM
                : sense == EdgeSense.With ? 0d : edge.LengthM;
            var exit = sense == EdgeSense.With ? edge.LengthM : 0d;
            var travel = sense == EdgeSense.With ? exit - entry : entry - exit;
            if (travel < 0)
            {
                throw new InvalidOperationException($"Route {route.RouteId} travels against {edge.Id}.");
            }

            if (travel > 0)
            {
                spans.Add(new ForwardSpan(edge, sense, entry, exit, travel, CivilSpeed(guideway, route, edge), gd));
            }

            previous = edge;
            previousSense = sense;
        }

        return new SpanBuild(spans, reason);
    }

    private static bool TrySense(
        Edge edge,
        GuidewayDirection gd,
        Edge? previous,
        EdgeSense previousSense,
        out EdgeSense sense,
        out MaEndReason failure)
    {
        if (edge.Role == EdgeRole.Crossing)
        {
            return TryCrossingSense(edge, gd, previous, previousSense, out sense, out failure);
        }

        sense = gd == GuidewayDirection.Gd0 ? EdgeSense.With : EdgeSense.Against;
        if (previous is null || Meets(previous, previousSense, edge, sense))
        {
            failure = default;
            return true;
        }

        var flipped = sense == EdgeSense.With ? EdgeSense.Against : EdgeSense.With;
        failure = Meets(previous, previousSense, edge, flipped)
            ? MaEndReason.DirectionReversed
            : MaEndReason.PathDiscontinuous;
        return false;
    }

    private static bool TryCrossingSense(
        Edge edge,
        GuidewayDirection gd,
        Edge? previous,
        EdgeSense previousSense,
        out EdgeSense sense,
        out MaEndReason failure)
    {
        var designed = edge.Alignment == EdgeAlignment.Gd0
            ? GuidewayDirection.Gd0
            : GuidewayDirection.Gd1;
        if (gd != designed)
        {
            sense = default;
            failure = MaEndReason.DirectionReversed;
            return false;
        }

        sense = EdgeSense.With;
        if (previous is null || Meets(previous, previousSense, edge, sense))
        {
            failure = default;
            return true;
        }

        failure = Meets(previous, previousSense, edge, EdgeSense.Against)
            ? MaEndReason.DirectionReversed
            : MaEndReason.PathDiscontinuous;
        return false;
    }

    private static double CivilSpeed(GuidewayGraph guideway, RouteLock route, Edge edge)
    {
        var speed = edge.NominalSpeedMps;
        foreach (var sw in guideway.Switches.Values)
        {
            if (sw.Gd0ReverseEdgeId != edge.Id && sw.Gd1ReverseEdgeId != edge.Id)
            {
                continue;
            }

            if (route.SwitchPositions.TryGetValue(sw.Id, out var position) && position == SwitchPosition.Reverse)
            {
                speed = Math.Min(speed, sw.DivergingSpeedMps);
            }
        }

        return speed;
    }

    private static double? NearestObstruction(MaScanRequest request, TrainPose subject, List<ForwardSpan> spans)
    {
        double? best = null;
        var travelled = 0d;
        for (var i = 0; i < spans.Count; i++)
        {
            var span = spans[i];
            foreach (var other in request.Trains)
            {
                if (other.TrainId == subject.TrainId || other.EdgeId != span.Edge.Id)
                {
                    continue;
                }

                var (lo, hi) = Occupancy(other, span.Edge);
                var ahead = DistanceAlongSpan(span, includeStart: i > 0, lo, hi);
                if (ahead is null)
                {
                    continue;
                }

                var routeDistance = travelled + ahead.Value;
                if (best is null || routeDistance < best.Value)
                {
                    best = routeDistance;
                }
            }

            travelled += span.Length;
        }

        return best;
    }

    private static (double Lo, double Hi) Occupancy(TrainPose train, Edge edge)
    {
        if (FrontTowardTo(train, edge))
        {
            return (Math.Max(0d, train.OffsetM - train.LengthM), train.OffsetM);
        }

        return (train.OffsetM, Math.Min(edge.LengthM, train.OffsetM + train.LengthM));
    }

    private static bool FrontTowardTo(TrainPose train, Edge edge)
    {
        if (edge.Role == EdgeRole.Crossing)
        {
            var designed = edge.Alignment == EdgeAlignment.Gd0
                ? GuidewayDirection.Gd0
                : GuidewayDirection.Gd1;
            return train.Facing == designed;
        }

        return train.Facing == GuidewayDirection.Gd0;
    }

    private static double? DistanceAlongSpan(ForwardSpan span, bool includeStart, double lo, double hi)
    {
        if (span.Sense == EdgeSense.With)
        {
            if (lo > span.ExitOffset || hi < span.EntryOffset)
            {
                return null;
            }

            if (!includeStart && hi <= span.EntryOffset)
            {
                return null;
            }

            if (lo <= span.EntryOffset)
            {
                return 0;
            }

            return lo - span.EntryOffset;
        }

        if (hi < span.ExitOffset || lo > span.EntryOffset)
        {
            return null;
        }

        if (!includeStart && lo >= span.EntryOffset)
        {
            return null;
        }

        if (hi >= span.EntryOffset)
        {
            return 0;
        }

        return span.EntryOffset - hi;
    }

    private static MaScanResult Finish(
        TrainPose train,
        GuidewayDirection gd,
        List<ForwardSpan> spans,
        double limit,
        MaEndReason reason)
    {
        var segments = Clip(spans, limit);
        var (edgeId, offset) = PoseAt(train, spans, limit);
        var end = new MaEnd(edgeId, offset, reason, limit);
        var points = new List<SpeedPoint>();
        if (limit <= 0 || segments.Count == 0)
        {
            points.Add(new SpeedPoint(0, 0));
        }
        else
        {
            foreach (var segment in segments)
            {
                points.Add(new SpeedPoint(segment.StartDistanceM, SpeedAt(segments, limit, segment.StartDistanceM)));
            }

            points.Add(new SpeedPoint(limit, 0));
        }

        return new MaScanResult(train.TrainId, gd, end, MaScanConstants.DecelerationMps2, segments, points);
    }

    private static double SpeedAt(List<CivilSegment> segments, double limit, double distance)
    {
        if (distance >= limit)
        {
            return 0;
        }

        double civil = 0;
        var found = false;
        foreach (var segment in segments)
        {
            if (distance >= segment.StartDistanceM && distance < segment.EndDistanceM)
            {
                civil = segment.SpeedMps;
                found = true;
                break;
            }
        }

        if (!found)
        {
            throw new InvalidOperationException("Civil segment missing.");
        }

        return Math.Min(civil, Math.Sqrt(2d * MaScanConstants.DecelerationMps2 * (limit - distance)));
    }

    private static List<CivilSegment> Clip(List<ForwardSpan> spans, double limit)
    {
        var segments = new List<CivilSegment>();
        var cursor = 0d;
        foreach (var span in spans)
        {
            if (cursor >= limit)
            {
                break;
            }

            var take = Math.Min(span.Length, limit - cursor);
            if (take > 0)
            {
                segments.Add(new CivilSegment(cursor, cursor + take, span.CivilSpeedMps, span.Edge.Id, span.Gd));
            }

            cursor += span.Length;
        }

        return segments;
    }

    private static (string EdgeId, double Offset) PoseAt(TrainPose train, List<ForwardSpan> spans, double limit)
    {
        if (limit <= 0 || spans.Count == 0)
        {
            return (train.EdgeId, train.OffsetM);
        }

        var remaining = limit;
        for (var i = 0; i < spans.Count; i++)
        {
            var span = spans[i];
            if (remaining <= span.Length || i == spans.Count - 1)
            {
                var travel = Math.Clamp(remaining, 0d, span.Length);
                var offset = span.Sense == EdgeSense.With
                    ? span.EntryOffset + travel
                    : span.EntryOffset - travel;
                return (span.Edge.Id, offset);
            }

            remaining -= span.Length;
        }

        return (train.EdgeId, train.OffsetM);
    }

    private static MaScanResult StopAtFront(TrainPose train, GuidewayDirection gd, MaEndReason reason)
    {
        return new MaScanResult(
            train.TrainId,
            gd,
            new MaEnd(train.EdgeId, train.OffsetM, reason, 0),
            MaScanConstants.DecelerationMps2,
            [],
            [new SpeedPoint(0, 0)]);
    }

    private static bool Meets(Edge from, EdgeSense fromSense, Edge to, EdgeSense toSense)
        => ExitNode(from, fromSense) == EntryNode(to, toSense);

    private static string ExitNode(Edge edge, EdgeSense sense)
        => sense == EdgeSense.With ? edge.ToNodeId : edge.FromNodeId;

    private static string EntryNode(Edge edge, EdgeSense sense)
        => sense == EdgeSense.With ? edge.FromNodeId : edge.ToNodeId;

    private readonly record struct ForwardSpan(
        Edge Edge,
        EdgeSense Sense,
        double EntryOffset,
        double ExitOffset,
        double Length,
        double CivilSpeedMps,
        GuidewayDirection Gd);

    private readonly record struct SpanBuild(List<ForwardSpan> Spans, MaEndReason Reason);
}
