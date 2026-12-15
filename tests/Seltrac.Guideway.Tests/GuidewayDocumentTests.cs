using System.Text.Json;
using Seltrac.Guideway;

namespace Seltrac.Guideway.Tests;

public sealed class GuidewayDocumentTests
{
    [Fact]
    public void Slice_has_two_stations_two_crossovers_and_one_sector()
    {
        var graph = GuidewayFixture.Graph;
        Assert.Equal("guideway.v1", graph.SchemaVersion);
        Assert.Equal("TML", graph.LineId);
        Assert.Equal("hin-keng-diamond-hill", graph.SliceId);

        Assert.Equal(4, graph.Platforms.Count);
        Assert.Equal("PF-HK-UP", graph.Platforms[0].Id);
        Assert.Equal("Hin Keng Platform 1", graph.Platforms[0].Name);
        Assert.Equal("E-UP-HK-PF", graph.Platforms[0].EdgeId);
        Assert.Equal("PF-HK-DN", graph.Platforms[1].Id);
        Assert.Equal("E-DN-HK-PF", graph.Platforms[1].EdgeId);
        Assert.Equal("PF-DIH-UP", graph.Platforms[2].Id);
        Assert.Equal("Diamond Hill Platform 1", graph.Platforms[2].Name);
        Assert.Equal("E-UP-DIH-PF", graph.Platforms[2].EdgeId);
        Assert.Equal("PF-DIH-DN", graph.Platforms[3].Id);
        Assert.Equal("E-DN-DIH-PF", graph.Platforms[3].EdgeId);

        Assert.Equal(2, graph.Crossovers.Count);
        Assert.Equal("XO-HK", graph.Crossovers[0].Id);
        Assert.Equal("E-XO-HK-GD0", graph.Crossovers[0].Gd0EdgeId);
        Assert.Equal("E-XO-HK-GD1", graph.Crossovers[0].Gd1EdgeId);
        Assert.Equal("XO-DIH", graph.Crossovers[1].Id);
        Assert.Equal("E-XO-DIH-GD0", graph.Crossovers[1].Gd0EdgeId);
        Assert.Equal("E-XO-DIH-GD1", graph.Crossovers[1].Gd1EdgeId);
        Assert.Equal(4, graph.Switches.Count);

        var sector = Assert.Single(graph.Sectors);
        Assert.Equal("VCC-HK-DIH", sector.Key);
        Assert.Empty(sector.Value.Overlaps);
        Assert.Equal(graph.Edges.Count, sector.Value.EdgeIds.Count);
        foreach (var edge in graph.Edges.Values)
        {
            Assert.Contains(edge.Id, sector.Value.EdgeIds);
        }
    }

