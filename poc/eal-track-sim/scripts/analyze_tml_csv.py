#!/usr/bin/env python3
"""Inventory and geometry-join analysis for TML test_alignment.csv."""

from __future__ import annotations

import csv
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

GEOM = {"POB", "POE", "TS", "SC", "CS", "ST", "PC", "PT", "SS", "CC"}


def fnum(v: str | None) -> float | None:
    if v is None:
        return None
    t = str(v).strip()
    if not t:
        return None
    try:
        return float(t)
    except ValueError:
        return None


def dist(a, b) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def heading(p0, p1) -> float:
    return math.atan2(p1[1] - p0[1], p1[0] - p0[0])


def ang_diff_deg(a: float, b: float) -> float:
    d = (a - b + math.pi) % (2 * math.pi) - math.pi
    return abs(d) * 180 / math.pi


def load(path: Path):
    with path.open(newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def inventory(rows):
    print("=== rows", len(rows))
    print("=== columns", list(rows[0].keys()))
    print("\n=== Alignment names ===")
    for n, c in sorted(Counter(r["Alignment Name"] for r in rows).items()):
        print(f"  {n:40} {c:5}")
    print("\n=== Point types ===")
    for n, c in Counter(r["Point Type"] for r in rows).most_common():
        print(f"  {n:12} {c:5}")
    print("\n=== Alignment Group ===")
    for n, c in Counter(r.get("Alignment Group", "") for r in rows).most_common():
        label = n if n else "(empty)"
        print(f"  {label:40} {c:5}")

    by = defaultdict(list)
    for r in rows:
        by[r["Alignment Name"]].append(r)

    print("\n=== Extent / prefixes ===")
    for name in sorted(by):
        pts = by[name]
        prefs = Counter(p["Chainage Prefix"] for p in pts)
        types = [p["Point Type"] for p in pts]
        ch0 = pts[0]["Chainage"]
        ch1 = pts[-1]["Chainage"]
        print(
            f"  {name}: {types[0]}->{types[-1]} n={len(pts)} "
            f"ch={ch0}..{ch1} prefixes={dict(prefs)}"
        )
        # EQN pairs
        for i, p in enumerate(pts):
            if p["Point Type"] in ("EQNBK", "EQNAHD"):
                print(
                    f"    [{i}] {p['Point Type']} prefix={p['Chainage Prefix']} "
                    f"ch={p['Chainage']} orig={p.get('Original Chainage','')}"
                )
    return by


def geom_points(rows):
    out = []
    for r in rows:
        if r["Point Type"] not in GEOM:
            continue
        n = fnum(r["Northing"])
        e = fnum(r["Easting"])
        ch = fnum(r["Chainage"])
        if n is None or e is None or ch is None:
            continue
        out.append(
            {
                "type": r["Point Type"],
                "prefix": r["Chainage Prefix"],
                "ch": ch,
                "n": n,
                "e": e,
                "r": fnum(r.get("Radius")),
                "spiral": fnum(r.get("Sprial Length") or r.get("Spiral Length")),
            }
        )
    return out


def apply_eqn_offset(rows):
    """Return geom points with continuous chainage like parseAlignmentCsv."""
    offset = 0.0
    pending = None
    pts = []
    for r in rows:
        t = r["Point Type"]
        ch = fnum(r["Chainage"])
        if t == "EQNBK":
            pending = ch
            continue
        if t == "EQNAHD":
            if pending is not None and ch is not None:
                offset += pending - ch
                pending = None
            continue
        if t not in GEOM:
            continue
        n = fnum(r["Northing"])
        e = fnum(r["Easting"])
        if n is None or e is None or ch is None:
            continue
        pts.append(
            {
                "type": t,
                "prefix": r["Chainage Prefix"],
                "ch": ch + offset,
                "raw": ch,
                "n": n,
                "e": e,
                "r": fnum(r.get("Radius")),
                "spiral": fnum(r.get("Sprial Length") or r.get("Spiral Length")),
            }
        )
    return pts


def check_internal(name: str, pts):
    print(f"\n--- Internal checks: {name} ({len(pts)} geom pts) ---")
    if len(pts) < 2:
        print("  too few points")
        return

    # chainage monotonic
    nonmono = []
    for i in range(1, len(pts)):
        if pts[i]["ch"] < pts[i - 1]["ch"] - 1e-6:
            nonmono.append((i, pts[i - 1], pts[i]))
    if nonmono:
        print(f"  NON-MONOTONIC chainage: {len(nonmono)}")
        for i, a, b in nonmono[:8]:
            print(
                f"    @{i} {a['type']} ch={a['ch']:.3f} -> {b['type']} ch={b['ch']:.3f}"
            )
    else:
        print(f"  chainage monotonic OK  range={pts[0]['ch']:.3f}..{pts[-1]['ch']:.3f}")

    # consecutive XY vs Δch
    jumps = []
    for i in range(1, len(pts)):
        a, b = pts[i - 1], pts[i]
        dxy = dist((a["e"], a["n"]), (b["e"], b["n"]))
        dch = b["ch"] - a["ch"]
        if dch < 1e-9:
            if dxy > 0.05:
                jumps.append((i, a, b, dxy, dch, "zero-dch but xy jump"))
            continue
        ratio = dxy / dch
        # chord vs chainage: for gentle curves ~1; large mismatch = bad join
        if abs(dxy - dch) > 0.5 and (ratio < 0.85 or ratio > 1.15 or abs(dxy - dch) > 2):
            jumps.append((i, a, b, dxy, dch, f"ratio={ratio:.3f}"))
    if jumps:
        print(f"  CHORD/CHAINAGE mismatches: {len(jumps)}")
        for i, a, b, dxy, dch, note in jumps[:12]:
            print(
                f"    @{i} {a['type']}({a['ch']:.3f})->{b['type']}({b['ch']:.3f}) "
                f"dxy={dxy:.3f} dch={dch:.3f} {note}"
            )
    else:
        print("  chord vs chainage OK (within thresholds)")

    # duplicate / near-duplicate stations
    dups = []
    for i in range(1, len(pts)):
        a, b = pts[i - 1], pts[i]
        dxy = dist((a["e"], a["n"]), (b["e"], b["n"]))
        dch = abs(b["ch"] - a["ch"])
        if dxy < 0.05 and dch < 0.05 and a["type"] != b["type"]:
            dups.append((i, a, b, dxy, dch))
    if dups:
        print(f"  NEAR-COINCIDENT different types: {len(dups)}")
        for i, a, b, dxy, dch in dups[:10]:
            print(
                f"    @{i} {a['type']}->{b['type']} dxy={dxy*1000:.1f}mm dch={dch*1000:.1f}mm"
            )

    # PT/PC join (common tangent splice)
    for i in range(1, len(pts)):
        a, b = pts[i - 1], pts[i]
        if {a["type"], b["type"]} == {"PT", "PC"}:
            dxy = dist((a["e"], a["n"]), (b["e"], b["n"]))
            dch = abs(b["ch"] - a["ch"])
            print(
                f"  PT/PC splice @{i}: dxy={dxy*1000:.2f}mm dch={dch*1000:.2f}mm "
                f"types={a['type']}->{b['type']}"
            )


def nearest_pair(a_pts, b_pts, max_dist=50.0):
    """Find close approaches between two polylines (control points)."""
    hits = []
    for i, a in enumerate(a_pts):
        best = None
        for j, b in enumerate(b_pts):
            d = dist((a["e"], a["n"]), (b["e"], b["n"]))
            if d <= max_dist and (best is None or d < best[0]):
                best = (d, j, b)
        if best:
            hits.append((best[0], i, a, best[1], best[2]))
    hits.sort(key=lambda x: x[0])
    return hits


def endpoint_heading(pts, at_start: bool) -> float | None:
    if len(pts) < 2:
        return None
    if at_start:
        return heading((pts[0]["e"], pts[0]["n"]), (pts[1]["e"], pts[1]["n"]))
    return heading((pts[-2]["e"], pts[-2]["n"]), (pts[-1]["e"], pts[-1]["n"]))


def check_cross_alignments(by_geom: dict[str, list]):
    print("\n=== Cross-alignment proximity / join candidates ===")
    names = sorted(by_geom)
    for i, na in enumerate(names):
        for nb in names[i + 1 :]:
            a = by_geom[na]
            b = by_geom[nb]
            # endpoint-to-any close approaches
            ends_a = [
                (0, a[0], True),
                (len(a) - 1, a[-1], False),
            ]
            ends_b = [
                (0, b[0], True),
                (len(b) - 1, b[-1], False),
            ]
            reports = []
            for ia, pa, a_start in ends_a:
                for ib, pb, b_start in ends_b:
                    d = dist((pa["e"], pa["n"]), (pb["e"], pb["n"]))
                    if d < 5.0:
                        ha = endpoint_heading(a, a_start)
                        hb = endpoint_heading(b, b_start)
                        dH = None
                        if ha is not None and hb is not None:
                            # also try reverse sense
                            dH = min(
                                ang_diff_deg(ha, hb),
                                ang_diff_deg(ha, hb + math.pi),
                            )
                        reports.append(
                            (
                                "END-END",
                                d,
                                dH,
                                pa,
                                pb,
                                a_start,
                                b_start,
                            )
                        )

            # any control points within 0.5m (overlap / shared vertex)
            shared = []
            for pa in a:
                for pb in b:
                    d = dist((pa["e"], pa["n"]), (pb["e"], pb["n"]))
                    if d < 0.5:
                        shared.append((d, pa, pb))
            shared.sort(key=lambda x: x[0])

            # dense sampling of near approaches along whole alignment (control pts)
            near = nearest_pair(a, b, max_dist=2.0)
            near_unique = []
            seen = set()
            for hit in near:
                key = (hit[1], hit[3])
                if key in seen:
                    continue
                seen.add(key)
                near_unique.append(hit)
                if len(near_unique) >= 8:
                    break

            if not reports and not shared and not near_unique:
                continue

            print(f"\n  {na}  <->  {nb}")
            for kind, d, dH, pa, pb, a_start, b_start in reports:
                side_a = "start" if a_start else "end"
                side_b = "start" if b_start else "end"
                tang = (
                    f"dH={dH:.2f}deg"
                    if dH is not None
                    else "dH=?"
                )
                flag = ""
                if dH is not None and dH > 2.0:
                    flag = " ** NON-TANGENT **"
                elif d > 0.05:
                    flag = " ** POSITION MISMATCH **"
                print(
                    f"    {kind} {side_a}/{side_b}: d={d*1000:.1f}mm {tang} "
                    f"{pa['type']}@{pa['ch']:.3f} vs {pb['type']}@{pb['ch']:.3f}{flag}"
                )
            if shared:
                print(f"    shared vertices (<0.5m): {len(shared)}")
                for d, pa, pb in shared[:6]:
                    print(
                        f"      d={d*1000:.1f}mm  {pa['type']}@{pa['ch']:.3f} "
                        f"vs {pb['type']}@{pb['ch']:.3f}"
                    )
            if near_unique and not shared:
                print(f"    near control points (<2m): {len(near)}")
                for d, ia, pa, ib, pb in near_unique[:6]:
                    print(
                        f"      d={d:.3f}m  {pa['type']}@{pa['ch']:.3f} "
                        f"vs {pb['type']}@{pb['ch']:.3f}"
                    )


def overlap_chainage_xy(by_geom: dict[str, list], tol_m=0.15, window=80.0):
    """Detect stretches where two alignments share nearly the same XY over chainage."""
    print("\n=== Overlap / coincident corridor scan (control-point based) ===")
    names = sorted(by_geom)
    for i, na in enumerate(names):
        for nb in names[i + 1 :]:
            a = by_geom[na]
            b = by_geom[nb]
            hits = []
            for pa in a:
                best = None
                for pb in b:
                    d = dist((pa["e"], pa["n"]), (pb["e"], pb["n"]))
                    if best is None or d < best[0]:
                        best = (d, pb)
                if best and best[0] <= tol_m:
                    hits.append((pa, best[1], best[0]))
            if len(hits) < 2:
                continue
            # cluster by index continuity roughly via chainage runs
            print(
                f"  {na} <-> {nb}: {len(hits)} coincident pts (tol={tol_m}m) "
                f"first {hits[0][0]['type']}@{hits[0][0]['ch']:.1f} "
                f"last {hits[-1][0]['type']}@{hits[-1][0]['ch']:.1f}"
            )


def main():
    path = Path(sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\Timo\OneDrive\test_alignment.csv")
    rows = load(path)
    by = inventory(rows)

    by_geom = {}
    for name, rlist in by.items():
        pts = apply_eqn_offset(rlist)
        by_geom[name] = pts
        check_internal(name, pts)

    check_cross_alignments(by_geom)
    overlap_chainage_xy(by_geom)

    # Export TML-only CSV for the sim
    out = Path(__file__).resolve().parents[1] / "src" / "data" / "tml_alignment.csv"
    tml_names = [n for n in by if n.upper().startswith("TML")]
    if not tml_names:
        # if file is TML-only without prefix filter
        tml_names = list(by.keys())
    print(f"\n=== Writing filtered CSV ({len(tml_names)} alignments) -> {out}")
    fieldnames = list(rows[0].keys())
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        for r in rows:
            if r["Alignment Name"] in tml_names:
                w.writerow(r)
    print("done")


if __name__ == "__main__":
    main()
