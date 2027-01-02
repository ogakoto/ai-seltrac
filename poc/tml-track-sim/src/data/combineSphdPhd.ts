import type { ControlPoint, NamedAlignment } from "./types";
import type { NamedVerticalAlignment, VerticalControlPoint } from "./verticalTypes";
import { buildAlignment } from "../geometry/alignment";
import { buildVerticalProfile } from "../geometry/verticalProfile";
import { nearestOnTrack } from "../network/trackNetwork";

/**
 * SPHD_* = new (TML-era) alignment; PHD_* = old. Where they share a corridor,
 * prefer SPHD geometry; append the old exclusive tail after the new tip merges
 * back onto the old road. Source pairs are omitted from the package.
 *
 * Combined names: `COMB_<oldName>` (e.g. COMB_PHD_W11).
 */
export const SPHD_PHD_REALIGN_PAIRS: ReadonlyArray<{
  neu: string;
  old: string;
  combined: string;
}> = [
  { neu: "SPHD_W11", old: "PHD_W11", combined: "COMB_PHD_W11" },
  { neu: "SPHD_W12", old: "PHD_W12", combined: "COMB_PHD_W12" },
  { neu: "SPHD_M01", old: "PHD_M1", combined: "COMB_PHD_M1" },
  { neu: "SPHD_M02", old: "PHD_M2", combined: "COMB_PHD_M2" },
];

export const OMITTED_SPHD_PHD_SOURCES: ReadonlySet<string> = new Set(
  SPHD_PHD_REALIGN_PAIRS.flatMap((p) => [p.neu, p.old]),
);

/**
 * After combine, W11/W12 share a long west throat with M2. Keep M2 as owner;
 * trim branch starts at the first control that begins leaving M2.
 */
export const COMB_SHARED_THROAT_TRIMS: ReadonlyArray<{
  host: string;
  branch: string;
}> = [
  { host: "COMB_PHD_M2", branch: "COMB_PHD_W11" },
  { host: "COMB_PHD_M2", branch: "COMB_PHD_W12" },
];

const THROAT_SEP_M = 0.75;
const THROAT_DH_DEG = 5;

function clonePoint(p: ControlPoint): ControlPoint {
  return { ...p };
}

/**
 * Stitch: all new sheet geom points, then old points with chainage beyond the
 * new tip (exclusive old tail). Trailing new POE is kept as a seam waypoint
 * (merge back onto old) before the old tail controls.
 */
export function stitchNewOverOld(
  neu: NamedAlignment,
  old: NamedAlignment,
  combinedName: string,
): NamedAlignment {
  if (neu.points.length < 2 || old.points.length < 2) {
    throw new Error(`stitchNewOverOld: short alignment ${neu.name}/${old.name}`);
  }
  const newEnd = neu.points[neu.points.length - 1].chainage;
  const head = neu.points.map(clonePoint);
  // If new ends with POE, keep it as the seam; do not also pull an old point
  // at the same station.
  const tail = old.points
    .filter((p) => p.chainage > newEnd + 0.05)
    .map(clonePoint);

  if (!tail.length) {
    // New fully covers old span — combined is just the new road (rename).
    return {
      name: combinedName,
      points: head,
      sheetPoints: neu.sheetPoints.map(clonePoint),
    };
  }

  const points = [...head, ...tail];
  // sheetPoints: new sheet rows + old sheet rows beyond seam
  const sheetHead = neu.sheetPoints.map(clonePoint);
  const sheetTail = old.sheetPoints
    .filter((p) => p.chainage > newEnd + 0.05)
    .map(clonePoint);

  return {
    name: combinedName,
    points,
    sheetPoints: [...sheetHead, ...sheetTail],
  };
}

export type CombineSphdPhdResult = {
  alignments: NamedAlignment[];
  combined: NamedAlignment[];
  omitted: string[];
  notes: string[];
};

function absDhDeg(a: number, b: number): number {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  const deg = (Math.abs(d) * 180) / Math.PI;
  return Math.min(deg, Math.abs(180 - deg));
}

function segmentOnHost(
  branch: ReturnType<typeof buildAlignment>,
  host: ReturnType<typeof buildAlignment>,
  s0: number,
  s1: number,
): boolean {
  const lo = Math.min(s0, s1);
  const hi = Math.max(s0, s1);
  const step = Math.max(0.5, (hi - lo) / 8);
  for (let s = lo; s <= hi + 1e-9; s += step) {
    const ss = Math.min(s, hi);
    const p = branch.poseAt(ss);
    const n = nearestOnTrack(host, p.x, p.y);
    const hp = host.poseAt(n.s);
    if (n.dist > THROAT_SEP_M || absDhDeg(p.heading, hp.heading) > THROAT_DH_DEG) {
      return false;
    }
  }
  return true;
}

