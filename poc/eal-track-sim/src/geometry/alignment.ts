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
    note?: string;
  }[];
  residuals: { type: string; chainage: number; errorM: number }[];
  poseAt(chainage: number): Pose & { label: string; radius: number };
}

type LocalPoint = ControlPoint & {
  x: number;
  y: number;
  /** Local circle centre when provided on the sheet. */
  cx?: number;
  cy?: number;
};

function toLocal(
  p: ControlPoint,
  originE: number,
  originN: number,
): { x: number; y: number; cx?: number; cy?: number } {
  const out: { x: number; y: number; cx?: number; cy?: number } = {
    x: p.easting - originE,
    y: p.northing - originN,
  };
  if (p.circleEasting != null && p.circleNorthing != null) {
    out.cx = p.circleEasting - originE;
    out.cy = p.circleNorthing - originN;
  }
  return out;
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

  const originEasting = origin?.easting ?? points[0].easting;
  const originNorthing = origin?.northing ?? points[0].northing;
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
    // Near-coincident splices (PT→PC, ST→TS, EQN seams): keep heading.
    // Using headingOf on a ~0 chord invents a garbage tangent (e.g. -90°)
    // and cascades into large arc residuals downstream.
    if (ds < 1e-9 || chordLen < 1e-3) {
      pose = { ...pose, x: b.x, y: b.y, chainage: b.chainage };
      continue;
    }

    let el: TrackElement;
    let endPose: Pose;
    let snapHeading: number | undefined;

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
      }
      const tangent = unitFromHeading(pose.heading);
      const chord = { x: b.x - pose.x, y: b.y - pose.y };
      const hand = resolveHand(signedR, tangent, chord);
      const kappa = hand / R;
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

  function poseAt(chainage: number): Pose & { label: string; radius: number } {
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
    return { ...evalElement(el, s), chainage: s, label: el.label, radius: el.radius };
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
      note: p.note,
    })),
    residuals,
    poseAt,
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

  function poseAt(chainage: number): Pose & { label: string; radius: number } {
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
    return { ...evalElement(el, s), chainage: s, label: el.label, radius: el.radius };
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

  function poseAt(chainage: number): Pose & { label: string; radius: number } {
    const s = Math.min(Math.max(chainage, elements[0].s0), sMax);
    let el = elements[0];
    for (const e of elements) {
      if (s >= e.s0 && s <= e.s1 + 1e-9) {
        el = e;
        break;
      }
      el = e;
    }
    return { ...evalElement(el, s), chainage: s, label: el.label, radius: el.radius };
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

export function formatChainage(s: number): string {
  return `${s.toFixed(2)} m`;
}

export function headingDeg(rad: number): number {
  return ((normalizeAngle(rad) * 180) / Math.PI + 360) % 360;
}
