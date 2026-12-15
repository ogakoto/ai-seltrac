namespace Seltrac.Guideway;

/// <summary>The guideway file is missing, unreadable, or fails its invariants.</summary>
public sealed class GuidewayLoadException : Exception
{
    public GuidewayLoadException(string message)
        : base(message)
    {
    }

    public GuidewayLoadException(string message, Exception inner)
        : base(message, inner)
    {
    }
}
