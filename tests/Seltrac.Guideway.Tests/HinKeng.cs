using Seltrac.Guideway;
using Seltrac.Guideway.Ma;

namespace Seltrac.Guideway.Tests;

internal static class HinKeng
{
    public static GuidewayGraph Graph { get; } = GuidewayLoader.LoadFile(Find("schema/hin-keng.guideway.json"));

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

    public static DirectedEdge With(string edgeId) => new(edgeId, EdgeSense.With);

    public static DirectedEdge Against(string edgeId) => new(edgeId, EdgeSense.Against);

    public static TrainPose Pose(string id, string edgeId, double offset, EdgeSense heading, double length = 40)
        => new(id, edgeId, offset, heading, length);

    public static RouteLock Route(
        string trainId,
        IReadOnlyList<DirectedEdge> path,
        params (string SwitchId, SwitchPosition Position)[] switches)
    {
        var positions = new Dictionary<string, SwitchPosition>(StringComparer.Ordinal);
        foreach (var (switchId, position) in switches)
        {
            positions[switchId] = position;
        }

        return new RouteLock("R-" + trainId, trainId, path, positions);
    }

    public static MaScanRequest Request(TrainPose subject, RouteLock? route, params TrainPose[] others)
    {
        var trains = new List<TrainPose> { subject };
        trains.AddRange(others);
        IReadOnlyList<RouteLock> locks = route is null ? [] : [route];
        return new MaScanRequest(subject.TrainId, trains, locks);
    }
}
