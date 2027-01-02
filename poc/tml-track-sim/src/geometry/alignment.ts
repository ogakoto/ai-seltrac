import type { ControlPoint } from "../data/types";
import {
  curveHand,
  sampleArc,
  sampleClothoid,
  sampleStraight,
} from "./clothoid";
import {
  headingOf,
  hypot,
  normalizeAngle,
  unitFromHeading,
} from "./math";
import type { Pose, SampledPoint, TrackElement, Vec2 } from "./types";
import {
  bankSignFromElement,
  cantFromKnots,
  rollFromCantMm,
  type CantKnot,
} from "./cantProfile";
import {
  elevFromKnots,
  elevOnElement,
  gradeFromKnots,
  gradePercentOnElement,
  vaElementAt,
  type VerticalElement,
} from "./verticalProfile";

export type PoseAtResult = Pose & {
  label: string;
  radius: number;
  /** Active VA segment label (PVC→PVT / grade tangent), or "—". */
  vaLabel: string;
  /** Instantaneous grade percent (same sense as sheet). */
  gradePercent: number;
  /** VC entry/exit grades when on a transitioning curve; else omitted. */
  gradeFrom?: number;
  gradeTo?: number;
};

export interface AlignmentModel {
  name: string;
  originEasting: number;
  originNorthing: number;
  sMin: number;
  sMax: number;
  elements: TrackElement[];
  samples: SampledPoint[];
  controlLocal: {
    type: string;
    x: number;
    y: number;
    chainage: number;
    rawChainage?: number;
    chainagePrefix?: string;
    note?: string;
  }[];
  residuals: { type: string; chainage: number; errorM: number }[];
  /** Compact elev samples for hydrate / poseAt z (optional until VA applied). */
  elevKnots?: { s: number; z: number }[];
  /** Sheet VA segments for HUD (mains with VA; omitted on tip-inherited). */
  vaElements?: VerticalElement[];
  /** Compact cant samples (mm) for hydrate / poseAt roll. */
  cantKnots?: CantKnot[];
  poseAt(chainage: number): PoseAtResult;
}

type LocalPoint = ControlPoint & {
  x: number;
  y: number;
  /** Local circle centre when provided on the sheet. */
  cx?: number;
  cy?: number;
  /** Local sheet tangent anchors (easting→x, northing→y). */
  t1x?: number;
  t1y?: number;
  t2x?: number;
  t2y?: number;
};

function toLocal(
  p: ControlPoint,
  originE: number,
  originN: number,
): {
  x: number;
  y: number;
  cx?: number;
  cy?: number;
  t1x?: number;
  t1y?: number;
  t2x?: number;
  t2y?: number;
} {
  if (p.easting == null || p.northing == null) {
    throw new Error(`Control point ${p.type}@${p.chainage} missing N/E`);
  }
  const out: {
    x: number;
    y: number;
    cx?: number;
    cy?: number;
    t1x?: number;
    t1y?: number;
    t2x?: number;
    t2y?: number;
  } = {
    x: p.easting - originE,
    y: p.northing - originN,
  };
  if (p.circleEasting != null && p.circleNorthing != null) {
    out.cx = p.circleEasting - originE;
    out.cy = p.circleNorthing - originN;
  }
  if (p.tangentEasting1 != null && p.tangentNorthing1 != null) {
    out.t1x = p.tangentEasting1 - originE;
    out.t1y = p.tangentNorthing1 - originN;
  }
  if (p.tangentEasting2 != null && p.tangentNorthing2 != null) {
    out.t2x = p.tangentEasting2 - originE;
    out.t2y = p.tangentNorthing2 - originN;
  }
  return out;
}

/**
 * Sheet tangent heading at a control point.
 * Prefer T1→T2 (back→ahead). Fall back to T1→P or P→T2.
 * If `travel` is given, flip 180° when the sheet tangent opposes travel.
 */
