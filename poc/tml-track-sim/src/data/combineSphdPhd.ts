import type { ControlPoint, NamedAlignment } from "./types";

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
  const alignments = [...kept, ...combined];

  return { alignments, combined, omitted, notes };
}
