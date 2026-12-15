namespace Seltrac.Guideway;

/// <summary>Indexed logical guideway. Distances live on edges; there are no coordinates.</summary>
public sealed class GuidewayGraph
{
    private readonly Dictionary<string, string> _edgeSector;
    private readonly Dictionary<string, Switch> _switchByToe;

    internal GuidewayGraph(
        string schemaVersion,
        string lineId,
        string sliceId,
        string description,
        IReadOnlyDictionary<string, Node> nodes,
        IReadOnlyDictionary<string, Edge> edges,
        IReadOnlyDictionary<string, Switch> switches,
        IReadOnlyList<Crossover> crossovers,
        IReadOnlyList<Platform> platforms,
        IReadOnlyDictionary<string, TrackCircuit> trackCircuits,
        IReadOnlyDictionary<string, AxleCounterSection> axleCounterSections,
        IReadOnlyDictionary<string, AxleCounterHead> axleCounterHeads,
        IReadOnlyDictionary<string, VirtualBlock> virtualBlocks,
        IReadOnlyDictionary<string, Sector> sectors,
        Dictionary<string, string> edgeSector,
        Dictionary<string, Switch> switchByToe)
    {
        SchemaVersion = schemaVersion;
        LineId = lineId;
        SliceId = sliceId;
        Description = description;
        Nodes = nodes;
        Edges = edges;
        Switches = switches;
        Crossovers = crossovers;
        Platforms = platforms;
        TrackCircuits = trackCircuits;
        AxleCounterSections = axleCounterSections;
        AxleCounterHeads = axleCounterHeads;
        VirtualBlocks = virtualBlocks;
        Sectors = sectors;
        _edgeSector = edgeSector;
        _switchByToe = switchByToe;
    }

    public string SchemaVersion { get; }

    public string LineId { get; }

    public string SliceId { get; }

    public string Description { get; }

    public IReadOnlyDictionary<string, Node> Nodes { get; }

    public IReadOnlyDictionary<string, Edge> Edges { get; }

    public IReadOnlyDictionary<string, Switch> Switches { get; }

    public IReadOnlyList<Crossover> Crossovers { get; }

    public IReadOnlyList<Platform> Platforms { get; }

    public IReadOnlyDictionary<string, TrackCircuit> TrackCircuits { get; }

    public IReadOnlyDictionary<string, AxleCounterSection> AxleCounterSections { get; }

    public IReadOnlyDictionary<string, AxleCounterHead> AxleCounterHeads { get; }

    public IReadOnlyDictionary<string, VirtualBlock> VirtualBlocks { get; }

    public IReadOnlyDictionary<string, Sector> Sectors { get; }

    public Sector SectorOwning(string edgeId)
    {
        if (!_edgeSector.TryGetValue(edgeId, out var sectorId))
        {
            throw new ArgumentException($"Edge {edgeId} is not owned by a sector.", nameof(edgeId));
        }

        return Sectors[sectorId];
    }

    public bool SectorOwns(string sectorId, string edgeId)
        => _edgeSector.TryGetValue(edgeId, out var owner) && owner == sectorId;

    public Switch? SwitchAtToe(string nodeId)
        => _switchByToe.TryGetValue(nodeId, out var sw) ? sw : null;
}