function sheetTangentHeading(
  p: LocalPoint,
  travel?: number,
): number | undefined {
  let h: number | undefined;
  if (p.t1x != null && p.t1y != null && p.t2x != null && p.t2y != null) {
    h = Math.atan2(p.t2y - p.t1y, p.t2x - p.t1x);
  } else if (p.t2x != null && p.t2y != null) {
    h = Math.atan2(p.t2y - p.y, p.t2x - p.x);
  } else if (p.t1x != null && p.t1y != null) {
    h = Math.atan2(p.y - p.t1y, p.x - p.t1x);
  }
  if (h == null || travel == null) return h;
  const d = Math.abs(normalizeAngle(h - travel));
  return d > Math.PI / 2 ? normalizeAngle(h + Math.PI) : h;
}

/**
 * Tangent heading at point P on a circle about C.
 * +R (left / CCW): tangent = rotate(radius) 90° CCW.
 * −R (right / CW): tangent = rotate(radius) 90° CW.
 */
function headingFromCircleCenter(
  point: Vec2,
  center: Vec2,
  signedR: number,
): number {
  const rx = point.x - center.x;
  const ry = point.y - center.y;
  const hand = Math.sign(signedR) || 1;
  const tx = hand > 0 ? -ry : ry;
  const ty = hand > 0 ? rx : -rx;
  return Math.atan2(ty, tx);
}

function findSignedRadiusBefore(local: LocalPoint[], index: number): number {
  for (let i = index; i >= 0; i--) {
    const r = local[i].radius;
    if (r != null && r !== 0) return r;
  }
  throw new Error(`Missing radius before index ${index}`);
}

function resolveHand(
  signedR: number | undefined,
  tangent: { x: number; y: number },
  chord: { x: number; y: number },
): number {
  if (signedR != null && signedR !== 0) return Math.sign(signedR);
  return curveHand(tangent, chord);
}

function evalElement(el: TrackElement, chainage: number): Pose {
  const s = chainage - el.s0;
  if (el.kind === "straight") {
    return sampleStraight(el.start, s);
  }
  if (el.kind === "arc") {
    return sampleArc(el.start, s, el.kappa ?? 0);
  }
  return sampleClothoid(
    el.start,
    s,
    el.length,
    el.kappa0 ?? 0,
    el.kappa1 ?? 0,
    0.2,
  );
}

function isArcPair(a: string, b: string): boolean {
  return (
    (a === "SC" && b === "CS") ||
    (a === "SC" && b === "CC") ||
    (a === "PC" && b === "PT") ||
    (a === "PC" && b === "CS") ||
    (a === "SC" && b === "PT") ||
    (a === "PC" && b === "CC") ||
    (a === "CC" && b === "PT") ||
    (a === "CC" && b === "CC") ||
    (a === "CC" && b === "CS")
  );
}

function isEntrySpiral(a: string, b: string): boolean {
  return (a === "TS" && b === "SC") || (a === "SS" && b === "SC");
}

function isExitSpiral(a: string, b: string): boolean {
  return (a === "CS" && b === "ST") || (a === "CS" && b === "SS");
}

/** Clothoid connecting two non-zero curvatures (compound / reverse spiral). */
function isCompoundSpiral(a: string, b: string): boolean {
  return a === "CS" && b === "SC";
}

