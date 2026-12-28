import type { NamedAlignment } from "../data/types";
import {
  buildAlignment,
  truncateAlignment,
  truncateAlignmentStart,
  type AlignmentModel,
} from "../geometry/alignment";
import { hypot, normalizeAngle, unitFromHeading } from "../geometry/math";

export type SwitchPosition = "normal" | "reverse";

/** Directed portal: crossing `s` while moving with `dir` may transfer. */
export interface Transfer {
  id: string;
  fromTrack: string;
  fromS: number;
  /** +1 = increasing chainage, -1 = decreasing */
  fromDir: 1 | -1;
  toTrack: string;
  toS: number;
  /** Travel sense on the destination after transfer. */
  toDir: 1 | -1;
  /** If set, only active when that switch is in `when`. */
  switchId?: string;
  when?: SwitchPosition;
  /** Always fire when reaching end of a crossover / merge. */
  unconditional?: boolean;
  label: string;
}

export interface SwitchDef {
  id: string;
  name: string;
  /** Anchor for drawing / nearest-switch pick. */
  trackId: string;
  chainage: number;
  x: number;
  y: number;
  normalLabel: string;
  reverseLabel: string;
}

export interface TrackNetwork {
  originEasting: number;
  originNorthing: number;
  tracks: Record<string, AlignmentModel>;
  trackOrder: string[];
  switches: SwitchDef[];
  transfers: Transfer[];
  /** Mutable switch levers. */
  positions: Record<string, SwitchPosition>;
}

const TRACK_ORDER = [
  "NSL_Down",
  "NSL_Up",
  "NSL_CES_Down",
  "NSL_CES_Up",
  "NSL_HUH_XOVER_1",
  "NSL_HUH_XOVER_2",
  "NSL_CES_XOVER_1",
  "NSL_CES_XOVER_2",
];

export function nearestOnTrack(
  track: AlignmentModel,
  x: number,
  y: number,
): { s: number; dist: number; x: number; y: number } {
  let best = {
    s: track.sMin,
    dist: Infinity,
    x: track.samples[0]?.x ?? 0,
    y: track.samples[0]?.y ?? 0,
  };
  for (const p of track.samples) {
    const d = hypot(p.x - x, p.y - y);
    if (d < best.dist) {
      best = { s: p.chainage, dist: d, x: p.x, y: p.y };
    }
  }
  return best;
}

function headingDeltaDeg(a: number, b: number): number {
  return Math.abs((normalizeAngle(a - b) * 180) / Math.PI);
}

/**
 * Snap a via endpoint onto a main: prefer shared tangent (low Δheading) and
 * low separation. Also tries the via-heading line crossing the main.
 */
export function tangentSnapToTrack(
  track: AlignmentModel,
  tip: { x: number; y: number; heading: number },
  searchPadM = 80,
): { s: number; dist: number; x: number; y: number; dH: number } {
  const near = nearestOnTrack(track, tip.x, tip.y);
  const lo = Math.max(track.sMin, near.s - searchPadM);
  const hi = Math.min(track.sMax, near.s + searchPadM);

  let best: {
    s: number;
    dist: number;
    x: number;
    y: number;
    dH: number;
    score: number;
  } | null = null;

  for (let s = lo; s <= hi; s += 0.1) {
    const p = track.poseAt(s);
    const dist = hypot(p.x - tip.x, p.y - tip.y);
    const dH = Math.min(
      headingDeltaDeg(p.heading, tip.heading),
      headingDeltaDeg(p.heading, tip.heading + Math.PI),
    );
    const score = dist + 0.12 * dH;
    if (!best || score < best.score) {
      best = { s, dist, x: p.x, y: p.y, dH, score };
    }
  }

  // Via-heading line × main (lateral zero) — often the geometric turnout toe
  const tang = unitFromHeading(tip.heading);
  const latOf = (x: number, y: number) =>
    (x - tip.x) * -tang.y + (y - tip.y) * tang.x;
  for (let i = 1; i < track.samples.length; i++) {
    const p0 = track.samples[i - 1];
    const p1 = track.samples[i];
    if (p0.chainage < lo || p0.chainage > hi) continue;
    const l0 = latOf(p0.x, p0.y);
    const l1 = latOf(p1.x, p1.y);
    if (l0 * l1 > 0) continue;
    const t =
      Math.abs(l0) + Math.abs(l1) < 1e-12
        ? 0
        : Math.abs(l0) / (Math.abs(l0) + Math.abs(l1));
    const s = p0.chainage + t * (p1.chainage - p0.chainage);
    const p = track.poseAt(s);
    const dist = hypot(p.x - tip.x, p.y - tip.y);
    const dH = Math.min(
      headingDeltaDeg(p.heading, tip.heading),
      headingDeltaDeg(p.heading, tip.heading + Math.PI),
    );
    const score = dist + 0.12 * dH;
    if (!best || score < best.score) {
      best = { s, dist, x: p.x, y: p.y, dH, score };
    }
  }

  return best ?? { ...near, dH: 0 };
}

