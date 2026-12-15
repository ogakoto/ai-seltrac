using System.Text.Json;
using Seltrac.Guideway;

namespace Seltrac.Guideway.Tests;

public sealed class HinKengGuidewayTests
{
    [Fact]
    public void Slice_is_one_sector_with_two_platforms_and_one_crossover()
    {
        var graph = HinKeng.Graph;
        Assert.Equal("guideway.v1", graph.SchemaVersion);
        Assert.Equal("TML", graph.LineId);
        Assert.Equal("hin-keng", graph.SliceId);

        Assert.Equal(2, graph.Platforms.Count);
        Assert.Equal("PF-UP", graph.Platforms[0].Id);
        Assert.Equal("Platform 1", graph.Platforms[0].Name);
        Assert.Equal("E-UP-PF", graph.Platforms[0].EdgeId);
        Assert.Equal("PF-DN", graph.Platforms[1].Id);
        Assert.Equal("Platform 2", graph.Platforms[1].Name);
        Assert.Equal("E-DN-PF", graph.Platforms[1].EdgeId);

        var crossover = Assert.Single(graph.Crossovers);
        Assert.Equal("XO-E", crossover.Id);
        Assert.Equal("E-XO", crossover.EdgeId);
        Assert.Equal("SW-E-UP", crossover.SwitchIds[0]);
        Assert.Equal("SW-E-DN", crossover.SwitchIds[1]);

        Assert.Equal(2, graph.Switches.Count);
        Assert.Equal("E-XO", graph.Switches["SW-E-UP"].ReverseEdgeId);
        Assert.Equal("E-XO", graph.Switches["SW-E-DN"].ReverseEdgeId);
        Assert.Equal(8, graph.Switches["SW-E-UP"].DivergingSpeedMps);
        Assert.Equal(8, graph.Switches["SW-E-DN"].DivergingSpeedMps);

        var sector = Assert.Single(graph.Sectors);
        Assert.Equal("VCC-HK", sector.Key);
        Assert.Empty(sector.Value.Overlaps);
        Assert.Equal(graph.Edges.Count, sector.Value.EdgeIds.Count);
        foreach (var edge in graph.Edges.Values)
        {
            Assert.Contains(edge.Id, sector.Value.EdgeIds);
            Assert.True(graph.SectorOwns("VCC-HK", edge.Id));
        }
    }

    [Fact]
    public void Edges_match_the_sandbox_lengths()
    {
        AssertEdge("E-UP-WEST", "N-W-UP", "N-UP-PF-W", 150, 22, "TK-UP", "TC-UP-WEST", "AC-UP-WEST", "VB-UP-WEST");
        AssertEdge("E-UP-PF", "N-UP-PF-W", "N-UP-PF-E", 210, 18, "TK-UP", "TC-UP-PF", "AC-UP-PF", "VB-UP-PF");
        AssertEdge("E-UP-THROAT", "N-UP-PF-E", "N-SW-UP", 60, 18, "TK-UP", "TC-UP-THROAT", "AC-UP-THROAT", "VB-UP-THROAT");
        AssertEdge("E-UP-EAST", "N-SW-UP", "N-E-UP", 120, 22, "TK-UP", "TC-UP-EAST", "AC-UP-EAST", "VB-UP-EAST");
        AssertEdge("E-XO", "N-SW-UP", "N-SW-DN", 45, 14, "TK-XO", "TC-XO", "AC-XO", "VB-XO");
        AssertEdge("E-DN-EAST", "N-E-DN", "N-SW-DN", 120, 22, "TK-DN", "TC-DN-EAST", "AC-DN-EAST", "VB-DN-EAST");
        AssertEdge("E-DN-THROAT", "N-SW-DN", "N-DN-PF-E", 60, 18, "TK-DN", "TC-DN-THROAT", "AC-DN-THROAT", "VB-DN-THROAT");
        AssertEdge("E-DN-PF", "N-DN-PF-E", "N-DN-PF-W", 210, 18, "TK-DN", "TC-DN-PF", "AC-DN-PF", "VB-DN-PF");
        AssertEdge("E-DN-WEST", "N-DN-PF-W", "N-W-DN", 150, 22, "TK-DN", "TC-DN-WEST", "AC-DN-WEST", "VB-DN-WEST");
    }