export function buildAlignment(
  name: string,
  points: ControlPoint[],
  sampleStep = 0.5,
  origin?: { easting: number; northing: number },
): AlignmentModel {
  if (points.length < 2) {
    throw new Error("Need at least two control points");
  }

  const originEasting = origin?.easting ?? points[0].easting!;
  const originNorthing = origin?.northing ?? points[0].northing!;
  const local: LocalPoint[] = points.map((p) => ({
    ...p,
    ...toLocal(p, originEasting, originNorthing),
  }));

  const elements: TrackElement[] = [];
  const residuals: AlignmentModel["residuals"] = [];

  const p0 = local[0];
  const r0 = p0.radius;
  let startHeading = headingOf(local[0], local[1]);
  if (p0.cx != null && p0.cy != null && r0 != null && r0 !== 0) {
    startHeading = headingFromCircleCenter(
      { x: p0.x, y: p0.y },
      { x: p0.cx, y: p0.cy },
      r0,
    );
  }

  let pose: Pose = {
    x: local[0].x,
    y: local[0].y,
    heading: startHeading,
    kappa: 0,
    chainage: local[0].chainage,
  };

  for (let i = 0; i < local.length - 1; i++) {
    const a = local[i];
    const b = local[i + 1];
    const ds = b.chainage - a.chainage;
    const chordLen = hypot(b.x - a.x, b.y - a.y);
    // Near-coincident splices (PT→PC, ST→TS, EQN seams): never invent a
    // heading from a ~mm chord. Prefer sheet tangent columns when present.
    if (ds < 1e-9 || chordLen < 5e-3) {
      const sheetH =
        sheetTangentHeading(b, pose.heading) ??
        sheetTangentHeading(a, pose.heading);
      pose = {
        ...pose,
        x: b.x,
        y: b.y,
        chainage: b.chainage,
        heading: sheetH ?? pose.heading,
      };
      continue;
    }

    let el: TrackElement;
    let endPose: Pose;
    let snapHeading: number | undefined;

    // Snap start heading from sheet tangents before integrating curves.
    const startSheetH = sheetTangentHeading(a, pose.heading);
    if (startSheetH != null) {
      pose = { ...pose, heading: startSheetH };
    }

    if (isEntrySpiral(a.type, b.type) || isExitSpiral(a.type, b.type)) {
      const tangent = unitFromHeading(pose.heading);
      const chord = { x: b.x - pose.x, y: b.y - pose.y };
      const signedR = isEntrySpiral(a.type, b.type)
        ? (b.radius ?? findSignedRadiusBefore(local, i + 1))
        : findSignedRadiusBefore(local, i);
      const R = Math.abs(signedR);
      const hand = resolveHand(signedR, tangent, chord);
      const kappaEnd = hand / R;
      const kappa0 = isEntrySpiral(a.type, b.type) ? 0 : kappaEnd;
      const kappa1 = isEntrySpiral(a.type, b.type) ? kappaEnd : 0;
      const L = a.spiralLength ?? b.spiralLength ?? ds;
      endPose = sampleClothoid(pose, ds, L, kappa0, kappa1, 0.2);
      snapHeading =
        sheetTangentHeading(b, endPose.heading) ?? snapHeading;
      el = {
        kind: "clothoid",
        s0: a.chainage,
        s1: b.chainage,
        start: { ...pose },
        radius: R,
        length: ds,
        label: `${a.type}→${b.type} (clothoid)`,
        kappa0,
        kappa1,
      };
    } else if (isCompoundSpiral(a.type, b.type)) {
      const tangent = unitFromHeading(pose.heading);
      const chord = { x: b.x - pose.x, y: b.y - pose.y };
      const signedR0 = findSignedRadiusBefore(local, i);
      const signedR1 = b.radius ?? findSignedRadiusBefore(local, i + 1);
      const hand0 = resolveHand(signedR0, tangent, chord);
      const hand1 = resolveHand(signedR1, tangent, chord);
      const kappa0 = hand0 / Math.abs(signedR0);
      const kappa1 = hand1 / Math.abs(signedR1);
      const L = a.spiralLength ?? b.spiralLength ?? ds;
      endPose = sampleClothoid(pose, ds, L, kappa0, kappa1, 0.2);
      snapHeading =
        sheetTangentHeading(b, endPose.heading) ?? snapHeading;
      el = {
        kind: "clothoid",
        s0: a.chainage,
        s1: b.chainage,
        start: { ...pose },
        radius: Math.abs(signedR1),
        length: ds,
        label: `${a.type}→${b.type} (compound spiral)`,
        kappa0,
        kappa1,
      };
    } else if (isArcPair(a.type, b.type)) {
      const signedR = a.radius ?? b.radius ?? findSignedRadiusBefore(local, i);
      const R = Math.abs(signedR);
      const hand =
        signedR != null && signedR !== 0
          ? Math.sign(signedR)
          : resolveHand(
              signedR,
              unitFromHeading(pose.heading),
              { x: b.x - pose.x, y: b.y - pose.y },
            );
      const kappa = hand / R;
      // Prefer sheet circle centre: start tangent must be ⊥ radius, not the chord.
      if (a.cx != null && a.cy != null) {
        pose = {
          ...pose,
          heading: headingFromCircleCenter(
            { x: a.x, y: a.y },
            { x: a.cx, y: a.cy },
            signedR,
          ),
        };
        snapHeading = headingFromCircleCenter(
          { x: b.x, y: b.y },
          { x: a.cx, y: a.cy },
          signedR,
        );
      } else {
        // No centre: chord bearing is the *mid* heading of a circular arc.
        // Start tangent = chord − (κ·L)/2. Using the chord itself as the
        // start heading (common at alignment POB/PC) misses the PT by a
        // growing offset (e.g. KSR_XOVER_MX19A first PC→PT ≈ 9 m).
        const chordH = headingOf(a, b);
        pose = {
          ...pose,
          heading: normalizeAngle(chordH - (kappa * ds) / 2),
        };
        snapHeading = normalizeAngle(pose.heading + kappa * ds);
      }
      endPose = sampleArc(pose, ds, kappa);
      el = {
        kind: "arc",
        s0: a.chainage,
        s1: b.chainage,
        start: { ...pose },
        radius: R,
        length: ds,
        label: `${a.type}→${b.type} (arc)`,
        kappa,
      };
    } else {
      // Straights, including PT→PI→POE tangent kinks (PI = intersection of
      // the two tangent lines — a vertex, not a curve).
      pose = { ...pose, heading: headingOf(pose, b) };
      endPose = sampleStraight(pose, ds);
      el = {
        kind: "straight",
        s0: a.chainage,
        s1: b.chainage,
        start: { ...pose },
        radius: Infinity,
        length: ds,
        label: `${a.type}→${b.type} (straight)`,
      };
    }

    elements.push(el);
    residuals.push({
      type: `${a.type}→${b.type}`,
      chainage: b.chainage,
      errorM: hypot(endPose.x - b.x, endPose.y - b.y),
    });

    pose = {
      x: b.x,
      y: b.y,
      heading: snapHeading ?? endPose.heading,
      kappa: endPose.kappa,
      chainage: b.chainage,
    };
  }

  const samples: SampledPoint[] = [];
  for (let ei = 0; ei < elements.length; ei++) {
    const el = elements[ei];
    const n = Math.max(1, Math.ceil(el.length / sampleStep));
    for (let j = 0; j <= n; j++) {
      if (j === n && ei < elements.length - 1) continue;
      const s = el.s0 + (el.length * j) / n;
      samples.push({ ...evalElement(el, s), elementIndex: ei, label: el.label });
    }
  }

  return {
    name,
    originEasting,
    originNorthing,
    sMin: elements[0].s0,
    sMax: elements[elements.length - 1].s1,
    elements,
    samples,
    controlLocal: local.map((p) => ({
      type: p.type,
      x: p.x,
      y: p.y,
      chainage: p.chainage,
      rawChainage: p.rawChainage,
      chainagePrefix: p.chainagePrefix,
      note: p.note,
    })),
    residuals,
    poseAt: poseAtFromElements(elements),
  };
}

