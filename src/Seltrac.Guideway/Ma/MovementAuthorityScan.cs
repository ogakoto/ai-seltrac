using Seltrac.Guideway;

namespace Seltrac.Guideway.Ma;

/// <summary>
/// Deterministic movement-authority scan: train set plus route locks in, authority end and speed profile out.
/// </summary>
public static class MovementAuthorityScan
{
    public static MaScanResult Scan(GuidewayGraph guideway, MaScanRequest request)
    {
        ArgumentNullException.ThrowIfNull(guideway);
        ArgumentNullException.ThrowIfNull(request);
        var train = RequireSubject(guideway, request);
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

        if (locks.Count == 0 || locks[0].Path.Count == 0)
        {
            return StopAtFront(train, MaEndReason.NoRoute);
        }

        var routeLock = locks[0];
        var match = FindStep(routeLock, train);
        if (match.Index < 0)
        {
            return StopAtFront(train, match.Miss);
        }

        var sector = guideway.SectorOwning(train.EdgeId);
        var built = BuildSpans(guideway, sector, routeLock, train, match.Index);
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

        return Finish(train, built.Spans, limit, reason);
    }

    private static TrainPose RequireSubject(GuidewayGraph guideway, MaScanRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.SubjectTrainId))
        {
            throw new ArgumentException("Subject train id is required.", nameof(request));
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

            ArgumentNullException.ThrowIfNull(route.Path);
            ArgumentNullException.ThrowIfNull(route.SwitchPositions);
            foreach (var step in route.Path)
            {
                ArgumentNullException.ThrowIfNull(step);
                if (string.IsNullOrWhiteSpace(step.EdgeId))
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

        if (train.Heading is not (EdgeSense.With or EdgeSense.Against))
        {
            throw new ArgumentException($"Train {train.TrainId} has an invalid heading.");
        }
    }

    private static StepMatch FindStep(RouteLock route, TrainPose train)
    {
        var sawEdge = false;
        for (var i = 0; i < route.Path.Count; i++)
        {
            var step = route.Path[i];
            if (!string.Equals(step.EdgeId, train.EdgeId, StringComparison.Ordinal))
            {
                continue;
            }

            sawEdge = true;
            if (step.Sense == train.Heading)
            {
                return new StepMatch(i, MaEndReason.EndOfLock);
            }
        }

        return new StepMatch(-1, sawEdge ? MaEndReason.WrongDirection : MaEndReason.NoRoute);
    }

    private static SpanBuild BuildSpans(
        GuidewayGraph guideway,
        Sector sector,
        RouteLock route,
        TrainPose train,
        int startIndex)
    {
        var spans = new List<ForwardSpan>();
        var reason = MaEndReason.EndOfLock;
        Edge? previous = null;
        var previousSense = EdgeSense.With;

        for (var i = startIndex; i < route.Path.Count; i++)
        {
            var step = route.Path[i];
            if (!guideway.Edges.TryGetValue(step.EdgeId, out var edge) || !guideway.SectorOwns(sector.Id, step.EdgeId))
            {
                reason = MaEndReason.SectorBoundary;
                break;
            }

            if (previous is not null)
            {
                if (!Meets(previous, previousSense, edge, step.Sense))
                {
                    reason = MaEndReason.PathDiscontinuous;
                    break;
                }

                var toeId = ExitNode(previous, previousSense);
                var sw = guideway.SwitchAtToe(toeId);
                if (sw is not null)
                {
                    var allowed = route.SwitchPositions.TryGetValue(sw.Id, out var position)
                        && sw.Connects(previous.Id, edge.Id, position);
                    if (!allowed)
                    {
                        reason = MaEndReason.SwitchNotSet;
                        break;
                    }
                }
            }

            var entry = previous is null
                ? train.OffsetM
                : step.Sense == EdgeSense.With ? 0d : edge.LengthM;
            var exit = step.Sense == EdgeSense.With ? edge.LengthM : 0d;
            var travel = step.Sense == EdgeSense.With ? exit - entry : entry - exit;
            if (travel < 0)
            {
                throw new InvalidOperationException($"Route {route.RouteId} travels against {edge.Id}.");
            }

            if (travel > 0)
            {
                spans.Add(new ForwardSpan(edge, step.Sense, entry, exit, travel, CivilSpeed(guideway, route, edge)));
            }

            previous = edge;
            previousSense = step.Sense;
        }

        return new SpanBuild(spans, reason);
    }

    private static double CivilSpeed(GuidewayGraph guideway, RouteLock route, Edge edge)
    {
        var speed = edge.NominalSpeedMps;
        foreach (var sw in guideway.Switches.Values)
        {
            if (sw.ReverseEdgeId != edge.Id)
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
        if (train.Heading == EdgeSense.With)
        {
            return (Math.Max(0d, train.OffsetM - train.LengthM), train.OffsetM);
        }

        return (train.OffsetM, Math.Min(edge.LengthM, train.OffsetM + train.LengthM));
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

    private static MaScanResult Finish(TrainPose train, List<ForwardSpan> spans, double limit, MaEndReason reason)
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

        return new MaScanResult(train.TrainId, end, MaScanConstants.DecelerationMps2, segments, points);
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
                segments.Add(new CivilSegment(cursor, cursor + take, span.CivilSpeedMps, span.Edge.Id));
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

    private static MaScanResult StopAtFront(TrainPose train, MaEndReason reason)
    {
        return new MaScanResult(
            train.TrainId,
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

    private readonly record struct StepMatch(int Index, MaEndReason Miss);

    private readonly record struct ForwardSpan(
        Edge Edge,
        EdgeSense Sense,
        double EntryOffset,
        double ExitOffset,
        double Length,
        double CivilSpeedMps);

    private readonly record struct SpanBuild(List<ForwardSpan> Spans, MaEndReason Reason);
}
