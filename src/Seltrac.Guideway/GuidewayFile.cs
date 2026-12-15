namespace Seltrac.Guideway;

internal sealed class GuidewayFile
{
    public string? SchemaVersion { get; set; }

    public string? LineId { get; set; }

    public string? SliceId { get; set; }

    public string? Description { get; set; }

    public List<NodeFile>? Nodes { get; set; }

    public List<EdgeFile>? Edges { get; set; }

    public List<SwitchFile>? Switches { get; set; }

    public List<CrossoverFile>? Crossovers { get; set; }

    public List<PlatformFile>? Platforms { get; set; }

    public List<TrackCircuitFile>? TrackCircuits { get; set; }

    public List<AxleCounterSectionFile>? AxleCounterSections { get; set; }

    public List<AxleCounterHeadFile>? AxleCounterHeads { get; set; }

    public List<VirtualBlockFile>? VirtualBlocks { get; set; }

    public List<SectorFile>? Sectors { get; set; }
}

internal sealed class NodeFile
{
    public string? Id { get; set; }

    public string? Kind { get; set; }
}

internal sealed class EdgeFile
{
    public string? Id { get; set; }

    public string? FromNodeId { get; set; }

    public string? ToNodeId { get; set; }

    public double LengthM { get; set; }

    public string? TrackId { get; set; }

    public double NominalSpeedMps { get; set; }

    public string? VirtualBlockId { get; set; }

    public string? TrackCircuitId { get; set; }

    public string? AxleCounterSectionId { get; set; }

    public string? Alignment { get; set; }

    public string? Role { get; set; }
}

internal sealed class SwitchFile
{
    public string? Id { get; set; }

    public string? ToeNodeId { get; set; }

    public string? CommonEdgeId { get; set; }

    public string? NormalEdgeId { get; set; }

    public string? Gd0ReverseEdgeId { get; set; }

    public string? Gd1ReverseEdgeId { get; set; }

    public double DivergingSpeedMps { get; set; }
}

internal sealed class CrossoverFile
{
    public string? Id { get; set; }

    public string? Gd0EdgeId { get; set; }

    public string? Gd1EdgeId { get; set; }

    public List<string>? SwitchIds { get; set; }
}

internal sealed class PlatformFile
{
    public string? Id { get; set; }

    public string? Name { get; set; }

    public string? TrackId { get; set; }

    public string? EdgeId { get; set; }

    public double StartM { get; set; }

    public double EndM { get; set; }
}

internal sealed class TrackCircuitFile
{
    public string? Id { get; set; }

    public List<string>? EdgeIds { get; set; }
}

internal sealed class AxleCounterSectionFile
{
    public string? Id { get; set; }

    public List<string>? EdgeIds { get; set; }

    public List<string>? HeadIds { get; set; }
}

internal sealed class AxleCounterHeadFile
{
    public string? Id { get; set; }

    public string? NodeId { get; set; }
}

internal sealed class VirtualBlockFile
{
    public string? Id { get; set; }

    public List<string>? EdgeIds { get; set; }
}

internal sealed class SectorFile
{
    public string? Id { get; set; }

    public List<string>? EdgeIds { get; set; }

    public List<string>? BoundaryNodeIds { get; set; }

    public List<OverlapFile>? Overlaps { get; set; }
}

internal sealed class OverlapFile
{
    public string? NeighborSectorId { get; set; }

    public List<string>? EdgeIds { get; set; }
}