/** Rebuild `poseAt` after JSON hydrate (methods do not survive serialize). */
export function poseAtFromElements(
  elements: TrackElement[],
  elevKnots?: { s: number; z: number }[],
  vaElements?: VerticalElement[],
  cantKnots?: CantKnot[],
): AlignmentModel["poseAt"] {
  return (chainage: number) => {
    if (!elements.length) {
      return {
        x: 0,
        y: 0,
        z: 0,
        pitch: 0,
        cantMm: 0,
        roll: 0,
        heading: 0,
        kappa: 0,
        chainage: 0,
        label: "empty",
        radius: Infinity,
        vaLabel: "—",
        gradePercent: 0,
      };
    }
    const sMin = elements[0].s0;
    const sMax = elements[elements.length - 1].s1;
    const s = Math.min(Math.max(chainage, sMin), sMax);
    let el = elements[0];
    for (const e of elements) {
      if (s >= e.s0 && s <= e.s1 + 1e-9) {
        el = e;
        break;
      }
      el = e;
    }
    let z = 0;
    let gradePercent = 0;
    if (elevKnots?.length) {
      z = elevFromKnots(elevKnots, s);
      // Knot chords are a fallback; prefer exact VA element elev/grade below.
      gradePercent = gradeFromKnots(elevKnots, s);
    }
    const ve = vaElementAt(vaElements, s);
    let gradeFrom: number | undefined;
    let gradeTo: number | undefined;
    if (ve) {
      gradePercent = gradePercentOnElement(ve, s);
      const zExact = elevOnElement(ve, s);
      // Same segment model as grade — avoids linear elevKnot chords that
      // keep moving while HUD grade still reads ~0 at PVC.
      if (Number.isFinite(zExact)) z = zExact;
      if (
        ve.kind === "curve" &&
        Math.abs(ve.g1 - ve.g0) > 1e-6
      ) {
        gradeFrom = ve.g0;
        gradeTo = ve.g1;
      }
    }
    const pitch = Math.atan(gradePercent / 100);
    const base = evalElement(el, s);
    const cantMm = cantKnots?.length ? cantFromKnots(cantKnots, s) : 0;
    const roll = rollFromCantMm(
      cantMm,
      bankSignFromElement(el, base.kappa),
    );
    return {
      ...base,
      chainage: s,
      label: el.label,
      radius: el.radius,
      z,
      pitch,
      cantMm,
      roll,
      vaLabel: ve?.label ?? (elevKnots?.length ? "inherited" : "—"),
      gradePercent,
      gradeFrom,
      gradeTo,
    };
  };
}