    [Fact]
    public void Every_edge_has_a_track_circuit_axle_counter_and_block()
    {
        var graph = HinKeng.Graph;
        Assert.Equal(graph.Edges.Count, graph.TrackCircuits.Count);
        Assert.Equal(graph.Edges.Count, graph.AxleCounterSections.Count);
        Assert.Equal(graph.Edges.Count, graph.VirtualBlocks.Count);
        Assert.Equal(graph.Nodes.Count, graph.AxleCounterHeads.Count);

        foreach (var edge in graph.Edges.Values)
        {
            Assert.Equal(edge.Id, Assert.Single(graph.TrackCircuits[edge.TrackCircuitId].EdgeIds));
            Assert.Equal(edge.Id, Assert.Single(graph.AxleCounterSections[edge.AxleCounterSectionId].EdgeIds));
            Assert.Equal(edge.Id, Assert.Single(graph.VirtualBlocks[edge.VirtualBlockId].EdgeIds));
            Assert.True(graph.AxleCounterSections[edge.AxleCounterSectionId].HeadIds.Count >= 2);
        }

        Assert.Equal("N-SW-UP", graph.AxleCounterHeads["ACH-SW-UP"].NodeId);
        Assert.Equal("N-SW-DN", graph.AxleCounterHeads["ACH-SW-DN"].NodeId);
    }

    [Fact]
    public void Instance_has_no_coordinate_properties()
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(HinKeng.Find("schema/hin-keng.guideway.json")));
        var banned = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "latitude", "longitude", "lat", "lon", "x", "y", "z", "easting", "northing", "altitude",
        };
        Walk(doc.RootElement);

        void Walk(JsonElement element)
        {
            if (element.ValueKind == JsonValueKind.Object)
            {
                foreach (var property in element.EnumerateObject())
                {
                    Assert.DoesNotContain(property.Name, banned);
                    Walk(property.Value);
                }
            }
            else if (element.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in element.EnumerateArray())
                {
                    Walk(item);
                }
            }
        }
    }

    [Fact]
    public void Schema_describes_edges_by_length()
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(HinKeng.Find("schema/guideway.schema.json")));
        Assert.Equal("Seltrac logical guideway", doc.RootElement.GetProperty("title").GetString());
        var edgeProps = doc.RootElement
            .GetProperty("$defs")
            .GetProperty("edge")
            .GetProperty("properties");
        Assert.True(edgeProps.TryGetProperty("lengthM", out _));
        Assert.False(edgeProps.TryGetProperty("latitude", out _));
        Assert.False(edgeProps.TryGetProperty("x", out _));
        Assert.False(edgeProps.TryGetProperty("y", out _));
    }

    [Fact]
    public void Loader_rejects_unknown_properties_and_a_bad_version()
    {
        var extra = Assert.Throws<GuidewayLoadException>(() => GuidewayLoader.LoadJson(
            """{"schemaVersion":"guideway.v1","latitude":22.3}"""));
        Assert.Contains("latitude", extra.Message, StringComparison.Ordinal);

        var version = Assert.Throws<GuidewayLoadException>(() => GuidewayLoader.LoadJson(
            """{"schemaVersion":"guideway.v0"}"""));
        Assert.Contains("guideway.v1", version.Message, StringComparison.Ordinal);
    }

    private static void AssertEdge(
        string id,
        string from,
        string to,
        double length,
        double speed,
        string track,
        string trackCircuit,
        string axleCounter,
        string block)
    {
        var edge = HinKeng.Graph.Edges[id];
        Assert.Equal(from, edge.FromNodeId);
        Assert.Equal(to, edge.ToNodeId);
        Assert.Equal(length, edge.LengthM);
        Assert.Equal(speed, edge.NominalSpeedMps);
        Assert.Equal(track, edge.TrackId);
        Assert.Equal(trackCircuit, edge.TrackCircuitId);
        Assert.Equal(axleCounter, edge.AxleCounterSectionId);
        Assert.Equal(block, edge.VirtualBlockId);
    }
}