function endLocal(
  track: AlignmentModel,
  which: "start" | "end",
): { s: number; x: number; y: number } {
  const pose = track.poseAt(which === "start" ? track.sMin : track.sMax);
  return { s: pose.chainage, x: pose.x, y: pose.y };
}

/** Find control-point chainage nearest to a world-local XY on a track. */
function controlNear(
  track: AlignmentModel,
  x: number,
  y: number,
  tol = 1,
): { s: number; x: number; y: number } | null {
  let best: { s: number; x: number; y: number; dist: number } | null = null;
  for (const p of track.controlLocal) {
    const d = hypot(p.x - x, p.y - y);
    if (d <= tol && (!best || d < best.dist)) {
      best = { s: p.chainage, x: p.x, y: p.y, dist: d };
    }
  }
  return best ? { s: best.s, x: best.x, y: best.y } : null;
}

function shortTrack(id: string): string {
  return id.replace(/^NSL_/, "").replace(/_/g, " ");
}

function addCrossover(
  net: {
    tracks: Record<string, AlignmentModel>;
    switches: SwitchDef[];
    transfers: Transfer[];
    positions: Record<string, SwitchPosition>;
  },
  opts: {
    id: string;
    name: string;
    viaId: string;
    fromTrack: string;
    toTrack: string;
    /** Max snap distance for endpoints onto mains (m). */
    snapTol?: number;
    /**
     * Place independent levers at both ends (scissors points).
     * When false, one lever gates entry from either end.
     */
    bothEnds?: boolean;
  },
): { fromJoin: { s: number; x: number; y: number }; toJoin: { s: number; x: number; y: number } } | null {
  const via = net.tracks[opts.viaId];
  const from = net.tracks[opts.fromTrack];
  const to = net.tracks[opts.toTrack];
  if (!via || !from || !to) return null;

  const aPose = via.poseAt(via.sMin);
  const bPose = via.poseAt(via.sMax);
  const snapTol = opts.snapTol ?? 15;

  const fromJoin = tangentSnapToTrack(from, aPose);
  const toJoin = tangentSnapToTrack(to, bPose);
  if (fromJoin.dist > snapTol || toJoin.dist > snapTol) {
    console.warn(
      `[${opts.id}] snap too far: from=${fromJoin.dist.toFixed(2)}m to=${toJoin.dist.toFixed(2)}m`,
    );
  }
  console.info(
    `[${opts.id}] joins: ${opts.fromTrack}@${fromJoin.s.toFixed(2)} ` +
      `sep=${fromJoin.dist.toFixed(3)}m dH=${fromJoin.dH.toFixed(2)}° → ` +
      `${opts.toTrack}@${toJoin.s.toFixed(2)} sep=${toJoin.dist.toFixed(3)}m dH=${toJoin.dH.toFixed(2)}°`,
  );

  const swA = opts.bothEnds ? `${opts.id}_a` : opts.id;
  const swB = opts.bothEnds ? `${opts.id}_b` : opts.id;

  net.positions[swA] = "normal";
  net.switches.push({
    id: swA,
    name: opts.bothEnds ? `${opts.name} (A)` : opts.name,
    trackId: opts.fromTrack,
    chainage: fromJoin.s,
    x: fromJoin.x,
    y: fromJoin.y,
    normalLabel: `Stay ${shortTrack(opts.fromTrack)}`,
    reverseLabel: `Via ${shortTrack(opts.viaId)} → ${shortTrack(opts.toTrack)}`,
  });

  if (opts.bothEnds) {
    net.positions[swB] = "normal";
    net.switches.push({
      id: swB,
      name: `${opts.name} (B)`,
      trackId: opts.toTrack,
      chainage: toJoin.s,
      x: toJoin.x,
      y: toJoin.y,
      normalLabel: `Stay ${shortTrack(opts.toTrack)}`,
      reverseLabel: `Via ${shortTrack(opts.viaId)} → ${shortTrack(opts.fromTrack)}`,
    });
  }

  // Facing: leave main onto crossover
  net.transfers.push({
    id: `${opts.id}:enter`,
    fromTrack: opts.fromTrack,
    fromS: fromJoin.s,
    fromDir: 1,
    toTrack: opts.viaId,
    toS: via.sMin,
    toDir: 1,
    switchId: swA,
    when: "reverse",
    label: `${opts.fromTrack} → ${opts.viaId}`,
  });
  net.transfers.push({
    id: `${opts.id}:enter-rev`,
    fromTrack: opts.toTrack,
    fromS: toJoin.s,
    fromDir: -1,
    toTrack: opts.viaId,
    toS: via.sMax,
    toDir: -1,
    switchId: swB,
    when: "reverse",
    label: `${opts.toTrack} → ${opts.viaId}`,
  });

  // Always leave crossover onto mains
  net.transfers.push({
    id: `${opts.id}:exit`,
    fromTrack: opts.viaId,
    fromS: via.sMax,
    fromDir: 1,
    toTrack: opts.toTrack,
    toS: toJoin.s,
    toDir: 1,
    unconditional: true,
    label: `${opts.viaId} → ${opts.toTrack}`,
  });
  net.transfers.push({
    id: `${opts.id}:exit-rev`,
    fromTrack: opts.viaId,
    fromS: via.sMin,
    fromDir: -1,
    toTrack: opts.fromTrack,
    toS: fromJoin.s,
    toDir: -1,
    unconditional: true,
    label: `${opts.viaId} → ${opts.fromTrack}`,
  });

  return { fromJoin, toJoin };
}

