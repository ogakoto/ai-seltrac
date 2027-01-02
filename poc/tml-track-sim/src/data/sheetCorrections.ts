import type { ControlPoint, NamedAlignment } from "./types";
import {
  BV8_RADIUS_M,
  BV8_TIP_FILLET_JOINS,
  applyBv8TipFillet,
} from "./bv8TipFillet";

/**
 * Known sheet-export hand / radius fixes applied after CSV parse.
 * Keys are alignment name → list of (chainage±tol, expected old R → new R).
 */
const RADIUS_SIGN_FIXES: Array<{
  name: string;
  chainage: number;
  type?: string;
  from: number;
  to: number;
  note: string;
}> = [
  {
    name: "PHD_P3",
    chainage: 2461.2708,
    type: "PC",
    from: -203.277,
    to: 203.277,
    note: "last reverse-curve hand was opposite sheet intent; tip PT bearing vs PHD_P1 was ~6.8° off",
  },
  {
    name: "SPHD_PWS01",
    chainage: 2386.66,
    type: "PC",
    from: 203.277,
    to: -203.277,
    note: "last arc hand revised; sheet export had opposite sign",
  },
];

/**
 * Move a control's plan XY (and optionally chainage). Applied on sheet rows
 * before sense-normalize — e.g. pull a tip onto a host control and fix Δch
 * when the sheet station disagrees with the plan chord.
 */
const TIP_XY_MOVES: Array<{
  name: string;
  chainage: number;
  type: string;
  northing: number;
  easting: number;
  /** If set, also rewrite sheet chainage (keeps tip match atomic with XY). */
  toChainage?: number;
  note: string;
}> = [
  {
    // Sheet POE → normalized POB on TMC_TT2 PC@92238.201.
    // Sheet PT→POE Δch was 104.237 m vs plan chord ≈60.274 m → ~44 m
    // reconstruct overshoot on POB→PC; set POE ch = PT + chord.
    name: "TMC_TT_XOVER_3",
    chainage: 139.2236225,
    type: "POE",
    northing: 825411.9763,
    easting: 835866.4682,
    toChainage: 95.26080218817086,
    note: "tip XY → TT2 PC@92238.201; POE ch→PT+chord (fix 44 m overshoot)",
  },
];

/**
 * Replace a sheet PI (two-tangent kink) with a circular BV fillet PC→PT.
 * Coordinates / chainages are computed from the PI and its neighbours at
 * apply time (T = R tan(θ/2), L = R θ).
 */
const PI_CURVE_FILLETS: Array<{
  name: string;
  piChainage: number;
  radiusAbs: number;
  note: string;
}> = [
  {
    name: "TMC_Stabling_Track_1",
    piChainage: 31023.58122,
    radiusAbs: 184.012,
    note: "BV8 fillet: PI (TMC123 IP) → PC/PT R=184.012",
  },
  {
    name: "TMC_Shunt_Neck_Track",
    piChainage: 31019.87444,
    radiusAbs: 184.012,
    note: "BV8 fillet: PI (TMC122 IP) → PC/PT R=184.012",
  },
];

/**
 * After a PI→BV fillet, extend a tip that sat on the old PI along the shared
 * tangent to the curve tangency (PC or PT) so the network can wire a switch.
 */
const PI_JOIN_EXTENDS: Array<{
  branch: string;
  /** Sheet tip at the PI (before sense-normalize). */
  tip: "start" | "end";
  host: string;
  piChainage: number;
  /** Prefer PC/PT, or pick by collinearity with the tip tangent. */
  join: "PC" | "PT" | "auto";
  note: string;
}> = [
  {
    branch: "TMC_Wheel_Lathe_Track",
    tip: "end",
    host: "TMC_Stabling_Track_1",
    piChainage: 31023.58122,
    join: "auto",
    note: "extend TMC123 tip from PI onto BV8 tangency (switch)",
  },
];

const CH_TOL = 0.05;
const R_TOL = 1e-6;
const XY_TOL = 0.05; // m — tip must sit on old PI

function hypot(dx: number, dy: number): number {
  return Math.hypot(dx, dy);
}

