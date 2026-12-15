namespace Seltrac.Guideway;

public enum NodeKind
{
    SectorBoundary,
    Joint,
    SwitchToe,
}

/// <summary>With follows the edge from its From node toward its To node.</summary>
public enum EdgeSense
{
    With,
    Against,
}

/// <summary>GD0 is increasing chainage. GD1 is decreasing chainage. Both running tracks use the same sense.</summary>
public enum GuidewayDirection
{
    Gd0,
    Gd1,
}

/// <summary>
/// Which GD may traverse the edge in its designed sense.
/// Running edges are GD0, so From→To is increasing chainage. A crossing edge is one GD only.
/// </summary>
public enum EdgeAlignment
{
    Gd0,
    Gd1,
}

/// <summary>Running edges follow chainage. Crossing edges are one direction of a scissor.</summary>
public enum EdgeRole
{
    Running,
    Crossing,
}

public enum SwitchPosition
{
    Normal,
    Reverse,
}

public sealed record Node(string Id, NodeKind Kind);

public sealed record Edge(
    string Id,
    string FromNodeId,
    string ToNodeId,
    double LengthM,
    string TrackId,
    double NominalSpeedMps,
    string VirtualBlockId,
    string TrackCircuitId,
    string AxleCounterSectionId,
    EdgeAlignment Alignment,
    EdgeRole Role);

public sealed record Switch(
    string Id,
    string ToeNodeId,
    string CommonEdgeId,
    string NormalEdgeId,
    string Gd0ReverseEdgeId,
    string Gd1ReverseEdgeId,
    double DivergingSpeedMps)
{
    public string ReverseEdgeId(GuidewayDirection gd)
        => gd == GuidewayDirection.Gd0 ? Gd0ReverseEdgeId : Gd1ReverseEdgeId;

    public bool Connects(string fromEdgeId, string toEdgeId, SwitchPosition position, GuidewayDirection gd)
    {
        var selected = position == SwitchPosition.Normal ? NormalEdgeId : ReverseEdgeId(gd);
        return (fromEdgeId == CommonEdgeId && toEdgeId == selected)
            || (fromEdgeId == selected && toEdgeId == CommonEdgeId);
    }
}

public sealed record Crossover(
    string Id,
    string Gd0EdgeId,
    string Gd1EdgeId,
    IReadOnlyList<string> SwitchIds);

public sealed record Platform(
    string Id,
    string Name,
    string TrackId,
    string EdgeId,
    double StartM,
    double EndM);

public sealed record TrackCircuit(string Id, IReadOnlyList<string> EdgeIds);

public sealed record AxleCounterSection(
    string Id,
    IReadOnlyList<string> EdgeIds,
    IReadOnlyList<string> HeadIds);

public sealed record AxleCounterHead(string Id, string NodeId);

public sealed record VirtualBlock(string Id, IReadOnlyList<string> EdgeIds);

public sealed record SectorOverlap(string NeighborSectorId, IReadOnlyList<string> EdgeIds);

public sealed record Sector(
    string Id,
    IReadOnlyList<string> EdgeIds,
    IReadOnlyList<string> BoundaryNodeIds,
    IReadOnlyList<SectorOverlap> Overlaps);