/**
 * Walk from shared start forward. Overlap ends when heading diverges;
 * snap to a sheet control on the through road when possible.
 */
export function findDivergenceJoinFromStart(
  branch: AlignmentModel,
  main: AlignmentModel,
  tolHeadingInDeg = 1,
  tolHeadingOutDeg = 3,
  maxSepM = 2.5,
): JoinHit {
  let lastIn: JoinHit | null = null;

  for (let i = 0; i < branch.samples.length; i++) {
    const bp = branch.samples[i];
    const n = nearestOnTrack(main, bp.x, bp.y);
    const mainPose = main.poseAt(n.s);
    const dH = headingDeltaDeg(bp.heading, mainPose.heading);
    const onTangent = dH <= tolHeadingInDeg && n.dist <= maxSepM;
    if (onTangent) {
      lastIn = {
        branchS: bp.chainage,
        mainS: n.s,
        x: bp.x,
        y: bp.y,
        sep: n.dist,
        dH,
      };
    } else if (lastIn && (dH > tolHeadingOutDeg || n.dist > maxSepM * 2)) {
      break;
    }
  }

  if (!lastIn) {
    const tip = endLocal(branch, "start");
    const n = nearestOnTrack(main, tip.x, tip.y);
    const mainPose = main.poseAt(n.s);
    const tipPose = branch.poseAt(tip.s);
    return {
      branchS: tip.s,
      mainS: n.s,
      x: tip.x,
      y: tip.y,
      sep: n.dist,
      dH: headingDeltaDeg(tipPose.heading, mainPose.heading),
    };
  }

  // Fine refine around the coarse leave
  let refined = lastIn;
  const lo = Math.max(branch.sMin, lastIn.branchS - 5);
  const hi = Math.min(branch.sMax, lastIn.branchS + 25);
  for (let s = lo; s <= hi; s += 0.1) {
    const bp = branch.poseAt(s);
    const n = nearestOnTrack(main, bp.x, bp.y);
    const mainPose = main.poseAt(n.s);
    const dH = headingDeltaDeg(bp.heading, mainPose.heading);
    if (dH > tolHeadingInDeg || n.dist > maxSepM) continue;
    const better =
      dH < refined.dH - 1e-6 ||
      (Math.abs(dH - refined.dH) <= 1e-6 && n.dist < refined.sep);
    if (better) {
      refined = {
        branchS: s,
        mainS: n.s,
        x: bp.x,
        y: bp.y,
        sep: n.dist,
        dH,
      };
    }
  }
  lastIn = refined;

  // Prefer a main (through-road) control on the shared tangent (e.g. Up PC).
  let bestMainCtrl: JoinHit | null = null;
  for (const c of main.controlLocal) {
    if (Math.abs(c.chainage - lastIn.mainS) > 25) continue;
    let nearestBranch = {
      s: lastIn.branchS,
      d: Infinity,
      heading: branch.poseAt(lastIn.branchS).heading,
    };
    for (let s = lastIn.branchS - 30; s <= lastIn.branchS + 30; s += 0.1) {
      if (s < branch.sMin || s > branch.sMax) continue;
      const bp = branch.poseAt(s);
      const d = hypot(bp.x - c.x, bp.y - c.y);
      if (d < nearestBranch.d) {
        nearestBranch = { s, d, heading: bp.heading };
      }
    }
    const mainPose = main.poseAt(c.chainage);
    const dH = headingDeltaDeg(nearestBranch.heading, mainPose.heading);
    if (nearestBranch.d > 0.5 || dH > tolHeadingInDeg) continue;
    if (!bestMainCtrl || nearestBranch.d < bestMainCtrl.sep) {
      bestMainCtrl = {
        branchS: nearestBranch.s,
        mainS: c.chainage,
        x: c.x,
        y: c.y,
        sep: nearestBranch.d,
        dH,
      };
    }
  }
  if (bestMainCtrl) return bestMainCtrl;

  return lastIn;
}