function unitEN(
  from: ControlPoint,
  to: ControlPoint,
): { e: number; n: number; L: number } {
  const dE = (to.easting ?? 0) - (from.easting ?? 0);
  const dN = (to.northing ?? 0) - (from.northing ?? 0);
  const L = hypot(dE, dN);
  if (L < 1e-9) return { e: 0, n: 0, L: 0 };
  return { e: dE / L, n: dN / L, L };
}

interface FilletResult {
  points: ControlPoint[];
  noteDetail: string;
  /** Pre-fillet PI (for join matching). */
  pi: ControlPoint;
  pc: ControlPoint;
  pt: ControlPoint;
}

function filletPiOnPoints(
  points: ControlPoint[],
  piChainage: number,
  radiusAbs: number,
): FilletResult | null {
  const piIdx = points.findIndex(
    (p) => p.type === "PI" && Math.abs(p.chainage - piChainage) <= CH_TOL,
  );
  if (piIdx < 1 || piIdx >= points.length - 1) return null;
  const prev = points[piIdx - 1];
  const pi = points[piIdx];
  const next = points[piIdx + 1];
  if (
    prev.easting == null ||
    prev.northing == null ||
    pi.easting == null ||
    pi.northing == null ||
    next.easting == null ||
    next.northing == null
  ) {
    return null;
  }

  const uIn = unitEN(prev, pi);
  const uOut = unitEN(pi, next);
  if (uIn.L < 1e-6 || uOut.L < 1e-6) return null;

  const cross = uIn.e * uOut.n - uIn.n * uOut.e;
  const dot = uIn.e * uOut.e + uIn.n * uOut.n;
  const theta = Math.atan2(cross, dot); // +CCW in (E,N)
  const absTheta = Math.abs(theta);
  if (absTheta < 1e-6) return null;

  const hand = Math.sign(theta); // +left/CCW, −right/CW
  const T = radiusAbs * Math.tan(absTheta / 2);
  const Larc = radiusAbs * absTheta;
  if (uIn.L <= T + 1e-3 || uOut.L <= T + 1e-3) return null;

  // Sheet convention: negative R = right-hand / CW
  const sheetR = hand < 0 ? -radiusAbs : radiusAbs;

  const pc: ControlPoint = {
    type: "PC",
    chainage: pi.chainage - T,
    rawChainage: pi.rawChainage != null ? pi.rawChainage - T : undefined,
    chainagePrefix: pi.chainagePrefix,
    northing: pi.northing - T * uIn.n,
    easting: pi.easting - T * uIn.e,
    radius: sheetR,
    note: `BV fillet from PI@${pi.chainage.toFixed(2)}`,
  };
  const pt: ControlPoint = {
    type: "PT",
    chainage: pc.chainage + Larc,
    rawChainage:
      pc.rawChainage != null ? pc.rawChainage + Larc : undefined,
    chainagePrefix: pi.chainagePrefix,
    northing: pi.northing + T * uOut.n,
    easting: pi.easting + T * uOut.e,
    note: `BV fillet from PI@${pi.chainage.toFixed(2)}`,
  };

  // Arc is shorter than the two PI tangents by (2T − L); shift following
  // chainages so PT→… stationing matches plan length.
  const chShift = Larc - 2 * T;
  const after = points.slice(piIdx + 1).map((p) => ({
    ...p,
    chainage: p.chainage + chShift,
    rawChainage:
      p.rawChainage != null ? p.rawChainage + chShift : undefined,
  }));

  const out = [...points.slice(0, piIdx), pc, pt, ...after];
  const noteDetail = `PI@${pi.chainage.toFixed(2)}→PC@${pc.chainage.toFixed(2)}/PT@${pt.chainage.toFixed(2)} R=${sheetR} (θ=${((absTheta * 180) / Math.PI).toFixed(2)}° T=${T.toFixed(3)}m)`;
  return { points: out, noteDetail, pi: { ...pi }, pc, pt };
}

function lateralToLine(
  tip: ControlPoint,
  dirE: number,
  dirN: number,
  target: ControlPoint,
): number {
  return Math.abs(
    ((target.easting ?? 0) - (tip.easting ?? 0)) * dirN -
      ((target.northing ?? 0) - (tip.northing ?? 0)) * dirE,
  );
}