/**
 * Drop branch geom/sheet points before the first control that starts leaving
 * the host corridor (shared throat stays on the host only).
 */
export function trimBranchStartOffHost(
  branch: NamedAlignment,
  host: NamedAlignment,
  origin: { easting: number; northing: number },
): { alignment: NamedAlignment; note: string | null } {
  if (branch.points.length < 3 || host.points.length < 2) {
    return { alignment: branch, note: null };
  }
  const bModel = buildAlignment(branch.name, branch.points, 1, origin);
  const hModel = buildAlignment(host.name, host.points, 1, origin);
  const ctrls = bModel.controlLocal;
  if (ctrls.length < 2) return { alignment: branch, note: null };

  let cutS: number | null = null;
  for (let i = 0; i < ctrls.length - 1; i++) {
    const a = ctrls[i];
    const b = ctrls[i + 1];
    if (segmentOnHost(bModel, hModel, a.chainage, b.chainage)) continue;
    // First segment that leaves host — keep from this segment's start control.
    cutS = a.chainage;
    break;
  }
  if (cutS == null || cutS <= ctrls[0].chainage + 0.05) {
    return { alignment: branch, note: null };
  }

  const points = branch.points.filter((p) => p.chainage >= cutS! - 0.05);
  const sheetPoints = branch.sheetPoints.filter(
    (p) => p.chainage >= cutS! - 0.05,
  );
  if (points.length < 2) return { alignment: branch, note: null };

  const trimmed: NamedAlignment = {
    name: branch.name,
    points: points.map(clonePoint),
    sheetPoints: sheetPoints.map(clonePoint),
  };
  const dropped = branch.points.length - trimmed.points.length;
  const note =
    `${branch.name}: trim shared start on ${host.name} ` +
    `(drop ${dropped} pts before ${ctrls.find((c) => Math.abs(c.chainage - cutS!) < 0.05)?.type ?? "ctrl"}@${cutS.toFixed(2)}; ` +
    `throat stays on ${host.name})`;
  return { alignment: trimmed, note };
}

/**
 * Drop SPHD/PHD source pairs and insert combined tracks (SPHD preferred).
 * Call after sense-normalize so radii/hands are already settled.
 */
export function combineSphdPhdRealigned(
  sources: NamedAlignment[],
): CombineSphdPhdResult {
  const byName = new Map(sources.map((a) => [a.name, a]));
  const notes: string[] = [];
  const combined: NamedAlignment[] = [];
  const omitted: string[] = [];

  for (const pair of SPHD_PHD_REALIGN_PAIRS) {
    const neu = byName.get(pair.neu);
    const old = byName.get(pair.old);
    if (!neu || !old) {
      notes.push(
        `skip ${pair.combined}: missing ${!neu ? pair.neu : ""} ${!old ? pair.old : ""}`.trim(),
      );
      continue;
    }
    const stitched = stitchNewOverOld(neu, old, pair.combined);
    combined.push(stitched);
    omitted.push(pair.neu, pair.old);
    const newEnd = neu.points[neu.points.length - 1].chainage;
    const tailN = stitched.points.length - neu.points.length;
    notes.push(
      `${pair.combined}: ${pair.neu} (→ch ${newEnd.toFixed(1)}) + ${tailN} old-tail pts from ${pair.old}; omit ${pair.neu}, ${pair.old}`,
    );
  }

  const omit = new Set(omitted);
  const kept = sources.filter((a) => !omit.has(a.name));
  // Insert combined after other PHD/SPHD for stable ordering
  let alignments = [...kept, ...combined];

  // Shared west throat: keep COMB_PHD_M2, trim W11/W12 starts.
  const main = sources.find((a) => a.name === "TML_Down") ?? kept[0];
  if (main?.points[0]?.easting != null && main.points[0].northing != null) {
    const origin = {
      easting: main.points[0].easting,
      northing: main.points[0].northing,
    };
    const map = new Map(alignments.map((a) => [a.name, a]));
    for (const t of COMB_SHARED_THROAT_TRIMS) {
      const host = map.get(t.host);
      const branch = map.get(t.branch);
      if (!host || !branch) {
        notes.push(`skip throat trim ${t.branch}: missing host/branch`);
        continue;
      }
      const { alignment, note } = trimBranchStartOffHost(branch, host, origin);
      if (note) {
        map.set(t.branch, alignment);
        notes.push(note);
      }
    }
    alignments = [...map.values()];
  }

  const combinedNames = new Set(SPHD_PHD_REALIGN_PAIRS.map((p) => p.combined));
  return {
    alignments,
    combined: alignments.filter((a) => combinedNames.has(a.name)),
    omitted,
    notes,
  };
}