    [Fact]
    public void Running_edges_are_gd0_and_scissors_are_directed()
    {
        AssertEdge("E-UP-HK-APPR", "N-LO-UP", "N-UP-HK-PF-W", 150, 22, "TK-UP", EdgeAlignment.Gd0);
        AssertEdge("E-UP-HK-PF", "N-UP-HK-PF-W", "N-UP-HK-PF-E", 210, 18, "TK-UP", EdgeAlignment.Gd0);
        AssertEdge("E-UP-HK-THROAT", "N-UP-HK-PF-E", "N-SW-HK-UP", 60, 18, "TK-UP", EdgeAlignment.Gd0);
        AssertEdge("E-UP-MID", "N-SW-HK-UP", "N-UP-DIH-PF-W", 200, 22, "TK-UP", EdgeAlignment.Gd0);
        AssertEdge("E-UP-DIH-PF", "N-UP-DIH-PF-W", "N-UP-DIH-PF-E", 210, 18, "TK-UP", EdgeAlignment.Gd0);
        AssertEdge("E-UP-DIH-THROAT", "N-UP-DIH-PF-E", "N-SW-DIH-UP", 60, 18, "TK-UP", EdgeAlignment.Gd0);
        AssertEdge("E-UP-DIH-DEP", "N-SW-DIH-UP", "N-HI-UP", 120, 22, "TK-UP", EdgeAlignment.Gd0);
        AssertEdge("E-DN-HK-APPR", "N-LO-DN", "N-DN-HK-PF-W", 150, 22, "TK-DN", EdgeAlignment.Gd0);
        AssertEdge("E-DN-HK-PF", "N-DN-HK-PF-W", "N-DN-HK-PF-E", 210, 18, "TK-DN", EdgeAlignment.Gd0);
        AssertEdge("E-DN-HK-THROAT", "N-DN-HK-PF-E", "N-SW-HK-DN", 60, 18, "TK-DN", EdgeAlignment.Gd0);
        AssertEdge("E-DN-MID", "N-SW-HK-DN", "N-DN-DIH-PF-W", 200, 22, "TK-DN", EdgeAlignment.Gd0);
        AssertEdge("E-DN-DIH-PF", "N-DN-DIH-PF-W", "N-DN-DIH-PF-E", 210, 18, "TK-DN", EdgeAlignment.Gd0);
        AssertEdge("E-DN-DIH-THROAT", "N-DN-DIH-PF-E", "N-SW-DIH-DN", 60, 18, "TK-DN", EdgeAlignment.Gd0);
        AssertEdge("E-DN-DIH-DEP", "N-SW-DIH-DN", "N-HI-DN", 120, 22, "TK-DN", EdgeAlignment.Gd0);
        AssertEdge("E-XO-HK-GD0", "N-SW-HK-UP", "N-SW-HK-DN", 45, 14, "TK-XO-HK", EdgeAlignment.Gd0, EdgeRole.Crossing);
        AssertEdge("E-XO-HK-GD1", "N-SW-HK-DN", "N-SW-HK-UP", 45, 14, "TK-XO-HK", EdgeAlignment.Gd1, EdgeRole.Crossing);
        AssertEdge("E-XO-DIH-GD0", "N-SW-DIH-DN", "N-SW-DIH-UP", 45, 14, "TK-XO-DIH", EdgeAlignment.Gd0, EdgeRole.Crossing);
        AssertEdge("E-XO-DIH-GD1", "N-SW-DIH-UP", "N-SW-DIH-DN", 45, 14, "TK-XO-DIH", EdgeAlignment.Gd1, EdgeRole.Crossing);
        Assert.DoesNotContain(GuidewayFixture.Graph.Edges.Keys, id => id is "E-XO-HK" or "E-XO-DIH");

        var hkUp = GuidewayFixture.Graph.Switches["SW-HK-UP"];
        var hkDn = GuidewayFixture.Graph.Switches["SW-HK-DN"];
        Assert.Equal("E-UP-HK-THROAT", hkUp.CommonEdgeId);
        Assert.Equal("E-UP-MID", hkUp.NormalEdgeId);
        Assert.Equal("E-XO-HK-GD0", hkUp.Gd0ReverseEdgeId);
        Assert.Equal("E-XO-HK-GD1", hkUp.Gd1ReverseEdgeId);
        Assert.Equal("E-DN-MID", hkDn.CommonEdgeId);
        Assert.Equal("E-DN-HK-THROAT", hkDn.NormalEdgeId);
        Assert.Equal("E-XO-HK-GD0", hkDn.Gd0ReverseEdgeId);
        Assert.Equal("E-XO-HK-GD1", hkDn.Gd1ReverseEdgeId);
        Assert.True(hkUp.Connects("E-UP-HK-THROAT", "E-XO-HK-GD0", SwitchPosition.Reverse, GuidewayDirection.Gd0));
        Assert.False(hkUp.Connects("E-UP-HK-THROAT", "E-XO-HK-GD1", SwitchPosition.Reverse, GuidewayDirection.Gd0));
        Assert.True(hkDn.Connects("E-DN-MID", "E-XO-HK-GD1", SwitchPosition.Reverse, GuidewayDirection.Gd1));
        Assert.False(hkDn.Connects("E-DN-MID", "E-XO-HK-GD0", SwitchPosition.Reverse, GuidewayDirection.Gd1));

        var dihUp = GuidewayFixture.Graph.Switches["SW-DIH-UP"];
        var dihDn = GuidewayFixture.Graph.Switches["SW-DIH-DN"];
        Assert.Equal("E-UP-DIH-DEP", dihUp.CommonEdgeId);
        Assert.Equal("E-UP-DIH-THROAT", dihUp.NormalEdgeId);
        Assert.Equal("E-XO-DIH-GD0", dihUp.Gd0ReverseEdgeId);
        Assert.Equal("E-XO-DIH-GD1", dihUp.Gd1ReverseEdgeId);
        Assert.Equal("E-DN-DIH-THROAT", dihDn.CommonEdgeId);
        Assert.Equal("E-DN-DIH-DEP", dihDn.NormalEdgeId);
        Assert.Equal("E-XO-DIH-GD0", dihDn.Gd0ReverseEdgeId);
        Assert.Equal("E-XO-DIH-GD1", dihDn.Gd1ReverseEdgeId);
    }

