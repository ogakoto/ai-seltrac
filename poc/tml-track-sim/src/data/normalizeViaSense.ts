import type { ControlPoint, NamedAlignment, PointType } from "./types";
import { buildAlignment } from "../geometry/alignment";
import { tangentSnapToTrack } from "../network/trackNetwork";

const MAIN_NAMES = new Set(["TML_Up", "TML_Down"]);

/** Directional point-type swap when reversing travel / chainage sense. */
const TYPE_SWAP: Partial<Record<PointType, PointType>> = {
  POB: "POE",
  POE: "POB",
  PC: "PT",
  PT: "PC",
  TS: "ST",
  ST: "TS",
  SC: "CS",
  CS: "SC",
  EQNBK: "EQNAHD",
  EQNAHD: "EQNBK",
};

function swapType(t: PointType): PointType {
  return TYPE_SWAP[t] ?? t;
}

function clonePoint(p: ControlPoint): ControlPoint {
  return { ...p };
}

/**
 * Reverse chainage / travel sense of an alignment (MOS → TML).
 * - Reverses point order and remaps chainage to the same span
 * - Swaps directional types (PC↔PT, TS↔ST, …)
 * - Moves segment radius onto the new curve start and flips its sign
 * - Swaps sheet tangent anchors (T1↔T2)
 */
export function reverseAlignmentSense(aln: NamedAlignment): NamedAlignment {
  return {
    name: aln.name,
    points: reversePointList(aln.points),
    sheetPoints: reversePointList(aln.sheetPoints),
  };
}

function reversePointList(points: ControlPoint[]): ControlPoint[] {
  if (points.length < 2) return points.map(clonePoint);

  const sMin = points[0].chainage;
  const sMax = points[points.length - 1].chainage;
  const n = points.length;

  // Base reverse + type/tangent/chainage remap (radii cleared, reassigned below).
  const out: ControlPoint[] = points
    .slice()
    .reverse()
    .map((p) => {
      const q = clonePoint(p);
      q.type = swapType(p.type);
      q.chainage = sMax + sMin - p.chainage;
      if (p.rawChainage != null) {
        // Raw sheet values stay with the physical point; prefix too.
        q.rawChainage = p.rawChainage;
        q.chainagePrefix = p.chainagePrefix;
      }
      // T1 = back, T2 = ahead relative to travel — swap on reverse.
      q.tangentNorthing1 = p.tangentNorthing2;
      q.tangentEasting1 = p.tangentEasting2;
      q.tangentNorthing2 = p.tangentNorthing1;
      q.tangentEasting2 = p.tangentEasting1;
      q.radius = undefined;
      return q;
    });

  // Radius / cant lived on the curve *start* in the old sense. After reverse,
  // the old end becomes the new start — move R there (flip hand) and remount
  // unsigned cantMm (do not invent signed sheet cant).
  for (const p of out) {
    p.cantMm = undefined;
  }
  for (let i = 0; i < n - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const r = a.radius ?? b.radius;
    const cant =
      a.cantMm != null
        ? Math.abs(a.cantMm)
        : b.cantMm != null
          ? Math.abs(b.cantMm)
          : undefined;
    const isCurve =
      (a.type === "PC" && b.type === "PT") ||
      (a.type === "SC" && (b.type === "CS" || b.type === "PT" || b.type === "CC")) ||
      (a.type === "CC" && (b.type === "CS" || b.type === "PT" || b.type === "CC")) ||
      (a.type === "PC" && (b.type === "CS" || b.type === "CC"));
    if (!isCurve) continue;
    // Old end b → new index n-1-(i+1); that point is the new curve start.
    const newStartIdx = n - 1 - (i + 1);
    if (r != null && r !== 0) out[newStartIdx].radius = -r;
    if (cant != null) out[newStartIdx].cantMm = cant;
  }

  // Spiral lengths: keep on the same physical vertex (already on out via clone).
  return out;
}

export interface NormalizeViaResult {
  alignments: NamedAlignment[];
  /** Alignments whose chainage/travel sense was reversed. */
  reversed: string[];
  notes: string[];
}

/**
 * Recalculate every non-mainline alignment so its increasing chainage matches
 * TML Up/Down sense at the joins (MOS-era vias often run the opposite way).
 * Mainline `TML_Up` / `TML_Down` are left unchanged.
 */