/**
 * Shared start: Up is through from POB; truncate Down's overlapped head and
 * place the split switch at the tangent diverge (not at coincident POB).
 */
function addStartSplit(
  net: {
    tracks: Record<string, AlignmentModel>;
    switches: SwitchDef[];
    transfers: Transfer[];
    positions: Record<string, SwitchPosition>;
  },
): void {
  const down0 = net.tracks.NSL_Down;
  const up = net.tracks.NSL_Up;
  if (!down0 || !up) return;

  const join = findDivergenceJoinFromStart(down0, up);
  const down = truncateAlignmentStart(down0, join.branchS);
  net.tracks.NSL_Down = down;

  console.info(
    `[nsl_start] truncate NSL_Down start at ${join.branchS.toFixed(2)} ` +
      `(was ${down0.sMin.toFixed(2)}); tangent switch on NSL_Up@${join.mainS.toFixed(2)} ` +
      `sep=${join.sep.toFixed(3)}m dH=${join.dH.toFixed(2)}°`,
  );

  const swId = "nsl_start";
  net.positions[swId] = "normal";
  net.switches.push({
    id: swId,
    name: "6701",
    trackId: "NSL_Up",
    chainage: join.mainS,
    x: join.x,
    y: join.y,
    normalLabel: "Stay NSL Up",
    reverseLabel: "Enter NSL Down",
  });

  // Merge: reverse off Down tip back onto Up
  net.transfers.push({
    id: `${swId}:merge`,
    fromTrack: "NSL_Down",
    fromS: down.sMin,
    fromDir: -1,
    toTrack: "NSL_Up",
    toS: join.mainS,
    toDir: -1,
    unconditional: true,
    label: "NSL_Down → NSL_Up (start merge)",
  });

  // Facing: Up increasing with REVERSE takes Down
  net.transfers.push({
    id: `${swId}:diverge`,
    fromTrack: "NSL_Up",
    fromS: join.mainS,
    fromDir: 1,
    toTrack: "NSL_Down",
    toS: down.sMin,
    toDir: 1,
    switchId: swId,
    when: "reverse",
    label: "NSL_Up → NSL_Down (start)",
  });
}

