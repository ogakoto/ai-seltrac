using Seltrac.Guideway;
using Seltrac.Guideway.Ma;

namespace Seltrac.Guideway.Tests;

internal static class GuidewayFixture
{
    public static GuidewayGraph Graph { get; } = GuidewayLoader.LoadFile(Find("schema/hin-keng-diamond-hill.guideway.json"));

    public static readonly string[] UpEdges =
    [
        "E-UP-HK-APPR",
        "E-UP-HK-PF",
        "E-UP-HK-THROAT",
        "E-UP-MID",
        "E-UP-DIH-PF",
        "E-UP-DIH-THROAT",
        "E-UP-DIH-DEP",
    ];

    public static readonly string[] DnEdges =
    [
        "E-DN-HK-APPR",
        "E-DN-HK-PF",
        "E-DN-HK-THROAT",
        "E-DN-MID",
        "E-DN-DIH-PF",
        "E-DN-DIH-THROAT",
        "E-DN-DIH-DEP",
    ];

    public static string Find(string relative)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            var candidate = Path.Combine(dir.FullName, relative);
            if (File.Exists(candidate))
            {
                return candidate;
            }

            dir = dir.Parent;
        }

        throw new FileNotFoundException($"Could not find {relative} from {AppContext.BaseDirectory}.");
    }

    public static TrainPose Pose(string id, string edgeId, double offset, GuidewayDirection facing, double length = 40)
        => new(id, edgeId, offset, facing, length);

    public static RouteLock Route(
        string trainId,
        IReadOnlyList<string> edgeIds,
        params (string SwitchId, SwitchPosition Position)[] switches)
    {
        var positions = new Dictionary<string, SwitchPosition>(StringComparer.Ordinal);
        foreach (var (switchId, position) in switches)
        {
            positions[switchId] = position;
        }

        return new RouteLock("R-" + trainId, trainId, edgeIds, positions);
    }

    public static MaScanRequest Request(
        GuidewayDirection gd,
        TrainPose subject,
        RouteLock? route,
        params TrainPose[] others)
    {
        var trains = new List<TrainPose> { subject };
        trains.AddRange(others);
        IReadOnlyList<RouteLock> locks = route is null ? [] : [route];
        return new MaScanRequest(subject.TrainId, gd, trains, locks);
    }

    public static void Eq(double expected, double actual) => Assert.Equal(expected, actual);
}
