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

/// <summary>Running edges are stored from→to along GD0. A crossover is lateral and does not change GD.</summary>
public enum EdgeAlignment
{
    Gd0,
    Lateral,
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
    EdgeAlignment Alignment);

public sealed record Switch(
    string Id,
    string ToeNodeId,
    string CommonEdgeId,
    string NormalEdgeId,
    string ReverseEdgeId,
    double DivergingSpeedMps)
{
    public bool Connects(string fromEdgeId, string toEdgeId, SwitchPosition position)
    {
        var selected = position == SwitchPosition.Normal ? NormalEdgeId : ReverseEdgeId;
        return (fromEdgeId == CommonEdgeId && toEdgeId == selected)
            || (fromEdgeId == selected && toEdgeId == CommonEdgeId);
    }
}

public sealed record Crossover(string Id, string EdgeId, IReadOnlyList<string> SwitchIds);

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