type JoinHit = {
  branchS: number;
  mainS: number;
  x: number;
  y: number;
  sep: number;
  dH: number;
};

/**
 * Walk from branch tip toward POB. A POE connector chord can stay nearly
 * parallel to the main while slowly drifting in separation — so divergence
 * is keyed primarily on heading (shared tangent), not a tight position tol.
 * Then snap to a sheet control (e.g. main PT) when it lies on that tangent.
 */
export function findDivergenceJoin(
  branch: AlignmentModel,
  main: AlignmentModel,
  tolHeadingInDeg = 1,
  tolHeadingOutDeg = 3,
  maxSepM = 2.5,
): JoinHit {
  let lastIn: JoinHit | null = null;

  for (let i = branch.samples.length - 1; i >= 0; i--) {
    const bp = branch.samples[i];
    const n = nearestOnTrack(main, bp.x, bp.y);
    const mainPose = main.poseAt(n.s);
    const dH = headingDeltaDeg(bp.heading, mainPose.heading);
    const onTangent = dH <= tolHeadingInDeg && n.dist <= maxSepM;
    if (onTangent) {
      lastIn = {
        branchS: bp.chainage,
        mainS: n.s,
        x: bp.x,
        y: bp.y,
        sep: n.dist,
        dH,
      };
    } else if (lastIn && (dH > tolHeadingOutDeg || n.dist > maxSepM * 2)) {
      break;
    }
  }

  if (!lastIn) {
    const tip = endLocal(branch, "end");
    const n = nearestOnTrack(main, tip.x, tip.y);
    const mainPose = main.poseAt(n.s);
    const tipPose = branch.poseAt(tip.s);
    return {
      branchS: tip.s,
      mainS: n.s,
      x: tip.x,
      y: tip.y,
      sep: n.dist,
      dH: headingDeltaDeg(tipPose.heading, mainPose.heading),
    };
  }

  // Refine with poseAt on a fine step around the coarse hit
  let refined = lastIn;
  const lo = Math.max(branch.sMin, lastIn.branchS - 25);
  const hi = Math.min(branch.sMax, lastIn.branchS + 5);
  for (let s = lo; s <= hi; s += 0.1) {
    const bp = branch.poseAt(s);
    const n = nearestOnTrack(main, bp.x, bp.y);
    const mainPose = main.poseAt(n.s);
    const dH = headingDeltaDeg(bp.heading, mainPose.heading);
    if (dH > tolHeadingInDeg || n.dist > maxSepM) continue;
    // Prefer smaller heading error, then smaller separation (true tangent).
    const better =
      dH < refined.dH - 1e-6 ||
      (Math.abs(dH - refined.dH) <= 1e-6 && n.dist < refined.sep);
    if (better) {
      refined = {
        branchS: s,
        mainS: n.s,
        x: bp.x,
        y: bp.y,
        sep: n.dist,
        dH,
      };
    }
  }
  lastIn = refined;

  // Prefer a main control on the shared tangent (e.g. NSL_Down PT @ CES join).
  let bestMainCtrl: JoinHit | null = null;
  for (const c of main.controlLocal) {
    if (Math.abs(c.chainage - lastIn.mainS) > 20) continue;
    let nearestBranch = {
      s: lastIn.branchS,
      d: Infinity,
      heading: branch.poseAt(lastIn.branchS).heading,
    };
    for (let s = lastIn.branchS - 30; s <= lastIn.branchS + 30; s += 0.1) {
      if (s < branch.sMin || s > branch.sMax) continue;
      const bp = branch.poseAt(s);
      const d = hypot(bp.x - c.x, bp.y - c.y);
      if (d < nearestBranch.d) {
        nearestBranch = { s, d, heading: bp.heading };
      }
    }
    const mainPose = main.poseAt(c.chainage);
    const dH = headingDeltaDeg(nearestBranch.heading, mainPose.heading);
    if (nearestBranch.d > 0.5 || dH > tolHeadingInDeg) continue;
    if (!bestMainCtrl || nearestBranch.d < bestMainCtrl.sep) {
      bestMainCtrl = {
        branchS: nearestBranch.s,
        mainS: c.chainage,
        x: c.x,
        y: c.y,
        sep: nearestBranch.d,
        dH,
      };
    }
  }
  if (bestMainCtrl) return bestMainCtrl;

  // Prefer a branch control on the main near the join (e.g. CES_Up PT).
  let bestBranchCtrl: JoinHit | null = null;
  for (const p of branch.controlLocal) {
    if (Math.abs(p.chainage - lastIn.branchS) > 40) continue;
    const n = nearestOnTrack(main, p.x, p.y);
    const mainPose = main.poseAt(n.s);
    const branchPose = branch.poseAt(p.chainage);
    const dH = headingDeltaDeg(branchPose.heading, mainPose.heading);
    if (n.dist > 0.5 || dH > tolHeadingInDeg) continue;
    if (!bestBranchCtrl || n.dist < bestBranchCtrl.sep) {
      bestBranchCtrl = {
        branchS: p.chainage,
        mainS: n.s,
        x: p.x,
        y: p.y,
        sep: n.dist,
        dH,
      };
    }
  }

  return bestBranchCtrl ?? lastIn;
}

