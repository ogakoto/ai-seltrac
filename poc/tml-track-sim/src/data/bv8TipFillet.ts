import type { ControlPoint, NamedAlignment } from "./types";

/** Network Rail BV8 catalog radius (m). */
export const BV8_RADIUS_M = 184.012;

/** 1:8 frog angle. */
export const BV8_THETA_RAD = Math.atan(1 / 8);

const XY_JOIN_TOL_M = 0.15;
const ANGLE_TOL_RAD = (1.5 * Math.PI) / 180;

function hypot(dx: number, dy: number): number {
  return Math.hypot(dx, dy);
}

function nearestOnPolyline(
  pts: ControlPoint[],
  e: number,
  n: number,
): {
  d: number;
  e: number;
  n: number;
  uE: number;
  uN: number;
  ch: number;
} | null {
  let best: {
    d: number;
    e: number;
    n: number;
    uE: number;
    uN: number;
    ch: number;
  } | null = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (
      a.easting == null ||
      a.northing == null ||
      b.easting == null ||
      b.northing == null
    ) {
      continue;
    }
    const abE = b.easting - a.easting;
    const abN = b.northing - a.northing;
    const L2 = abE * abE + abN * abN;
    if (L2 < 1e-12) continue;
    let t = ((e - a.easting) * abE + (n - a.northing) * abN) / L2;
    t = Math.max(0, Math.min(1, t));
    const pe = a.easting + t * abE;
    const pn = a.northing + t * abN;
    const d = hypot(e - pe, n - pn);
    const len = Math.sqrt(L2);
    if (!best || d < best.d) {
      best = {
        d,
        e: pe,
        n: pn,
        uE: abE / len,
        uN: abN / len,
        ch: a.chainage + t * (b.chainage - a.chainage),
      };
    }
  }
  return best;
}

/**
 * Cross-track BV8 tip joins (dH ≈ 7.15°). Trap / catch points excluded.
 * Tip which is detected by proximity to the named host at apply time.
 */
export const BV8_TIP_FILLET_JOINS: Array<{
  branch: string;
  host: string;
  note: string;
}> = [
  { branch: "TMC_Stabling_Track_3", host: "TMC_Stabling_Track_2", note: "BV8" },
  { branch: "TMC_Stabling_Track_5", host: "TMC_Stabling_Track_2", note: "BV8" },
  { branch: "TMC_XOVER_1", host: "TMC_Stabling_Track_2", note: "BV8 end" },
  { branch: "TMC_Stabling_Track_8", host: "TMC_Stabling_Track_2", note: "BV8" },
  { branch: "TMC_Shunt_Neck_Track", host: "TMC_Stabling_Track_8", note: "BV8" },
  { branch: "TMC_Stabling_Track_4", host: "TMC_Stabling_Track_2", note: "BV8" },
  { branch: "TMC_Stabling_Track_7", host: "TMC_Stabling_Track_5", note: "BV8" },
  { branch: "TMC_Stabling_Track_6", host: "TMC_Stabling_Track_7", note: "BV8" },
  { branch: "TMC_Stabling_Track_1", host: "TMC_Stabling_Track_2", note: "BV8" },
  {
    branch: "TMC_Permanent_Way_Siding_2",
    host: "TMC_Permanent_Way_Siding_1",
    note: "BV8",
  },
  { branch: "TMC_Stabling_Track_10", host: "TMC_Stabling_Track_9", note: "BV8" },
  { branch: "TMC_Stabling_Track_9", host: "TMC_Stabling_Track_8", note: "BV8" },
  {
    branch: "TMC_XOVER_1",
    host: "TMC_Permanent_Way_Siding_2",
    note: "BV8 start",
  },
  {
    branch: "TMC_Running_Maintenance_Track_2",
    host: "TMC_Running_Maintenance_Track_1",
    note: "BV8",
  },
  {
    branch: "TMC_Running_Maintenance_Track_1",
    host: "TMC_Heavy_Lifting_Track_2",
    note: "BV8",
  },
  {
    branch: "TMC_Heavy_Lifting_Track_1",
    host: "TMC_Shunt_Neck_Track",
    note: "BV8",
  },
  { branch: "TMC_XOVER_2", host: "TMC_Stabling_Track_8", note: "BV8 end" },
  { branch: "TMC_XOVER_2", host: "TMC_XOVER_1", note: "BV8 start" },
  {
    branch: "TMC_Permanent_Way_Siding_1",
    host: "TMC_Permanent_Way_Siding_2",
    note: "BV8",
  },
];

/**
 * Replace a frog-angle tip on `host` with BV8 toe PC→PT→body (through-tangent
 * switch geometry). Returns null if the tip is not a ~1:8 join on the host.
 */