function extendTipToFillet(
  branch: NamedAlignment,
  tipWhich: "start" | "end",
  fillet: FilletResult,
  joinPref: "PC" | "PT" | "auto",
): { alignment: NamedAlignment; noteDetail: string } | null {
  const pts = branch.points;
  if (pts.length < 2) return null;
  const tipIdx = tipWhich === "start" ? 0 : pts.length - 1;
  const tip = pts[tipIdx];
  const inner = tipWhich === "start" ? pts[1] : pts[pts.length - 2];
  if (
    tip.easting == null ||
    tip.northing == null ||
    inner.easting == null ||
    inner.northing == null ||
    fillet.pi.easting == null ||
    fillet.pi.northing == null
  ) {
    return null;
  }

  // Tip must be the old PI (same plan point).
  if (
    hypot(tip.easting - fillet.pi.easting, tip.northing - fillet.pi.northing) >
    XY_TOL
  ) {
    return null;
  }

  // Direction beyond the tip (= away from inner body), along last/first tangent.
  const into = unitEN(tip, inner);
  if (into.L < 1e-6) return null;
  const extE = -into.e;
  const extN = -into.n;

  const candidates =
    joinPref === "PC"
      ? [fillet.pc]
      : joinPref === "PT"
        ? [fillet.pt]
        : [fillet.pc, fillet.pt];

  let best: { join: ControlPoint; lateral: number; t: number } | null = null;
  for (const join of candidates) {
    if (join.easting == null || join.northing == null) continue;
    const lateral = lateralToLine(tip, extE, extN, join);
    const t =
      (join.easting - tip.easting) * extE + (join.northing - tip.northing) * extN;
    if (t <= 1e-6) continue; // must be beyond tip
    if (!best || lateral < best.lateral) best = { join, lateral, t };
  }
  if (!best || best.lateral > 0.05) return null;

  const { join, t } = best;
  const newTip: ControlPoint = {
    ...tip,
    northing: join.northing,
    easting: join.easting,
    chainage:
      tipWhich === "end" ? tip.chainage + t : tip.chainage - t,
    rawChainage:
      tip.rawChainage != null
        ? tipWhich === "end"
          ? tip.rawChainage + t
          : tip.rawChainage - t
        : undefined,
    note: `extended to ${join.type}@${join.chainage.toFixed(2)} (BV switch)`,
  };

  const points = pts.map((p, i) => (i === tipIdx ? newTip : p));
  const sheetPoints = branch.sheetPoints.map((p) => {
    // sheetPoints may include EQN; match by replacing the same tip geom row
    if (
      p.type === tip.type &&
      Math.abs(p.chainage - tip.chainage) <= CH_TOL &&
      p.easting != null &&
      tip.easting != null &&
      hypot(p.easting - tip.easting, (p.northing ?? 0) - (tip.northing ?? 0)) <=
        XY_TOL
    ) {
      return { ...newTip };
    }
    return p;
  });

  const noteDetail = `${tipWhich} ${tip.type}@${tip.chainage.toFixed(2)}→${join.type}@${join.chainage.toFixed(2)} (+${t.toFixed(3)}m along tangent)`;
  return {
    alignment: { ...branch, points, sheetPoints },
    noteDetail,
  };
}

/**
 * Apply known radius-hand corrections, PI→PC/PT BV fillets, and tip extends
 * onto those fillets for switch wiring.
 */