/**
 * Truncate branch where it begins overlapping the main, and place the
 * join switch at that divergent point (not at the far coincident POE).
 */
function addBranchMergeAtDivergence(
  net: {
    tracks: Record<string, AlignmentModel>;
    switches: SwitchDef[];
    transfers: Transfer[];
    positions: Record<string, SwitchPosition>;
  },
  opts: {
    id: string;
    name: string;
    branchId: string;
    mainId: string;
  },
): void {
  const branch0 = net.tracks[opts.branchId];
  const main = net.tracks[opts.mainId];
  if (!branch0 || !main) return;

  const join = findDivergenceJoin(branch0, main);
  const branch = truncateAlignment(branch0, join.branchS);
  net.tracks[opts.branchId] = branch;

  console.info(
    `[${opts.id}] truncate ${opts.branchId} at ${join.branchS.toFixed(2)} ` +
      `(was ${branch0.sMax.toFixed(2)}); tangent switch on ${opts.mainId}@${join.mainS.toFixed(2)} ` +
      `sep=${join.sep.toFixed(3)}m dH=${join.dH.toFixed(2)}°`,
  );

  const mainPose = main.poseAt(join.mainS);
  const swId = opts.id;
  net.positions[swId] = "normal";
  net.switches.push({
    id: swId,
    name: opts.name,
    trackId: opts.mainId,
    chainage: join.mainS,
    x: mainPose.x,
    y: mainPose.y,
    normalLabel: `Stay ${shortTrack(opts.mainId)}`,
    reverseLabel: `Enter ${shortTrack(opts.branchId)}`,
  });

  net.transfers.push({
    id: `${swId}:merge`,
    fromTrack: opts.branchId,
    fromS: branch.sMax,
    fromDir: 1,
    toTrack: opts.mainId,
    toS: join.mainS,
    toDir: 1,
    unconditional: true,
    label: `${opts.branchId} → ${opts.mainId}`,
  });

  net.transfers.push({
    id: `${swId}:diverge`,
    fromTrack: opts.mainId,
    fromS: join.mainS,
    fromDir: -1,
    toTrack: opts.branchId,
    toS: branch.sMax,
    toDir: -1,
    switchId: swId,
    when: "reverse",
    label: `${opts.mainId} → ${opts.branchId}`,
  });
}