export function normalizeNonMainlineToMainSense(
  sources: NamedAlignment[],
  opts?: {
    /** Snap distance to treat a tip as joining a main (m). */
    joinTolM?: number;
    sampleStep?: number;
  },
): NormalizeViaResult {
  const joinTolM = opts?.joinTolM ?? 25;
  const sampleStep = opts?.sampleStep ?? 2;

  const mains = sources.filter((a) => MAIN_NAMES.has(a.name));
  const vias = sources.filter((a) => !MAIN_NAMES.has(a.name));
  if (mains.length < 1) {
    return { alignments: sources, reversed: [], notes: ["no mainline present"] };
  }

  const origin = {
    easting: (mains[0].points[0].easting ??
      mains.find((m) => m.points[0]?.easting != null)?.points[0].easting)!,
    northing: (mains[0].points[0].northing ??
      mains.find((m) => m.points[0]?.northing != null)?.points[0].northing)!,
  };

  const mainModels = mains.map((m) =>
    buildAlignment(m.name, m.points, sampleStep, origin),
  );

  const reversed: string[] = [];
  const notes: string[] = [];
  const outVias: NamedAlignment[] = [];

  for (const via of vias) {
    if (via.points.length < 2) {
      outVias.push(via);
      continue;
    }

    let working = via;
    let model = buildAlignment(via.name, via.points, sampleStep, origin);
    const tipA = model.poseAt(model.sMin);
    const tipB = model.poseAt(model.sMax);

    let bestA: { main: string; s: number; dist: number; dH: number } | null =
      null;
    let bestB: { main: string; s: number; dist: number; dH: number } | null =
      null;

    for (const main of mainModels) {
      const sa = tangentSnapToTrack(main, tipA, 120);
      const sb = tangentSnapToTrack(main, tipB, 120);
      if (!bestA || sa.dist < bestA.dist) {
        bestA = { main: main.name, s: sa.s, dist: sa.dist, dH: sa.dH };
      }
      if (!bestB || sb.dist < bestB.dist) {
        bestB = { main: main.name, s: sb.s, dist: sb.dist, dH: sb.dH };
      }
    }

    const joins =
      bestA &&
      bestB &&
      bestA.dist <= joinTolM &&
      bestB.dist <= joinTolM;

    if (joins) {
      // Via increasing chainage should run with increasing main chainage.
      const opposed = bestA!.s > bestB!.s + 1.0;
      if (opposed) {
        working = reverseAlignmentSense(via);
        model = buildAlignment(working.name, working.points, sampleStep, origin);
        reversed.push(via.name);
        notes.push(
          `${via.name}: reversed (MOS-style) — tip mainS ${bestA!.s.toFixed(1)}→${bestB!.s.toFixed(1)} was opposed to via chainage`,
        );
      }
    }

    // After optional reverse: if tip headings still sit ~θ off the main through
    // tangent, try flipping all radius signs (hand convention vs main).
    const flipped = tryFlipRadiiIfImproves(working, model, mainModels);
    if (flipped) {
      working = flipped.aln;
      notes.push(
        `${via.name}: flipped ±R to match main through-tangents (ΔdH ${flipped.beforeDh.toFixed(2)}°→${flipped.afterDh.toFixed(2)}°)`,
      );
    }

    outVias.push(working);
  }

  // Preserve original main order + vias
  const byName = new Map(sources.map((s) => [s.name, s]));
  for (const v of outVias) byName.set(v.name, v);
  const alignments = sources.map((s) => byName.get(s.name)!);

  return { alignments, reversed, notes };
}

function flipAllRadii(aln: NamedAlignment): NamedAlignment {
  const flip = (p: ControlPoint): ControlPoint =>
    p.radius != null && p.radius !== 0
      ? { ...p, radius: -p.radius }
      : { ...p };
  return {
    name: aln.name,
    points: aln.points.map(flip),
    sheetPoints: aln.sheetPoints.map(flip),
  };
}

function tryFlipRadiiIfImproves(
  aln: NamedAlignment,
  model: ReturnType<typeof buildAlignment>,
  mainModels: ReturnType<typeof buildAlignment>[],
): { aln: NamedAlignment; beforeDh: number; afterDh: number } | null {
  const score = (m: typeof model) => {
    const tipA = m.poseAt(m.sMin);
    const tipB = m.poseAt(m.sMax);
    let dA = Infinity;
    let dB = Infinity;
    for (const main of mainModels) {
      const sa = tangentSnapToTrack(main, tipA, 120);
      const sb = tangentSnapToTrack(main, tipB, 120);
      if (sa.dist < 5) dA = Math.min(dA, sa.dH);
      if (sb.dist < 5) dB = Math.min(dB, sb.dH);
    }
    if (!Number.isFinite(dA) && !Number.isFinite(dB)) return null;
    const vals = [dA, dB].filter((x) => Number.isFinite(x));
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  };

  const before = score(model);
  if (before == null || before < 1.0) return null; // already fine

  const flipped = flipAllRadii(aln);
  const origin = {
    easting: model.originEasting,
    northing: model.originNorthing,
  };
  const m2 = buildAlignment(flipped.name, flipped.points, 1, {
    easting: origin.easting,
    northing: origin.northing,
  });
  const after = score(m2);
  if (after == null) return null;
  // Require clear improvement (e.g. 4° → 0°)
  if (after < before - 1.0 && after < 1.5) {
    return { aln: flipped, beforeDh: before, afterDh: after };
  }
  return null;
}

export function isMainlineName(name: string): boolean {
  return MAIN_NAMES.has(name);
}
