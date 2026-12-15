using System.Text.Json;
using System.Text.Json.Serialization;

namespace Seltrac.Guideway;

public static class GuidewayLoader
{
    public const string SchemaVersion = "guideway.v1";

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        ReadCommentHandling = JsonCommentHandling.Disallow,
        AllowTrailingCommas = false,
    };

    public static GuidewayGraph LoadFile(string path)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(path);
        try
        {
            return LoadJson(File.ReadAllText(path));
        }
        catch (GuidewayLoadException)
        {
            throw;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            throw new GuidewayLoadException($"Could not read guideway file '{path}'.", ex);
        }
    }

    public static GuidewayGraph LoadJson(string json)
    {
        ArgumentNullException.ThrowIfNull(json);
        GuidewayFile? file;
        try
        {
            file = JsonSerializer.Deserialize<GuidewayFile>(json, JsonOptions);
        }
        catch (JsonException ex)
        {
            throw new GuidewayLoadException($"Guideway JSON could not be read: {ex.Message}", ex);
        }

        if (file is null)
        {
            throw new GuidewayLoadException("Guideway JSON was empty.");
        }

        var errors = new List<string>();
        if (file.SchemaVersion != SchemaVersion)
        {
            errors.Add($"schemaVersion must be {SchemaVersion}.");
        }

        RequireText(file.LineId, "lineId", errors);
        RequireText(file.SliceId, "sliceId", errors);
        RequireText(file.Description, "description", errors);

        var nodeFiles = Index(file.Nodes, n => n.Id, "node", errors);
        var edgeFiles = Index(file.Edges, e => e.Id, "edge", errors);
        var switchFiles = Index(file.Switches, s => s.Id, "switch", errors);
        var crossoverFiles = Index(file.Crossovers, c => c.Id, "crossover", errors);
        var platformFiles = Index(file.Platforms, p => p.Id, "platform", errors);
        var trackCircuitFiles = Index(file.TrackCircuits, t => t.Id, "track circuit", errors);
        var axleSectionFiles = Index(file.AxleCounterSections, s => s.Id, "axle counter section", errors);
        var axleHeadFiles = Index(file.AxleCounterHeads, h => h.Id, "axle counter head", errors);
        var blockFiles = Index(file.VirtualBlocks, b => b.Id, "virtual block", errors);
        var sectorFiles = Index(file.Sectors, s => s.Id, "sector", errors);

        if (edgeFiles.Count == 0)
        {
            errors.Add("At least one edge is required.");
        }

        if (sectorFiles.Count == 0)
        {
            errors.Add("At least one sector is required.");
        }

        var nodes = new Dictionary<string, Node>(StringComparer.Ordinal);
        foreach (var (id, dto) in nodeFiles)
        {
            if (!TryParseKind(dto.Kind, out var kind))
            {
                errors.Add($"Node {id} has unknown kind '{dto.Kind}'.");
                continue;
            }

            nodes.Add(id, new Node(id, kind));
        }

        var edges = new Dictionary<string, Edge>(StringComparer.Ordinal);
        foreach (var (id, dto) in edgeFiles)
        {
            if (!TryEdge(id, dto, nodes, errors, out var edge))
            {
                continue;
            }

            edges.Add(id, edge);
        }

        var switches = new Dictionary<string, Switch>(StringComparer.Ordinal);
        foreach (var (id, dto) in switchFiles)
        {
            if (!TrySwitch(id, dto, nodes, edges, errors, out var sw))
            {
                continue;
            }

            switches.Add(id, sw);
        }

        foreach (var node in nodes.Values)
        {
            if (node.Kind != NodeKind.SwitchToe)
            {
                continue;
            }

            var count = 0;
            foreach (var sw in switches.Values)
            {
                if (sw.ToeNodeId == node.Id)
                {
                    count++;
                }
            }

            if (count != 1)
            {
                errors.Add($"Switch-toe node {node.Id} must belong to exactly one switch.");
            }
        }

        var degree = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var node in nodes.Values)
        {
            degree[node.Id] = 0;
        }

        foreach (var edge in edges.Values)
        {
            if (degree.ContainsKey(edge.FromNodeId))
            {
                degree[edge.FromNodeId]++;
            }

            if (degree.ContainsKey(edge.ToNodeId))
            {
                degree[edge.ToNodeId]++;
            }
        }

        foreach (var (nodeId, count) in degree)
        {
            if (count == 0)
            {
                errors.Add($"Node {nodeId} is not incident to an edge.");
            }
        }

        var crossovers = new List<Crossover>();
        foreach (var (id, dto) in crossoverFiles)
        {
            var switchIds = ReadIds(dto.SwitchIds, $"crossover {id} switchIds", errors);
            if (string.IsNullOrWhiteSpace(dto.Gd0EdgeId) || !edges.TryGetValue(dto.Gd0EdgeId, out var gd0Edge))
            {
                errors.Add($"Crossover {id} names unknown GD0 edge '{dto.Gd0EdgeId}'.");
                continue;
            }

            if (string.IsNullOrWhiteSpace(dto.Gd1EdgeId) || !edges.TryGetValue(dto.Gd1EdgeId, out var gd1Edge))
            {
                errors.Add($"Crossover {id} names unknown GD1 edge '{dto.Gd1EdgeId}'.");
                continue;
            }

            if (gd0Edge.Id == gd1Edge.Id)
            {
                errors.Add($"Crossover {id} must use two different crossing edges.");
                continue;
            }

            if (switchIds.Count != 2)
            {
                errors.Add($"Crossover {id} must list exactly two switches.");
                continue;
            }

            if (!switches.TryGetValue(switchIds[0], out var first) || !switches.TryGetValue(switchIds[1], out var second))
            {
                errors.Add($"Crossover {id} names a switch that does not exist.");
                continue;
            }

            if (first.Gd0ReverseEdgeId != gd0Edge.Id || second.Gd0ReverseEdgeId != gd0Edge.Id
                || first.Gd1ReverseEdgeId != gd1Edge.Id || second.Gd1ReverseEdgeId != gd1Edge.Id)
            {
                errors.Add($"Crossover {id} switches must reverse onto {gd0Edge.Id} for GD0 and {gd1Edge.Id} for GD1.");
            }

            var toes = new HashSet<string>(StringComparer.Ordinal) { first.ToeNodeId, second.ToeNodeId };
            CheckCrossing(id, gd0Edge, EdgeAlignment.Gd0, toes, errors);
            CheckCrossing(id, gd1Edge, EdgeAlignment.Gd1, toes, errors);
            crossovers.Add(new Crossover(id, gd0Edge.Id, gd1Edge.Id, switchIds));
        }

        ValidateAlignment(edges, crossovers, errors);

        var platforms = new List<Platform>();
        foreach (var (id, dto) in platformFiles)
        {
            if (string.IsNullOrWhiteSpace(dto.Name))
            {
                errors.Add($"Platform {id} is missing a name.");
            }

            if (string.IsNullOrWhiteSpace(dto.EdgeId) || !edges.TryGetValue(dto.EdgeId, out var edge))
            {
                errors.Add($"Platform {id} names unknown edge '{dto.EdgeId}'.");
                continue;
            }

            if (dto.TrackId != edge.TrackId)
            {
                errors.Add($"Platform {id} track {dto.TrackId} does not match edge {edge.Id}.");
            }

            if (!double.IsFinite(dto.StartM) || !double.IsFinite(dto.EndM) || dto.StartM < 0 || dto.EndM <= dto.StartM || dto.EndM > edge.LengthM)
            {
                errors.Add($"Platform {id} extent must sit inside edge {edge.Id}.");
            }

            platforms.Add(new Platform(id, dto.Name ?? "", edge.TrackId, edge.Id, dto.StartM, dto.EndM));
        }

        var trackCircuits = BuildEdgeDevices(
            trackCircuitFiles,
            dto => dto.EdgeIds,
            (id, edgeIds) => new TrackCircuit(id, edgeIds),
            "track circuit",
            errors);
        var blocks = BuildEdgeDevices(
            blockFiles,
            dto => dto.EdgeIds,
            (id, edgeIds) => new VirtualBlock(id, edgeIds),
            "virtual block",
            errors);

        var axleSections = new Dictionary<string, AxleCounterSection>(StringComparer.Ordinal);
        foreach (var (id, dto) in axleSectionFiles)
        {
            var edgeIds = ReadIds(dto.EdgeIds, $"axle counter section {id} edgeIds", errors);
            var headIds = ReadIds(dto.HeadIds, $"axle counter section {id} headIds", errors);
            axleSections.Add(id, new AxleCounterSection(id, edgeIds, headIds));
        }

        var axleHeads = new Dictionary<string, AxleCounterHead>(StringComparer.Ordinal);
        var headAtNode = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (id, dto) in axleHeadFiles)
        {
            if (string.IsNullOrWhiteSpace(dto.NodeId) || !nodes.ContainsKey(dto.NodeId))
            {
                errors.Add($"Axle counter head {id} names unknown node '{dto.NodeId}'.");
                continue;
            }

            if (!headAtNode.TryAdd(dto.NodeId, id))
            {
                errors.Add($"Node {dto.NodeId} has more than one axle counter head.");
            }

            axleHeads.Add(id, new AxleCounterHead(id, dto.NodeId));
        }

        MatchEdges(edges.Values, trackCircuits, e => e.TrackCircuitId, tc => tc.EdgeIds, "track circuit", errors);
        MatchEdges(edges.Values, blocks, e => e.VirtualBlockId, b => b.EdgeIds, "virtual block", errors);
        MatchEdges(edges.Values, axleSections, e => e.AxleCounterSectionId, s => s.EdgeIds, "axle counter section", errors);
        ValidateAxleHeads(axleSections, axleHeads, edges, errors);

        var sectors = new Dictionary<string, Sector>(StringComparer.Ordinal);
        var edgeSector = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (id, dto) in sectorFiles)
        {
            var edgeIds = ReadIds(dto.EdgeIds, $"sector {id} edgeIds", errors);
            var boundaryIds = ReadIds(dto.BoundaryNodeIds, $"sector {id} boundaryNodeIds", errors);
            var overlaps = new List<SectorOverlap>();
            if (dto.Overlaps is null)
            {
                errors.Add($"Sector {id} is missing overlaps.");
            }
            else
            {
                foreach (var overlap in dto.Overlaps)
                {
                    if (overlap is null)
                    {
                        errors.Add($"Sector {id} contains a null overlap.");
                        continue;
                    }

                    var overlapEdges = ReadIds(overlap.EdgeIds, $"sector {id} overlap edgeIds", errors);
                    if (string.IsNullOrWhiteSpace(overlap.NeighborSectorId))
                    {
                        errors.Add($"Sector {id} has an overlap without a neighborSectorId.");
                    }

                    foreach (var edgeId in overlapEdges)
                    {
                        if (!edgeIds.Contains(edgeId, StringComparer.Ordinal))
                        {
                            errors.Add($"Sector {id} overlap lists edge {edgeId}, which the sector does not own.");
                        }
                    }

                    overlaps.Add(new SectorOverlap(overlap.NeighborSectorId ?? "", overlapEdges));
                }
            }

            foreach (var edgeId in edgeIds)
            {
                if (!edges.ContainsKey(edgeId))
                {
                    errors.Add($"Sector {id} names unknown edge {edgeId}.");
                    continue;
                }

                if (!edgeSector.TryAdd(edgeId, id))
                {
                    errors.Add($"Edge {edgeId} is owned by both {edgeSector[edgeId]} and {id}.");
                }
            }

            foreach (var nodeId in boundaryIds)
            {
                if (!nodes.TryGetValue(nodeId, out var node))
                {
                    errors.Add($"Sector {id} names unknown boundary node {nodeId}.");
                }
                else if (node.Kind != NodeKind.SectorBoundary)
                {
                    errors.Add($"Sector {id} boundary node {nodeId} is not a sector-boundary.");
                }
            }

            sectors.Add(id, new Sector(id, edgeIds, boundaryIds, overlaps));
        }

        foreach (var edge in edges.Values)
        {
            if (!edgeSector.ContainsKey(edge.Id))
            {
                errors.Add($"Edge {edge.Id} is not owned by a sector.");
            }
        }

        foreach (var node in nodes.Values)
        {
            if (node.Kind != NodeKind.SectorBoundary)
            {
                continue;
            }

            var listed = false;
            foreach (var sector in sectors.Values)
            {
                if (sector.BoundaryNodeIds.Contains(node.Id, StringComparer.Ordinal))
                {
                    listed = true;
                    break;
                }
            }

            if (!listed)
            {
                errors.Add($"Sector-boundary node {node.Id} is not listed by a sector.");
            }
        }

        if (errors.Count > 0)
        {
            throw new GuidewayLoadException(string.Join(Environment.NewLine, errors));
        }

        var switchByToe = new Dictionary<string, Switch>(StringComparer.Ordinal);
        foreach (var sw in switches.Values)
        {
            switchByToe.Add(sw.ToeNodeId, sw);
        }

        return new GuidewayGraph(
            SchemaVersion,
            file.LineId!,
            file.SliceId!,
            file.Description!,
            nodes,
            edges,
            switches,
            crossovers,
            platforms,
            trackCircuits,
            axleSections,
            axleHeads,
            blocks,
            sectors,
            edgeSector,
            switchByToe);
    }

    private static bool TryEdge(
        string id,
        EdgeFile dto,
        Dictionary<string, Node> nodes,
        List<string> errors,
        out Edge edge)
    {
        edge = null!;
        var ok = true;
        if (string.IsNullOrWhiteSpace(dto.FromNodeId) || !nodes.ContainsKey(dto.FromNodeId))
        {
            errors.Add($"Edge {id} names unknown fromNodeId '{dto.FromNodeId}'.");
            ok = false;
        }

        if (string.IsNullOrWhiteSpace(dto.ToNodeId) || !nodes.ContainsKey(dto.ToNodeId))
        {
            errors.Add($"Edge {id} names unknown toNodeId '{dto.ToNodeId}'.");
            ok = false;
        }

        if (dto.FromNodeId == dto.ToNodeId)
        {
            errors.Add($"Edge {id} starts and ends on the same node.");
            ok = false;
        }

        if (!double.IsFinite(dto.LengthM) || dto.LengthM <= 0)
        {
            errors.Add($"Edge {id} lengthM must be a positive finite number.");
            ok = false;
        }

        if (!double.IsFinite(dto.NominalSpeedMps) || dto.NominalSpeedMps <= 0)
        {
            errors.Add($"Edge {id} nominalSpeedMps must be a positive finite number.");
            ok = false;
        }

        if (string.IsNullOrWhiteSpace(dto.TrackId)
            || string.IsNullOrWhiteSpace(dto.VirtualBlockId)
            || string.IsNullOrWhiteSpace(dto.TrackCircuitId)
            || string.IsNullOrWhiteSpace(dto.AxleCounterSectionId))
        {
            errors.Add($"Edge {id} is missing a track or device id.");
            ok = false;
        }

        if (!TryParseAlignment(dto.Alignment, out var alignment))
        {
            errors.Add($"Edge {id} has unknown alignment '{dto.Alignment}'.");
            ok = false;
        }

        if (!TryParseRole(dto.Role, out var role))
        {
            errors.Add($"Edge {id} has unknown role '{dto.Role}'.");
            ok = false;
        }

        if (!ok)
        {
            return false;
        }

        edge = new Edge(
            id,
            dto.FromNodeId!,
            dto.ToNodeId!,
            dto.LengthM,
            dto.TrackId!,
            dto.NominalSpeedMps,
            dto.VirtualBlockId!,
            dto.TrackCircuitId!,
            dto.AxleCounterSectionId!,
            alignment,
            role);
        return true;
    }

    private static void CheckCrossing(
        string crossoverId,
        Edge edge,
        EdgeAlignment expected,
        HashSet<string> toes,
        List<string> errors)
    {
        if (edge.Role != EdgeRole.Crossing)
        {
            errors.Add($"Crossover {crossoverId} edge {edge.Id} must be a crossing.");
        }

        if (edge.Alignment != expected)
        {
            errors.Add($"Crossover {crossoverId} edge {edge.Id} must be alignment {AlignmentName(expected)}.");
        }

        if (!toes.SetEquals([edge.FromNodeId, edge.ToNodeId]))
        {
            errors.Add($"Crossover {crossoverId} edge {edge.Id} must join the two switch toes.");
        }
    }

    private static void ValidateAlignment(
        Dictionary<string, Edge> edges,
        List<Crossover> crossovers,
        List<string> errors)
    {
        var crossing = new Dictionary<string, EdgeAlignment>(StringComparer.Ordinal);
        foreach (var crossover in crossovers)
        {
            NoteCrossing(crossing, crossover.Gd0EdgeId, EdgeAlignment.Gd0, errors);
            NoteCrossing(crossing, crossover.Gd1EdgeId, EdgeAlignment.Gd1, errors);
        }

        foreach (var edge in edges.Values)
        {
            var isCrossing = crossing.TryGetValue(edge.Id, out var expected);
            if (edge.Role == EdgeRole.Running)
            {
                if (edge.Alignment != EdgeAlignment.Gd0)
                {
                    errors.Add($"Running edge {edge.Id} must be alignment gd0.");
                }

                if (isCrossing)
                {
                    errors.Add($"Running edge {edge.Id} cannot be a scissor crossing.");
                }
            }
            else if (!isCrossing)
            {
                errors.Add($"Crossing edge {edge.Id} is not part of a scissor.");
            }
            else if (edge.Alignment != expected)
            {
                errors.Add($"Crossing edge {edge.Id} must be alignment {AlignmentName(expected)}.");
            }
        }
    }

    private static void NoteCrossing(
        Dictionary<string, EdgeAlignment> crossing,
        string edgeId,
        EdgeAlignment alignment,
        List<string> errors)
    {
        if (crossing.ContainsKey(edgeId))
        {
            errors.Add($"Edge {edgeId} belongs to more than one scissor direction.");
            return;
        }

        crossing[edgeId] = alignment;
    }

    private static string AlignmentName(EdgeAlignment alignment)
        => alignment == EdgeAlignment.Gd0 ? "gd0" : "gd1";

    private static bool TryParseAlignment(string? alignment, out EdgeAlignment parsed)
    {
        switch (alignment)
        {
            case "gd0":
                parsed = EdgeAlignment.Gd0;
                return true;
            case "gd1":
                parsed = EdgeAlignment.Gd1;
                return true;
            default:
                parsed = default;
                return false;
        }
    }

    private static bool TryParseRole(string? role, out EdgeRole parsed)
    {
        switch (role)
        {
            case "running":
                parsed = EdgeRole.Running;
                return true;
            case "crossing":
                parsed = EdgeRole.Crossing;
                return true;
            default:
                parsed = default;
                return false;
        }
    }

    private static bool TrySwitch(
        string id,
        SwitchFile dto,
        Dictionary<string, Node> nodes,
        Dictionary<string, Edge> edges,
        List<string> errors,
        out Switch sw)
    {
        sw = null!;
        if (string.IsNullOrWhiteSpace(dto.ToeNodeId) || !nodes.TryGetValue(dto.ToeNodeId, out var toe))
        {
            errors.Add($"Switch {id} names unknown toe '{dto.ToeNodeId}'.");
            return false;
        }

        if (toe.Kind != NodeKind.SwitchToe)
        {
            errors.Add($"Switch {id} toe {dto.ToeNodeId} is not a switch-toe node.");
        }

        if (!double.IsFinite(dto.DivergingSpeedMps) || dto.DivergingSpeedMps <= 0)
        {
            errors.Add($"Switch {id} divergingSpeedMps must be a positive finite number.");
        }

        var legIds = new[] { dto.CommonEdgeId, dto.NormalEdgeId, dto.Gd0ReverseEdgeId, dto.Gd1ReverseEdgeId };
        if (legIds.Any(string.IsNullOrWhiteSpace) || legIds.Distinct(StringComparer.Ordinal).Count() != 4)
        {
            errors.Add($"Switch {id} must name four different legs.");
            return false;
        }

        foreach (var legId in legIds)
        {
            if (!edges.TryGetValue(legId!, out var leg))
            {
                errors.Add($"Switch {id} names unknown edge '{legId}'.");
                return false;
            }

            if (leg.FromNodeId != dto.ToeNodeId && leg.ToNodeId != dto.ToeNodeId)
            {
                errors.Add($"Switch {id} leg {legId} does not meet toe {dto.ToeNodeId}.");
            }
        }

        sw = new Switch(
            id,
            dto.ToeNodeId,
            dto.CommonEdgeId!,
            dto.NormalEdgeId!,
            dto.Gd0ReverseEdgeId!,
            dto.Gd1ReverseEdgeId!,
            dto.DivergingSpeedMps);
        return true;
    }

    private static void ValidateAxleHeads(
        Dictionary<string, AxleCounterSection> sections,
        Dictionary<string, AxleCounterHead> heads,
        Dictionary<string, Edge> edges,
        List<string> errors)
    {
        foreach (var section in sections.Values)
        {
            if (section.HeadIds.Count < 2)
            {
                errors.Add($"Axle counter section {section.Id} needs at least two heads.");
            }

            var endpoints = new HashSet<string>(StringComparer.Ordinal);
            foreach (var edgeId in section.EdgeIds)
            {
                if (!edges.TryGetValue(edgeId, out var edge))
                {
                    continue;
                }

                endpoints.Add(edge.FromNodeId);
                endpoints.Add(edge.ToNodeId);
            }

            var covered = new HashSet<string>(StringComparer.Ordinal);
            foreach (var headId in section.HeadIds)
            {
                if (!heads.TryGetValue(headId, out var head))
                {
                    errors.Add($"Axle counter section {section.Id} names unknown head {headId}.");
                    continue;
                }

                covered.Add(head.NodeId);
                if (!endpoints.Contains(head.NodeId))
                {
                    errors.Add($"Head {headId} is not on an endpoint of axle counter section {section.Id}.");
                }
            }

            foreach (var nodeId in endpoints)
            {
                if (!covered.Contains(nodeId))
                {
                    errors.Add($"Axle counter section {section.Id} has no head at node {nodeId}.");
                }
            }
        }
    }

    private static void MatchEdges<T>(
        IEnumerable<Edge> edges,
        IReadOnlyDictionary<string, T> devices,
        Func<Edge, string> deviceId,
        Func<T, IReadOnlyList<string>> members,
        string what,
        List<string> errors)
    {
        foreach (var edge in edges)
        {
            var id = deviceId(edge);
            if (!devices.TryGetValue(id, out var device))
            {
                errors.Add($"Edge {edge.Id} names unknown {what} {id}.");
                continue;
            }

            if (!members(device).Contains(edge.Id, StringComparer.Ordinal))
            {
                errors.Add($"{what} {id} does not list edge {edge.Id}.");
            }
        }

        foreach (var (id, device) in devices)
        {
            if (members(device).Count == 0)
            {
                errors.Add($"{what} {id} lists no edges.");
            }

            foreach (var edgeId in members(device))
            {
                var edge = edges.FirstOrDefault(e => e.Id == edgeId);
                if (edge is null)
                {
                    errors.Add($"{what} {id} lists unknown edge {edgeId}.");
                    continue;
                }

                if (!string.Equals(deviceId(edge), id, StringComparison.Ordinal))
                {
                    errors.Add($"Edge {edge.Id} points at {what} {deviceId(edge)}, not {id}.");
                }
            }
        }
    }

    private static Dictionary<string, TDevice> BuildEdgeDevices<TFile, TDevice>(
        Dictionary<string, TFile> files,
        Func<TFile, List<string>?> edgesOf,
        Func<string, IReadOnlyList<string>, TDevice> create,
        string what,
        List<string> errors)
    {
        var map = new Dictionary<string, TDevice>(StringComparer.Ordinal);
        foreach (var (id, dto) in files)
        {
            var edgeIds = ReadIds(edgesOf(dto), $"{what} {id} edgeIds", errors);
            map.Add(id, create(id, edgeIds));
        }

        return map;
    }

    private static Dictionary<string, T> Index<T>(List<T>? items, Func<T, string?> idOf, string what, List<string> errors)
        where T : class
    {
        var map = new Dictionary<string, T>(StringComparer.Ordinal);
        if (items is null)
        {
            errors.Add($"{what} list is required.");
            return map;
        }

        foreach (var item in items)
        {
            var id = idOf(item);
            if (string.IsNullOrWhiteSpace(id))
            {
                errors.Add($"A {what} is missing an id.");
                continue;
            }

            if (!map.TryAdd(id, item))
            {
                errors.Add($"Duplicate {what} id {id}.");
            }
        }

        return map;
    }

    private static List<string> ReadIds(List<string>? ids, string label, List<string> errors)
    {
        if (ids is null)
        {
            errors.Add($"{label} is required.");
            return [];
        }

        var copy = new List<string>(ids.Count);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var id in ids)
        {
            if (string.IsNullOrWhiteSpace(id))
            {
                errors.Add($"{label} contains an empty id.");
                continue;
            }

            if (!seen.Add(id))
            {
                errors.Add($"{label} lists {id} more than once.");
            }

            copy.Add(id);
        }

        return copy;
    }

    private static void RequireText(string? value, string name, List<string> errors)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            errors.Add($"{name} is required.");
        }
    }

    private static bool TryParseKind(string? kind, out NodeKind parsed)
    {
        switch (kind)
        {
            case "sector-boundary":
                parsed = NodeKind.SectorBoundary;
                return true;
            case "joint":
                parsed = NodeKind.Joint;
                return true;
            case "switch-toe":
                parsed = NodeKind.SwitchToe;
                return true;
            default:
                parsed = default;
                return false;
        }
    }
}