export type AlignmentData = Omit<AlignmentModel, "poseAt">;

export function hydrateAlignment(data: AlignmentData): AlignmentModel {
  return {
    ...data,
    poseAt: poseAtFromElements(
      data.elements,
      data.elevKnots,
      data.vaElements,
      data.cantKnots,
    ),
  };
}

/**
 * Drop geometry before `sMin` (e.g. start overlap with another road).
 * Keeps a POB control at the new tip.
 */
export function truncateAlignmentStart(
  track: AlignmentModel,
  sMin: number,
): AlignmentModel {
  if (sMin <= track.sMin + 1e-9) return track;
  if (sMin >= track.sMax - 1e-9) {
    throw new Error(`truncateAlignmentStart ${track.name}: sMin ${sMin} >= sMax`);
  }

  const tip = track.poseAt(sMin);
  const elements = track.elements
    .filter((el) => el.s1 > sMin + 1e-9)
    .map((el) => {
      if (el.s0 >= sMin - 1e-9) return el;
      const length = el.s1 - sMin;
      const start = track.poseAt(sMin);
      return {
        ...el,
        s0: sMin,
        length,
        start: {
          x: start.x,
          y: start.y,
          heading: start.heading,
          kappa: start.kappa,
          chainage: sMin,
        },
      };
    });

  const samples = track.samples.filter((p) => p.chainage >= sMin - 1e-9);
  if (!samples.length || samples[0].chainage > sMin + 1e-6) {
    samples.unshift({
      ...tip,
      elementIndex: 0,
      label: elements[0]?.label ?? "truncate",
    });
  }

  const controlLocal = track.controlLocal.filter(
    (p) => p.chainage >= sMin - 1e-6,
  );
  if (
    !controlLocal.length ||
    Math.abs(controlLocal[0].chainage - sMin) > 1e-3
  ) {
    controlLocal.unshift({
      type: "POB",
      x: tip.x,
      y: tip.y,
      chainage: sMin,
      note: "truncated at divergence",
    });
  }

  const residuals = track.residuals.filter((r) => r.chainage >= sMin - 1e-6);

  function poseAt(chainage: number): PoseAtResult {
    const sMax = elements[elements.length - 1].s1;
    const s = Math.min(Math.max(chainage, sMin), sMax);
    let el = elements[0];
    for (const e of elements) {
      if (s >= e.s0 && s <= e.s1 + 1e-9) {
        el = e;
        break;
      }
      el = e;
    }
    return {
      ...evalElement(el, s),
      chainage: s,
      label: el.label,
      radius: el.radius,
      vaLabel: "—",
      gradePercent: 0,
    };
  }

  return {
    ...track,
    sMin,
    elements,
    samples,
    controlLocal,
    residuals,
    poseAt,
  };
}