export function applySheetCorrections(
  alignments: NamedAlignment[],
): { alignments: NamedAlignment[]; notes: string[] } {
  const notes: string[] = [];

  // 1) Per-alignment XY tip moves, radius fixes, PI fillets.
  const fillets = new Map<string, FilletResult>();
  let out: NamedAlignment[] = alignments.map((aln) => {
    let points = aln.points;
    let sheetPoints = aln.sheetPoints;
    let touched = false;

    const xyMoves = TIP_XY_MOVES.filter((f) => f.name === aln.name);
    if (xyMoves.length) {
      const applyXy = (p: ControlPoint): ControlPoint => {
        for (const f of xyMoves) {
          if (p.type !== f.type) continue;
          if (Math.abs(p.chainage - f.chainage) > CH_TOL) continue;
          touched = true;
          const chNote =
            f.toChainage != null
              ? ` ch ${p.chainage.toFixed(2)}→${f.toChainage.toFixed(2)}`
              : "";
          notes.push(
            `${aln.name}: ${p.type}@${p.chainage.toFixed(2)} XY → N=${f.northing} E=${f.easting}${chNote} (${f.note})`,
          );
          return {
            ...p,
            northing: f.northing,
            easting: f.easting,
            ...(f.toChainage != null
              ? { chainage: f.toChainage, rawChainage: f.toChainage }
              : {}),
          };
        }
        return p;
      };
      points = points.map(applyXy);
      sheetPoints = sheetPoints.map(applyXy);
    }

    const radiusFixes = RADIUS_SIGN_FIXES.filter((f) => f.name === aln.name);
    if (radiusFixes.length) {
      points = points.map((p) => {
        for (const f of radiusFixes) {
          if (f.type && p.type !== f.type) continue;
          if (Math.abs(p.chainage - f.chainage) > CH_TOL) continue;
          if (p.radius == null || Math.abs(p.radius - f.from) > R_TOL) continue;
          touched = true;
          notes.push(
            `${aln.name}: ${p.type}@${p.chainage.toFixed(2)} R ${f.from}→${f.to} (${f.note})`,
          );
          return { ...p, radius: f.to };
        }
        return p;
      });
      sheetPoints = sheetPoints.map((p) => {
        for (const f of radiusFixes) {
          if (f.type && p.type !== f.type) continue;
          if (Math.abs(p.chainage - f.chainage) > CH_TOL) continue;
          if (p.radius == null || Math.abs(p.radius - f.from) > R_TOL) continue;
          return { ...p, radius: f.to };
        }
        return p;
      });
    }

    for (const f of PI_CURVE_FILLETS.filter((x) => x.name === aln.name)) {
      const geom = filletPiOnPoints(points, f.piChainage, f.radiusAbs);
      if (!geom) continue;
      points = geom.points;
      const sheetGeom = filletPiOnPoints(
        sheetPoints,
        f.piChainage,
        f.radiusAbs,
      );
      if (sheetGeom) sheetPoints = sheetGeom.points;
      fillets.set(aln.name, geom);
      touched = true;
      notes.push(`${aln.name}: ${geom.noteDetail} (${f.note})`);
    }

    if (!touched) return aln;
    return { ...aln, points, sheetPoints };
  });

  // 2) Extend tips that sat on the old PI onto the BV tangency.
  out = out.map((aln) => {
    let current = aln;
    for (const ext of PI_JOIN_EXTENDS.filter((e) => e.branch === aln.name)) {
      const fillet = fillets.get(ext.host);
      if (!fillet) continue;
      // Prefer fillet whose PI chainage matches
      if (Math.abs(fillet.pi.chainage - ext.piChainage) > CH_TOL) continue;
      const moved = extendTipToFillet(current, ext.tip, fillet, ext.join);
      if (!moved) continue;
      current = moved.alignment;
      notes.push(`${aln.name}: ${moved.noteDetail} (${ext.note})`);
    }
    return current;
  });

  // 3) Cross-track BV8 tip fillets (frog-angle tips → through-tangent toe).
  //    Re-resolve hosts from the working set each time (sequential, multi-tip).
  const byName = () => new Map(out.map((a) => [a.name, a]));
  for (const join of BV8_TIP_FILLET_JOINS) {
    const map = byName();
    const branch = map.get(join.branch);
    const host = map.get(join.host);
    if (!branch || !host) continue;
    const moved = applyBv8TipFillet(branch, host, BV8_RADIUS_M);
    if (!moved) {
      notes.push(
        `${join.branch}: BV8 tip fillet skipped vs ${join.host} (${join.note})`,
      );
      continue;
    }
    out = out.map((a) => (a.name === join.branch ? moved.alignment : a));
    notes.push(`${join.branch}: ${moved.noteDetail} (${join.note})`);
  }

  return { alignments: out, notes };
}