export function applyBv8TipFillet(
  branch: NamedAlignment,
  host: NamedAlignment,
  radiusAbs: number = BV8_RADIUS_M,
): { alignment: NamedAlignment; noteDetail: string } | null {
  if (branch.points.length < 2 || host.points.length < 2) return null;

  type Cand = {
    tipWhich: "start" | "end";
    tip: ControlPoint;
    inner: ControlPoint;
    hostHit: NonNullable<ReturnType<typeof nearestOnPolyline>>;
  };
  const cands: Cand[] = [];
  for (const tipWhich of ["start", "end"] as const) {
    const tipIdx = tipWhich === "start" ? 0 : branch.points.length - 1;
    const tip = branch.points[tipIdx];
    const inner =
      tipWhich === "start"
        ? branch.points[1]
        : branch.points[branch.points.length - 2];
    if (
      tip.easting == null ||
      tip.northing == null ||
      inner.easting == null ||
      inner.northing == null
    ) {
      continue;
    }
    const hostHit = nearestOnPolyline(host.points, tip.easting, tip.northing);
    if (!hostHit || hostHit.d > XY_JOIN_TOL_M) continue;
    cands.push({ tipWhich, tip, inner, hostHit });
  }
  if (!cands.length) return null;
  // Prefer closer tip
  cands.sort((a, b) => a.hostHit.d - b.hostHit.d);
  const { tipWhich, tip, inner, hostHit } = cands[0];

  const intoE = inner.easting! - tip.easting!;
  const intoN = inner.northing! - tip.northing!;
  const intoL = hypot(intoE, intoN);
  if (intoL < 1e-3) return null;
  const outE = intoE / intoL;
  const outN = intoN / intoL;

  let bestIn: { e: number; n: number; ang: number; err: number } | null = null;
  for (const c of [
    { e: hostHit.uE, n: hostHit.uN },
    { e: -hostHit.uE, n: -hostHit.uN },
  ]) {
    const cross = c.e * outN - c.n * outE;
    const dot = c.e * outE + c.n * outN;
    const ang = Math.atan2(cross, dot);
    const err = Math.abs(Math.abs(ang) - BV8_THETA_RAD);
    if (!bestIn || err < bestIn.err) bestIn = { ...c, ang, err };
  }
  if (!bestIn || bestIn.err > ANGLE_TOL_RAD) return null;

  const theta = bestIn.ang;
  const absTheta = Math.abs(theta);
  const T = radiusAbs * Math.tan(absTheta / 2);
  const Larc = radiusAbs * absTheta;
  if (intoL <= T + 0.05) return null;

  // Sheet: negative R = CW / right-hand
  const sheetR = Math.sign(theta) < 0 ? -radiusAbs : radiusAbs;

  // Geometric toe (on through) and heel (on turnout route).
  const toeE = tip.easting! - T * bestIn.e;
  const toeN = tip.northing! - T * bestIn.n;
  const heelE = tip.easting! + T * outE;
  const heelN = tip.northing! + T * outN;

  let points: ControlPoint[];
  if (tipWhich === "start") {
    // Toe-first: PC(on host) → PT(on route) → body.
    const pc: ControlPoint = {
      type: "PC",
      chainage: tip.chainage - T,
      rawChainage: tip.rawChainage != null ? tip.rawChainage - T : undefined,
      chainagePrefix: tip.chainagePrefix,
      easting: toeE,
      northing: toeN,
      radius: sheetR,
      note: `BV8 tip fillet toe on ${host.name}`,
    };
    const pt: ControlPoint = {
      type: "PT",
      chainage: pc.chainage + Larc,
      rawChainage: pc.rawChainage != null ? pc.rawChainage + Larc : undefined,
      chainagePrefix: tip.chainagePrefix,
      easting: heelE,
      northing: heelN,
      note: `BV8 tip fillet from ${tip.type}@${tip.chainage.toFixed(2)}`,
    };
    const bodySheet = branch.points.slice(1);
    const newBody: ControlPoint[] = [];
    let ch = pt.chainage + (intoL - T);
    if (bodySheet.length) {
      newBody.push({ ...bodySheet[0], chainage: ch });
      for (let i = 1; i < bodySheet.length; i++) {
        const gap = Math.abs(bodySheet[i].chainage - bodySheet[i - 1].chainage);
        ch += gap;
        newBody.push({ ...bodySheet[i], chainage: ch });
      }
    }
    points = [pc, pt, ...newBody];
  } else {
    // Keep orientation: body → PC(at heel) → PT(at toe on host).
    // Traverse the BV arc opposite to the start-tip sense → flip R.
    const bodyPrefix = branch.points.slice(0, -1);
    const innerCh = bodyPrefix[bodyPrefix.length - 1]?.chainage ?? tip.chainage;
    const pc: ControlPoint = {
      type: "PC",
      chainage: innerCh + (intoL - T),
      rawChainage:
        tip.rawChainage != null ? tip.rawChainage - T : undefined,
      chainagePrefix: tip.chainagePrefix,
      easting: heelE,
      northing: heelN,
      radius: -sheetR,
      note: `BV8 tip fillet from ${tip.type}@${tip.chainage.toFixed(2)}`,
    };
    const pt: ControlPoint = {
      type: "PT",
      chainage: pc.chainage + Larc,
      rawChainage: pc.rawChainage != null ? pc.rawChainage + Larc : undefined,
      chainagePrefix: tip.chainagePrefix,
      easting: toeE,
      northing: toeN,
      note: `BV8 tip fillet toe on ${host.name}`,
    };
    points = [...bodyPrefix, pc, pt];
  }

  const sheetPoints = points.map((p) => ({ ...p }));
  const toeCh =
    tipWhich === "start" ? points[0].chainage : points[points.length - 1].chainage;
  const noteDetail = `${tipWhich} ${tip.type}@${tip.chainage.toFixed(2)} on ${host.name}→toe@${toeCh.toFixed(2)} R=${tipWhich === "start" ? sheetR : -sheetR}`;
  return {
    alignment: { ...branch, points, sheetPoints },
    noteDetail,
  };
}
