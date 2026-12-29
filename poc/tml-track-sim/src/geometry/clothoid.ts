import { add, rotate } from "./math";
import type { Pose, Vec2 } from "./types";

/** Clothoid sample: κ linear from kappa0 to kappa1 over length L. */
export function sampleClothoid(
  origin: Pose,
  s: number,
  L: number,
  kappa0: number,
  kappa1: number,
  step = 0.25,
): Pose {
  const n = Math.max(1, Math.ceil(Math.abs(s) / step));
  const ds = s / n;
  let x = 0;
  let y = 0;

  for (let i = 0; i < n; i++) {
    const si = i * ds;
    const theta =
      kappa0 * si + ((kappa1 - kappa0) * si * si) / (2 * Math.max(L, 1e-9));
    x += Math.cos(theta) * ds;
    y += Math.sin(theta) * ds;
  }

  const headingLocal =
    kappa0 * s + ((kappa1 - kappa0) * s * s) / (2 * Math.max(L, 1e-9));
  const kappa =
    L === 0 ? kappa1 : kappa0 + ((kappa1 - kappa0) * s) / Math.max(L, 1e-9);
  const world = add(
    { x: origin.x, y: origin.y },
    rotate({ x, y }, origin.heading),
  );

  return {
    x: world.x,
    y: world.y,
    heading: origin.heading + headingLocal,
    kappa,
    chainage: origin.chainage + s,
  };
}

export function sampleArc(origin: Pose, s: number, kappa: number): Pose {
  if (Math.abs(kappa) < 1e-12) {
    return sampleStraight(origin, s);
  }
  const r = 1 / kappa;
  const dTheta = s * kappa;
  const cx = origin.x - Math.sin(origin.heading) * r;
  const cy = origin.y + Math.cos(origin.heading) * r;
  const h = origin.heading + dTheta;
  return {
    x: cx + Math.sin(h) * r,
    y: cy - Math.cos(h) * r,
    heading: h,
    kappa,
    chainage: origin.chainage + s,
  };
}

export function sampleStraight(origin: Pose, s: number): Pose {
  return {
    x: origin.x + Math.cos(origin.heading) * s,
    y: origin.y + Math.sin(origin.heading) * s,
    heading: origin.heading,
    kappa: 0,
    chainage: origin.chainage + s,
  };
}

/** Signed curvature hand: +1 left (CCW), -1 right (CW). */
export function curveHand(tangent: Vec2, chord: Vec2): number {
  const c = tangent.x * chord.y - tangent.y * chord.x;
  if (Math.abs(c) < 1e-9) return 1;
  return Math.sign(c);
}
