import type { ControlPoint } from "../data/ealDownHuh";
import {
  curveHand,
  sampleArc,
  sampleClothoid,
  sampleStraight,
} from "./clothoid";
import { headingOf, hypot, normalizeAngle, unitFromHeading } from "./math";
import type { Pose, SampledPoint, TrackElement } from "./types";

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

function toLocal(
  p: ControlPoint,
  originE: number,
  originN: number,
): { x: number; y: number } {
  return { x: p.easting - originE, y: p.northing - originN };
}

function findRadiusBefore(
  local: (ControlPoint & { x: number; y: number })[],
  index: number,
): number {
  for (let i = index; i >= 0; i--) {
    if (local[i].radius != null && local[i].radius! > 0) {
      return local[i].radius!;
    }
  }
  throw new Error(`Missing radius before index ${index}`);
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

export function buildAlignment(
  name: string,
  points: ControlPoint[],
  sampleStep = 0.5,
): AlignmentModel {
  if (points.length < 2) {
    throw new Error("Need at least two control points");
  }

  const originEasting = points[0].easting;
  const originNorthing = points[0].northing;
  const local = points.map((p) => ({
    ...p,
    ...toLocal(p, originEasting, originNorthing),
  }));

  const elements: TrackElement[] = [];
  const residuals: AlignmentModel["residuals"] = [];

  let pose: Pose = {
    x: local[0].x,
    y: local[0].y,
    heading: headingOf(local[0], local[1]),
    kappa: 0,
    chainage: local[0].chainage,
  };

  for (let i = 0; i < local.length - 1; i++) {
    const a = local[i];
    const b = local[i + 1];
    const ds = b.chainage - a.chainage;
    if (ds < 1e-9) {
      pose = { ...pose, x: b.x, y: b.y, chainage: b.chainage };
      continue;
    }

    const isEntrySpiral = a.type === "TS" && b.type === "SC";
    const isExitSpiral = a.type === "CS" && b.type === "ST";
    const isArc =
      (a.type === "SC" && b.type === "CS") ||
      (a.type === "PC" && b.type === "PT");

    let el: TrackElement;
    let endPose: Pose;

    if (isEntrySpiral || isExitSpiral) {
      const R = isEntrySpiral
        ? (b.radius ?? findRadiusBefore(local, i + 1))
        : findRadiusBefore(local, i);
      const tangent = unitFromHeading(pose.heading);
      const chord = { x: b.x - pose.x, y: b.y - pose.y };
      const hand = curveHand(tangent, chord);
      const kappaEnd = hand / R;
      const kappa0 = isEntrySpiral ? 0 : kappaEnd;
      const kappa1 = isEntrySpiral ? kappaEnd : 0;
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
    } else if (isArc) {
      const R = a.radius ?? b.radius ?? findRadiusBefore(local, i);
      const tangent = unitFromHeading(pose.heading);
      const chord = { x: b.x - pose.x, y: b.y - pose.y };
      const hand = curveHand(tangent, chord);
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
      heading: endPose.heading,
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