export function buildTrackNetwork(
  sources: NamedAlignment[],
  sampleStep = 1,
): TrackNetwork {
  const byName = new Map(sources.map((s) => [s.name, s]));
  const down = byName.get("NSL_Down");
  if (!down) throw new Error("NSL_Down missing from CSV");

  const origin = {
    easting: down.points[0].easting,
    northing: down.points[0].northing,
  };

  const tracks: Record<string, AlignmentModel> = {};
  const trackOrder: string[] = [];
  for (const name of TRACK_ORDER) {
    const src = byName.get(name);
    if (!src) continue;
    tracks[name] = buildAlignment(name, src.points, sampleStep, origin);
    trackOrder.push(name);
  }

  // Any extra alignments not in the preferred order
  for (const src of sources) {
    if (tracks[src.name]) continue;
    tracks[src.name] = buildAlignment(src.name, src.points, sampleStep, origin);
    trackOrder.push(src.name);
  }

  const switches: SwitchDef[] = [];
  const transfers: Transfer[] = [];
  const positions: Record<string, SwitchPosition> = {};
  const bag = { tracks, switches, transfers, positions };

  // Shared POB: Up/Down leave the same point
  addStartSplit(bag);

  // HUH scissors: XOVER_1 Down→Up, XOVER_2 Up→Down
  addCrossover(bag, {
    id: "huh_xover_1",
    name: "HUH Xover 1",
    viaId: "NSL_HUH_XOVER_1",
    fromTrack: "NSL_Down",
    toTrack: "NSL_Up",
    snapTol: 15,
  });
  addCrossover(bag, {
    id: "huh_xover_2",
    name: "HUH Xover 2",
    viaId: "NSL_HUH_XOVER_2",
    fromTrack: "NSL_Up",
    toTrack: "NSL_Down",
    snapTol: 15,
  });

  // CES branches: ignore overlap with NSL mains; switch at divergence
  if (tracks.NSL_CES_Up && tracks.NSL_Up) {
    addBranchMergeAtDivergence(bag, {
      id: "ces_up_join",
      name: "CES Up",
      branchId: "NSL_CES_Up",
      mainId: "NSL_Up",
    });
  }
  if (tracks.NSL_CES_Down && tracks.NSL_Down) {
    addBranchMergeAtDivergence(bag, {
      id: "ces_down_join",
      name: "CES Down",
      branchId: "NSL_CES_Down",
      mainId: "NSL_Down",
    });
  }

  // CES yard scissors — independent levers at both ends of each crossover
  addCrossover(bag, {
    id: "ces_xover_1",
    name: "CES Xover 1",
    viaId: "NSL_CES_XOVER_1",
    fromTrack: "NSL_CES_Up",
    toTrack: "NSL_CES_Down",
    snapTol: 1,
    bothEnds: true,
  });
  addCrossover(bag, {
    id: "ces_xover_2",
    name: "CES Xover 2",
    viaId: "NSL_CES_XOVER_2",
    fromTrack: "NSL_CES_Down",
    toTrack: "NSL_CES_Up",
    snapTol: 1,
    bothEnds: true,
  });

  // Fix CES xover join chainages to exact control points when available
  refineCesXoverJoins(bag);

  console.info(
    `[network] tracks=${trackOrder.length} switches=${switches.length} transfers=${transfers.length}`,
  );

  return {
    originEasting: origin.easting,
    originNorthing: origin.northing,
    tracks,
    trackOrder,
    switches,
    transfers,
    positions,
  };
}