/**
 * Drop geometry after `sMax` (e.g. branch overlap with a main). Keeps the
 * truncated tip as a control point so joins/switches can snap to it.
 */
export function truncateAlignment(
  track: AlignmentModel,
  sMax: number,
): AlignmentModel {
  if (sMax >= track.sMax - 1e-9) return track;
  if (sMax <= track.sMin + 1e-9) {
    throw new Error(`truncateAlignment ${track.name}: sMax ${sMax} <= sMin`);
  }

  const elements = track.elements
    .filter((el) => el.s0 < sMax - 1e-9)
    .map((el) => {
      if (el.s1 <= sMax + 1e-9) return el;
      const length = sMax - el.s0;
      return { ...el, s1: sMax, length };
    });

  const tip = track.poseAt(sMax);
  const samples = track.samples.filter((p) => p.chainage <= sMax + 1e-9);
  if (!samples.length || samples[samples.length - 1].chainage < sMax - 1e-6) {
    samples.push({
      ...tip,
      elementIndex: elements.length - 1,
      label: elements[elements.length - 1]?.label ?? "truncate",
    });
  }

  const controlLocal = track.controlLocal.filter(
    (p) => p.chainage <= sMax + 1e-6,
  );
  if (
    !controlLocal.length ||
    Math.abs(controlLocal[controlLocal.length - 1].chainage - sMax) > 1e-3
  ) {
    controlLocal.push({
      type: "POE",
      x: tip.x,
      y: tip.y,
      chainage: sMax,
      note: "truncated at divergence",
    });
  }

  const residuals = track.residuals.filter((r) => r.chainage <= sMax + 1e-6);

  function poseAt(chainage: number): PoseAtResult {
    const s = Math.min(Math.max(chainage, elements[0].s0), sMax);
    let el = elements[0];
    for (const e of elements) {
      if (s >= e.s0 && s <= e.s1 + 1e-9) {
        el = e;
        break;
      }
      el = e;
    }
    return {
      ...evalElement(el, s),
      chainage: s,
      label: el.label,
      radius: el.radius,
      vaLabel: "—",
      gradePercent: 0,
    };
  }

  return {
    ...track,
    sMax,
    elements,
    samples,
    controlLocal,
    residuals,
    poseAt,
  };
}

export function formatRadius(r: number): string {
  if (!Number.isFinite(r) || Math.abs(r) > 1e6) return "∞";
  return `${Math.round(r)} m`;
}

export function formatGradePercent(g: number): string {
  if (!Number.isFinite(g)) return "—";
  const sign = g > 0 ? "+" : "";
  return `${sign}${g.toFixed(3)}%`;
}

/** Current grade, with VC entry→exit when transitioning. */
export function formatGradeHud(
  gradePercent: number,
  gradeFrom?: number,
  gradeTo?: number,
): string {
  const cur = formatGradePercent(gradePercent);
  if (
    gradeFrom == null ||
    gradeTo == null ||
    Math.abs(gradeTo - gradeFrom) < 1e-6
  ) {
    return cur;
  }
  return `${cur} (${formatGradePercent(gradeFrom)}→${formatGradePercent(gradeTo)})`;
}

export function formatChainage(s: number): string {
  return `${s.toFixed(2)} m`;
}

export function headingDeg(rad: number): number {
  return ((normalizeAngle(rad) * 180) / Math.PI + 360) % 360;
}