    [Fact]
    public void Every_edge_has_a_track_circuit_axle_counter_and_block()
    {
        var graph = GuidewayFixture.Graph;
        Assert.Equal(graph.Edges.Count, graph.TrackCircuits.Count);
        Assert.Equal(graph.Edges.Count, graph.AxleCounterSections.Count);
        Assert.Equal(graph.Edges.Count, graph.VirtualBlocks.Count);
        Assert.Equal(graph.Nodes.Count, graph.AxleCounterHeads.Count);
        foreach (var edge in graph.Edges.Values)
        {
            Assert.Equal(edge.Id, Assert.Single(graph.TrackCircuits[edge.TrackCircuitId].EdgeIds));
            Assert.Equal(edge.Id, Assert.Single(graph.AxleCounterSections[edge.AxleCounterSectionId].EdgeIds));
            Assert.Equal(edge.Id, Assert.Single(graph.VirtualBlocks[edge.VirtualBlockId].EdgeIds));
        }
    }

    [Fact]
    public void Instance_has_no_coordinate_properties()
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(GuidewayFixture.Find("schema/hin-keng-diamond-hill.guideway.json")));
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
    public void Schema_describes_edges_by_length_and_gd_alignment()
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(GuidewayFixture.Find("schema/guideway.schema.json")));
        var edge = doc.RootElement.GetProperty("$defs").GetProperty("edge");
        var props = edge.GetProperty("properties");
        Assert.True(props.TryGetProperty("lengthM", out _));
        Assert.False(props.TryGetProperty("latitude", out _));
        Assert.False(props.TryGetProperty("x", out _));
        var names = props.GetProperty("alignment").GetProperty("enum").EnumerateArray().Select(item => item.GetString()).ToArray();
        Assert.Contains("gd0", names);
        Assert.Contains("gd1", names);
        Assert.DoesNotContain("lateral", names);
        var roles = props.GetProperty("role").GetProperty("enum").EnumerateArray().Select(item => item.GetString()).ToArray();
        Assert.Contains("running", roles);
        Assert.Contains("crossing", roles);
        var required = edge.GetProperty("required").EnumerateArray().Select(item => item.GetString());
        Assert.Contains("alignment", required);
        Assert.Contains("role", required);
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
        EdgeAlignment alignment,
        EdgeRole role = EdgeRole.Running)
    {
        var edge = GuidewayFixture.Graph.Edges[id];
        Assert.Equal(from, edge.FromNodeId);
        Assert.Equal(to, edge.ToNodeId);
        GuidewayFixture.Eq(length, edge.LengthM);
        GuidewayFixture.Eq(speed, edge.NominalSpeedMps);
        Assert.Equal(track, edge.TrackId);
        Assert.Equal(alignment, edge.Alignment);
        Assert.Equal(role, edge.Role);
    }
}