/** Snap CES xover endpoints to the exact CES control points used in the sheet. */
function refineCesXoverJoins(net: {
  tracks: Record<string, AlignmentModel>;
  switches: SwitchDef[];
  transfers: Transfer[];
}): void {
  const pairs: {
    id: string;
    swA: string;
    swB: string;
    via: string;
    fromTrack: string;
    toTrack: string;
  }[] = [
    {
      id: "ces_xover_1",
      swA: "ces_xover_1_a",
      swB: "ces_xover_1_b",
      via: "NSL_CES_XOVER_1",
      fromTrack: "NSL_CES_Up",
      toTrack: "NSL_CES_Down",
    },
    {
      id: "ces_xover_2",
      swA: "ces_xover_2_a",
      swB: "ces_xover_2_b",
      via: "NSL_CES_XOVER_2",
      fromTrack: "NSL_CES_Down",
      toTrack: "NSL_CES_Up",
    },
  ];

  for (const p of pairs) {
    const via = net.tracks[p.via];
    const from = net.tracks[p.fromTrack];
    const to = net.tracks[p.toTrack];
    if (!via || !from || !to) continue;
    const a = endLocal(via, "start");
    const b = endLocal(via, "end");
    const fromJoin =
      controlNear(from, a.x, a.y, 0.5) ?? nearestOnTrack(from, a.x, a.y);
    const toJoin =
      controlNear(to, b.x, b.y, 0.5) ?? nearestOnTrack(to, b.x, b.y);

    const swA = net.switches.find((s) => s.id === p.swA);
    if (swA) {
      swA.chainage = fromJoin.s;
      swA.x = fromJoin.x;
      swA.y = fromJoin.y;
    }
    const swB = net.switches.find((s) => s.id === p.swB);
    if (swB) {
      swB.chainage = toJoin.s;
      swB.x = toJoin.x;
      swB.y = toJoin.y;
    }
    for (const t of net.transfers) {
      if (!t.id.startsWith(p.id)) continue;
      if (t.fromTrack === p.fromTrack && t.toTrack === p.via) t.fromS = fromJoin.s;
      if (t.fromTrack === p.toTrack && t.toTrack === p.via) t.fromS = toJoin.s;
      if (t.fromTrack === p.via && t.toTrack === p.toTrack) t.toS = toJoin.s;
      if (t.fromTrack === p.via && t.toTrack === p.fromTrack) t.toS = fromJoin.s;
    }
  }
}

export function isTransferActive(
  network: TrackNetwork,
  transfer: Transfer,
): boolean {
  if (transfer.unconditional) return true;
  if (!transfer.switchId || !transfer.when) return false;
  return network.positions[transfer.switchId] === transfer.when;
}

export function toggleSwitch(
  network: TrackNetwork,
  switchId: string,
): SwitchPosition {
  const cur = network.positions[switchId] ?? "normal";
  const next: SwitchPosition = cur === "normal" ? "reverse" : "normal";
  network.positions[switchId] = next;
  return next;
}

export function nearestSwitch(
  network: TrackNetwork,
  trackId: string,
  chainage: number,
  maxDistM = 80,
): SwitchDef | null {
  let best: { sw: SwitchDef; d: number } | null = null;
  const pose = network.tracks[trackId]?.poseAt(chainage);
  if (!pose) return null;
  for (const sw of network.switches) {
    const d = hypot(sw.x - pose.x, sw.y - pose.y);
    // Prefer switches on the same track, but allow nearby facing points
    const same = sw.trackId === trackId ? 0 : 15;
    const score = d + same;
    if (d <= maxDistM && (!best || score < best.d)) {
      best = { sw, d: score };
    }
  }
  return best?.sw ?? null;
}

export function fitNetworkCamera(
  network: TrackNetwork,
  width: number,
  height: number,
  pad = 48,
): { x: number; y: number; scale: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const id of network.trackOrder) {
    const track = network.tracks[id];
    for (const p of track.samples) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxY - minY, 1);
  const scale = Math.min((width - pad * 2) / w, (height - pad * 2) / h);
  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    scale,
  };
}