/**
 * Sheet VA is named SPHD_*; live HA is COMB_PHD_*. Rename and clip VA to the
 * prepared COMB span (W11/W12 throat head stays on COMB_PHD_M2 via SPHD_M02 VA).
 */
export function aliasSphdVerticalToCombined(
  vaAlignments: NamedVerticalAlignment[],
  haAlignments: NamedAlignment[],
): { alignments: NamedVerticalAlignment[]; notes: string[] } {
  const neuToComb = new Map(
    SPHD_PHD_REALIGN_PAIRS.map((p) => [p.neu, p.combined]),
  );
  const haByName = new Map(haAlignments.map((a) => [a.name, a]));
  const notes: string[] = [];
  const out: NamedVerticalAlignment[] = [];

  for (const va of vaAlignments) {
    const combName = neuToComb.get(va.name);
    if (!combName) {
      out.push(va);
      continue;
    }
    const ha = haByName.get(combName);
    if (!ha?.points.length) {
      notes.push(
        `[va] ${va.name}→${combName}: no prepared HA — keep sheet name`,
      );
      out.push(va);
      continue;
    }
    const clipped = clipVerticalToHaSpan(va, ha, combName);
    out.push(clipped.alignment);
    if (clipped.note) notes.push(clipped.note);
  }
  return { alignments: out, notes };
}

function clipVerticalToHaSpan(
  va: NamedVerticalAlignment,
  ha: NamedAlignment,
  combName: string,
): { alignment: NamedVerticalAlignment; note?: string } {
  const ha0 = ha.points[0].chainage;
  const ha1 = ha.points[ha.points.length - 1].chainage;
  const profile = buildVerticalProfile(va);
  const geom = va.sheetPoints.filter(
    (p) =>
      p.type === "POB" ||
      p.type === "POE" ||
      p.type === "PVC" ||
      p.type === "PVI" ||
      p.type === "PVT",
  );
  if (!geom.length) {
    return { alignment: { ...va, name: combName } };
  }

  const kept = geom.filter(
    (p) => p.chainage >= ha0 - 0.05 && p.chainage <= ha1 + 0.05,
  );
  const droppedHead = geom.filter((p) => p.chainage < ha0 - 0.05).length;
  const droppedTail = geom.filter((p) => p.chainage > ha1 + 0.05).length;

  const sheetPoints: VerticalControlPoint[] = [];

  // POB at max(sheet POB, HA start) so throat-trimmed COMB spans stay in-domain.
  const needSynthPob = !kept.length || kept[0].chainage > ha0 + 0.05;
  if (needSynthPob) {
    sheetPoints.push({
      type: "POB",
      chainage: ha0,
      elevation: profile.elevAt(ha0),
      gradePercent: profile.gradePercentAt(ha0),
    });
  }

  for (const p of kept) {
    if (p.type === "POB" && needSynthPob) continue;
    if (p.type === "POB" && !needSynthPob && p.chainage < ha0 - 0.05) continue;
    // If first kept is POB slightly after ha0, still OK; if POB before was
    // dropped, needSynthPob already added HA-start POB.
    if (
      sheetPoints.length &&
      Math.abs(sheetPoints[sheetPoints.length - 1].chainage - p.chainage) < 1e-6
    ) {
      continue;
    }
    if (p.type === "POE") continue; // rebuild POE below
    sheetPoints.push({ ...p });
  }

  // POE at HA end when COMB has old PHD tail beyond SPHD VA; else sheet POE.
  const sheetPoe = geom.find((p) => p.type === "POE");
  const poeS = ha1;
  const poeZ = profile.elevAt(Math.min(poeS, profile.sMax));
  const poeG = profile.gradePercentAt(Math.min(poeS, profile.sMax));
  sheetPoints.push({
    type: "POE",
    chainage: poeS,
    elevation: sheetPoe?.elevation != null && poeS <= profile.sMax + 0.05
      ? sheetPoe.elevation
      : poeZ,
    gradePercent: sheetPoe?.gradePercent ?? poeG,
  });

  const points = sheetPoints.filter(
    (p) =>
      p.type === "POB" ||
      p.type === "POE" ||
      p.type === "PVC" ||
      p.type === "PVI" ||
      p.type === "PVT",
  );

  const note = `[va] ${va.name}→${combName}: clip head=${droppedHead} tail=${droppedTail} → ${points[0]?.chainage.toFixed(2)}…${points.at(-1)?.chainage.toFixed(2)}`;

  return {
    alignment: { name: combName, points, sheetPoints },
    note,
  };
}
