import type { NamedAlignment } from "../data/types";
import {
  buildAlignment,
  truncateAlignment,
  truncateAlignmentStart,
  type AlignmentModel,
} from "../geometry/alignment";
import { hypot } from "../geometry/math";

export type SwitchPosition = "normal" | "reverse";

export interface Transfer {
  id: string;
  fromTrack: string;
  fromS: number;
  fromDir: 1 | -1;
  toTrack: string;
  toS: number;
  toDir: 1 | -1;
  switchId?: string;
  when?: SwitchPosition;
  unconditional?: boolean;
  label: string;
}

export interface SwitchDef {
  id: string;
  name: string;
  trackId: string;
  chainage: number;
  x: number;
  y: number;
  /**
   * Sheet control the switch sits on: host main control when coincident,
   * otherwise the trimmed via tip control (PC/PT/…).
   */
  controlType?: string;
  /** Alignment that owns `controlType` (host main or via). */
  controlTrackId?: string;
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
  positions: Record<string, SwitchPosition>;
  /** Data-quality notes surfaced at boot. */
  warnings: string[];
}

type JoinHit = {
  /** Chainage on the host (main) for transfers. */
  s: number;
  dist: number;
  x: number;
  y: number;
  dH: number;
  controlType?: string;
  controlTrackId?: string;
  /** True when seated on a sheet control (host or via tip). */
  onControl: boolean;
};

const STUB_SEP_M = 0.5;
const STUB_DH_DEG = 1.0;
/** Opposite-main scissors (tips after stub trim are mm-close). */
const JOIN_SNAP_M = 2.0;
/** Single-tip pocket/siding joins — keep tighter to skip plan-only approaches. */
const TIP_JOIN_SNAP_M = 1.0;
const TIP_JOIN_DH_DEG = 2.0;

/**
 * Tip seams that are through-running (same physical road continues under two
 * sheet names) — not turnouts. Wire with unconditional transfers; no SwitchDef.
 * Extended stub trim collapses duplicate overlap to a single PC≡PC seam.
 */
export const THROUGH_CONTINUITY_PAIRS: ReadonlyArray<{
  a: string;
  b: string;
}> = [
  { a: "TMC_TT1", b: "TMC_Permanent_Way_Siding_1" },
  { a: "TMC_TT2", b: "TMC_Stabling_Track_2" },
];

function throughPartner(
  trackId: string,
  otherId: string,
): boolean {
  return THROUGH_CONTINUITY_PAIRS.some(
    (p) =>
      (p.a === trackId && p.b === otherId) ||
      (p.b === trackId && p.a === otherId),
  );
}
/** Generic control search radius (UI / helpers). */
const CONTROL_SNAP_M = 0.75;
/**
 * Prefer a host sheet control only when the tip is essentially on it.
 * A via PC/PT often sits on the open ST–TS tangent a fraction of a metre
 * from ST/TS — that must stay on the tangent, not snap onto ST/TS.
 */
const HOST_CONTROL_COINCIDENT_M = 0.05;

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
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

/** World travel heading for chainage direction `dir` on a pose tangent. */
function travelHeading(poseHeading: number, dir: 1 | -1): number {
  return dir > 0 ? poseHeading : poseHeading + Math.PI;
}

/**
 * Pick chainage dir on `toPoseHeading` whose travel matches `fromTravelHeading`.
 * Keeps transfer hops from flipping world travel sense at tip joins.
 */
function matchingDir(
  fromTravelHeading: number,
  toPoseHeading: number,
): 1 | -1 {
  const dPlus = headingDeltaDeg(fromTravelHeading, toPoseHeading);
  const dMinus = headingDeltaDeg(fromTravelHeading, toPoseHeading + Math.PI);
  return dPlus <= dMinus ? 1 : -1;
}

function nearestOnHostLocal(
  host: AlignmentModel,
  x: number,
  y: number,
  hintS: number,
  pad = 120,
): { s: number; dist: number; x: number; y: number } {
  const lo = Math.max(host.sMin, hintS - pad);
  const hi = Math.min(host.sMax, hintS + pad);
  let best = { s: hintS, dist: Infinity, x: 0, y: 0 };
  for (let s = lo; s <= hi; s += 1) {
    const p = host.poseAt(s);
    const d = hypot(p.x - x, p.y - y);
    if (d < best.dist) best = { s, dist: d, x: p.x, y: p.y };
  }
  for (let s = best.s - 1; s <= best.s + 1; s += 0.1) {
    if (s < host.sMin || s > host.sMax) continue;
    const p = host.poseAt(s);
    const d = hypot(p.x - x, p.y - y);
    if (d < best.dist) best = { s, dist: d, x: p.x, y: p.y };
  }
  return best;
}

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

  return best ?? { ...near, dH: 0 };
}

/** Nearest sheet control on a track to world-local XY. */
export function controlNear(
  track: AlignmentModel,
  x: number,
  y: number,
  tol = CONTROL_SNAP_M,
): { s: number; x: number; y: number; type: string; dist: number } | null {
  let best: {
    s: number;
    x: number;
    y: number;
    type: string;
    dist: number;
  } | null = null;
  for (const p of track.controlLocal) {
    const d = hypot(p.x - x, p.y - y);
    if (d <= tol && (!best || d < best.dist)) {
      best = { s: p.chainage, x: p.x, y: p.y, type: p.type, dist: d };
    }
  }
  return best;
}

/**
 * Snap a trimmed via tip onto a host main.
 * Prefer a coincident host control; otherwise seat the switch on the via tip
 * control XY and take the host chainage at that point.
 */
export function snapTipToHost(
  host: AlignmentModel,
  tip: {
    x: number;
    y: number;
    heading: number;
    chainage?: number;
    /** Via tip sheet control (after stub trim). */
    viaControlType?: string;
    viaId?: string;
  },
  snapTol = JOIN_SNAP_M,
): JoinHit {
  const hint =
    tip.chainage != null &&
    tip.chainage >= host.sMin - 200 &&
    tip.chainage <= host.sMax + 200
      ? tip.chainage
      : nearestOnTrack(host, tip.x, tip.y).s;

  const soft = (() => {
    const n = nearestOnHostLocal(host, tip.x, tip.y, hint);
    const use =
      n.dist <= snapTol * 4 ? n : nearestOnTrack(host, tip.x, tip.y);
    const hp = host.poseAt(use.s);
    const dH = Math.min(
      headingDeltaDeg(tip.heading, hp.heading),
      headingDeltaDeg(tip.heading, hp.heading + Math.PI),
    );
    return { ...use, dH };
  })();

  // 1) Host control only if tip is essentially on it (not merely near ST/TS
  //    while sitting on the open ST–TS tangent — e.g. TMC_TT_XOVER_4B PC).
  let bestCtrl: JoinHit | null = null;
  for (const c of host.controlLocal) {
    if (Math.abs(c.chainage - soft.s) > 40) continue;
    const dist = hypot(c.x - tip.x, c.y - tip.y);
    if (dist > HOST_CONTROL_COINCIDENT_M) continue;
    const hp = host.poseAt(c.chainage);
    const dH = Math.min(
      headingDeltaDeg(tip.heading, hp.heading),
      headingDeltaDeg(tip.heading, hp.heading + Math.PI),
    );
    if (dH > 2) continue;
    const score = dist + 0.08 * dH;
    if (!bestCtrl || score < bestCtrl.dist + 0.08 * bestCtrl.dH) {
      bestCtrl = {
        s: c.chainage,
        x: c.x,
        y: c.y,
        dist,
        dH,
        controlType: c.type,
        controlTrackId: host.name,
        onControl: true,
      };
    }
  }
  if (bestCtrl) return bestCtrl;

  // Nearest point on host (lands on ST–TS tangent when tip is mid-segment).
  const tan =
    soft.dist <= snapTol
      ? {
          s: soft.s,
          x: soft.x,
          y: soft.y,
          dist: soft.dist,
          dH: soft.dH,
        }
      : tangentSnapToTrack(host, tip, 100);

  // 2) Seat on via tip control (PC/PT/…) at its XY; host chainage = tangent foot
  if (tip.viaControlType && tan.dist <= snapTol) {
    return {
      s: tan.s,
      x: tip.x,
      y: tip.y,
      dist: tan.dist,
      dH: tan.dH,
      controlType: tip.viaControlType,
      controlTrackId: tip.viaId,
      onControl: true,
    };
  }

  return {
    s: tan.s,
    x: tan.x,
    y: tan.y,
    dist: tan.dist,
    dH: tan.dH,
    onControl: false,
  };
}

function tipControl(
  via: AlignmentModel,
  which: "start" | "end",
): { type: string; chainage: number; x: number; y: number; heading: number } {
  const pose = via.poseAt(which === "start" ? via.sMin : via.sMax);
  const ctrls = via.controlLocal;
  const c =
    which === "start" ? ctrls[0] : ctrls[ctrls.length - 1];
  if (c && Math.abs(c.chainage - pose.chainage) < 0.05) {
    return {
      type: c.type,
      chainage: c.chainage,
      x: c.x,
      y: c.y,
      heading: pose.heading,
    };
  }
  return {
    type: which === "start" ? "POB" : "POE",
    chainage: pose.chainage,
    x: pose.x,
    y: pose.y,
    heading: pose.heading,
  };
}

function poseOnHost(
  branch: AlignmentModel,
  s: number,
  host: AlignmentModel,
): { on: boolean; sep: number; dH: number; hostS: number } {
  const bp = branch.poseAt(s);
  let hint = s;
  if (hint < host.sMin - 50 || hint > host.sMax + 50) {
    const g = nearestOnTrack(host, bp.x, bp.y);
    hint = g.s;
  }
  const n = nearestOnHostLocal(host, bp.x, bp.y, hint);
  const use = n.dist <= STUB_SEP_M * 5 ? n : nearestOnTrack(host, bp.x, bp.y);
  const hp = host.poseAt(use.s);
  const dH = Math.min(
    headingDeltaDeg(bp.heading, hp.heading),
    headingDeltaDeg(bp.heading, hp.heading + Math.PI),
  );
  return {
    on: use.dist <= STUB_SEP_M && dH <= STUB_DH_DEG,
    sep: use.dist,
    dH,
    hostS: use.s,
  };
}

function segmentFullyOnHost(
  branch: AlignmentModel,
  s0: number,
  s1: number,
  host: AlignmentModel,
): boolean {
  const lo = Math.min(s0, s1);
  const hi = Math.max(s0, s1);
  if (hi - lo < 0.15) {
    return poseOnHost(branch, lo, host).on;
  }
  const samples = [
    lo,
    lo + 0.25 * (hi - lo),
    0.5 * (lo + hi),
    lo + 0.75 * (hi - lo),
    hi,
  ];
  return samples.every((s) => poseOnHost(branch, s, host).on);
}

/**
 * Drop virtual-tangent tip stubs (POB→PC / PT→POE fully on a host road —
 * main or another via) so the tip sits at the real diverge control.
 */
export function trimViaTipStubs(
  branch: AlignmentModel,
  hosts: AlignmentModel[],
): { model: AlignmentModel; notes: string[] } {
  const notes: string[] = [];
  let model = branch;
  const ctrls = model.controlLocal;

  // Start stub: POB → first interior control, fully on a host.
  // Skip POB→POE-only sheets (no diverge control; trimming would wipe the track).
  if (ctrls.length >= 2 && ctrls[0].type === "POB") {
    const inner = ctrls[1];
    if (inner.type !== "POE" && inner.chainage < model.sMax - 1e-3) {
      for (const host of hosts) {
        if (host.name === model.name) continue;
        if (!segmentFullyOnHost(model, ctrls[0].chainage, inner.chainage, host)) {
          continue;
        }
        const len = Math.abs(inner.chainage - ctrls[0].chainage);
        if (inner.chainage > model.sMin + 1e-6) {
          model = truncateAlignmentStart(model, inner.chainage);
          notes.push(
            `ignore start stub ${ctrls[0].type}→${inner.type} (${len.toFixed(1)}m on ${host.name}); tip now ${inner.type}@${inner.chainage.toFixed(2)}`,
          );
        }
        break;
      }
    }
  }

  // End stub: last interior → POE, fully on a host
  const ctrls2 = model.controlLocal;
  if (ctrls2.length >= 2 && ctrls2[ctrls2.length - 1].type === "POE") {
    const tip = ctrls2[ctrls2.length - 1];
    const inner = ctrls2[ctrls2.length - 2];
    if (inner.type !== "POB" && inner.chainage > model.sMin + 1e-3) {
      for (const host of hosts) {
        if (host.name === model.name) continue;
        if (!segmentFullyOnHost(model, inner.chainage, tip.chainage, host)) {
          continue;
        }
        const len = Math.abs(tip.chainage - inner.chainage);
        if (inner.chainage < model.sMax - 1e-6) {
          model = truncateAlignment(model, inner.chainage);
          notes.push(
            `ignore end stub ${inner.type}→${tip.type} (${len.toFixed(1)}m on ${host.name}); tip now ${inner.type}@${inner.chainage.toFixed(2)}`,
          );
        }
        break;
      }
    }
  }

  return { model, notes };
}

/**
 * For through-continuity pairs, keep trimming tip segments that still lie on
 * the partner (even when the tip is already PC/PT) until a single seam remains.
 */
export function trimThroughContinuityOverlaps(
  tracks: Record<string, AlignmentModel>,
): { notes: string[] } {
  const notes: string[] = [];

  const trimEndWhileOn = (
    branchId: string,
    hostId: string,
  ): boolean => {
    const branch = tracks[branchId];
    const host = tracks[hostId];
    if (!branch || !host) return false;
    const ctrls = branch.controlLocal;
    if (ctrls.length < 2) return false;
    const tip = ctrls[ctrls.length - 1];
    const inner = ctrls[ctrls.length - 2];
    if (inner.chainage <= branch.sMin + 1e-3) return false;
    if (!segmentFullyOnHost(branch, inner.chainage, tip.chainage, host)) {
      return false;
    }
    const len = Math.abs(tip.chainage - inner.chainage);
    tracks[branchId] = truncateAlignment(branch, inner.chainage);
    notes.push(
      `${branchId}: through-trim end ${tip.type}→${inner.type} (${len.toFixed(1)}m on ${hostId}); tip now ${inner.type}@${inner.chainage.toFixed(2)}`,
    );
    return true;
  };

  const trimStartWhileOn = (
    branchId: string,
    hostId: string,
  ): boolean => {
    const branch = tracks[branchId];
    const host = tracks[hostId];
    if (!branch || !host) return false;
    const ctrls = branch.controlLocal;
    if (ctrls.length < 2) return false;
    const tip = ctrls[0];
    const inner = ctrls[1];
    if (inner.chainage >= branch.sMax - 1e-3) return false;
    if (!segmentFullyOnHost(branch, tip.chainage, inner.chainage, host)) {
      return false;
    }
    const len = Math.abs(inner.chainage - tip.chainage);
    tracks[branchId] = truncateAlignmentStart(branch, inner.chainage);
    notes.push(
      `${branchId}: through-trim start ${tip.type}→${inner.type} (${len.toFixed(1)}m on ${hostId}); tip now ${inner.type}@${inner.chainage.toFixed(2)}`,
    );
    return true;
  };

  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (const { a, b } of THROUGH_CONTINUITY_PAIRS) {
      if (trimEndWhileOn(a, b)) changed = true;
      if (trimEndWhileOn(b, a)) changed = true;
      if (trimStartWhileOn(a, b)) changed = true;
      if (trimStartWhileOn(b, a)) changed = true;
    }
    if (!changed) break;
  }
  return { notes };
}

function shortTrack(id: string): string {
  return id.replace(/^TML_/, "").replace(/_/g, " ");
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
    fromJoin: JoinHit;
    toJoin: JoinHit;
    bothEnds?: boolean;
  },
): boolean {
  const via = net.tracks[opts.viaId];
  if (!via) return false;

  const fromJoin = opts.fromJoin;
  const toJoin = opts.toJoin;

  console.info(
    `[${opts.id}] ${opts.fromTrack}@${fromJoin.s.toFixed(2)}` +
      `${fromJoin.controlType ? `:${fromJoin.controlType}` : ""} ` +
      `(${fromJoin.dist.toFixed(3)}m / ${fromJoin.dH.toFixed(2)}°` +
      `${fromJoin.onControl ? " CTRL" : ""}) ↔ ` +
      `${opts.toTrack}@${toJoin.s.toFixed(2)}` +
      `${toJoin.controlType ? `:${toJoin.controlType}` : ""} ` +
      `(${toJoin.dist.toFixed(3)}m / ${toJoin.dH.toFixed(2)}°` +
      `${toJoin.onControl ? " CTRL" : ""})`,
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
    controlType: fromJoin.controlType,
    controlTrackId: fromJoin.controlTrackId,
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
      controlType: toJoin.controlType,
      controlTrackId: toJoin.controlTrackId,
      normalLabel: `Stay ${shortTrack(opts.toTrack)}`,
      reverseLabel: `Via ${shortTrack(opts.viaId)} → ${shortTrack(opts.fromTrack)}`,
    });
  }

  const fromTrack = net.tracks[opts.fromTrack];
  const toTrack = net.tracks[opts.toTrack];
  const viaStart = via.poseAt(via.sMin);
  const viaEnd = via.poseAt(via.sMax);
  const fromPose = fromTrack.poseAt(fromJoin.s);
  const toPose = toTrack.poseAt(toJoin.s);

  // Facing enter only — trailing past reverse points must stay on the through road.
  const enterAToDir: 1 | -1 = 1;
  const facingFromDir = matchingDir(
    travelHeading(viaStart.heading, enterAToDir),
    fromPose.heading,
  );
  const exitAToDir = matchingDir(
    travelHeading(viaEnd.heading, 1),
    toPose.heading,
  );
  const enterBToDir: 1 | -1 = -1;
  const facingToDir = matchingDir(
    travelHeading(viaEnd.heading, enterBToDir),
    toPose.heading,
  );
  const exitBToDir = matchingDir(
    travelHeading(viaStart.heading, -1),
    fromPose.heading,
  );

  net.transfers.push({
    id: `${opts.id}_enter`,
    fromTrack: opts.fromTrack,
    fromS: fromJoin.s,
    fromDir: facingFromDir,
    toTrack: opts.viaId,
    toS: via.sMin,
    toDir: enterAToDir,
    switchId: swA,
    when: "reverse",
    label: `${opts.name} enter`,
  });
  net.transfers.push({
    id: `${opts.id}_exit`,
    fromTrack: opts.viaId,
    fromS: via.sMax,
    fromDir: 1,
    toTrack: opts.toTrack,
    toS: toJoin.s,
    toDir: exitAToDir,
    unconditional: true,
    label: `${opts.name} exit`,
  });
  net.transfers.push({
    id: `${opts.id}_enter_b`,
    fromTrack: opts.toTrack,
    fromS: toJoin.s,
    fromDir: facingToDir,
    toTrack: opts.viaId,
    toS: via.sMax,
    toDir: enterBToDir,
    switchId: opts.bothEnds ? swB : swA,
    when: "reverse",
    label: `${opts.name} enter B`,
  });
  net.transfers.push({
    id: `${opts.id}_exit_b`,
    fromTrack: opts.viaId,
    fromS: via.sMin,
    fromDir: -1,
    toTrack: opts.fromTrack,
    toS: fromJoin.s,
    toDir: exitBToDir,
    unconditional: true,
    label: `${opts.name} exit B`,
  });

  return true;
}

/**
 * Single-tip join onto a host track (main, loop, or another via).
 */
function addTipJoin(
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
    hostId: string;
    tip: "start" | "end";
    join: JoinHit;
    /**
     * Through-running continuity (same road, two sheet names): both ways
     * unconditional, no SwitchDef. Default = turnout (host stay / enter via).
     */
    through?: boolean;
  },
): boolean {
  const via = net.tracks[opts.viaId];
  if (!via || !net.tracks[opts.hostId]) return false;
  const viaS = opts.tip === "start" ? via.sMin : via.sMax;
  const viaDirOut: 1 | -1 = opts.tip === "start" ? -1 : 1;
  const viaDirIn: 1 | -1 = opts.tip === "start" ? 1 : -1;
  const through = !!opts.through;

  console.info(
    `[${opts.id}${through ? " through" : ""}] ${opts.hostId}@${opts.join.s.toFixed(2)}` +
      `${opts.join.controlType ? `:${opts.join.controlType}` : ""} ` +
      `↔ ${opts.viaId}:${opts.tip} ` +
      `(${opts.join.dist.toFixed(3)}m / ${opts.join.dH.toFixed(2)}°` +
      `${opts.join.onControl ? " CTRL" : ""})`,
  );

  if (!through) {
    net.positions[opts.id] = "normal";
    net.switches.push({
      id: opts.id,
      name: opts.name,
      trackId: opts.hostId,
      chainage: opts.join.s,
      x: opts.join.x,
      y: opts.join.y,
      controlType: opts.join.controlType,
      controlTrackId: opts.join.controlTrackId,
      normalLabel: `Stay ${shortTrack(opts.hostId)}`,
      reverseLabel: `Enter ${shortTrack(opts.viaId)}`,
    });
  }

  const host = net.tracks[opts.hostId];
  const tipPose = via.poseAt(viaS);
  const hostPose = host.poseAt(opts.join.s);
  const exitToDir = matchingDir(
    travelHeading(tipPose.heading, viaDirOut),
    hostPose.heading,
  );
  // Facing host approach — for turnouts, trailing must not divert onto the via.
  // For through continuity, both travel senses hop unconditionally.
  const facingHostDir = matchingDir(
    travelHeading(tipPose.heading, viaDirIn),
    hostPose.heading,
  );

  // Leave via → host (unconditional at tip)
  net.transfers.push({
    id: `${opts.id}_exit`,
    fromTrack: opts.viaId,
    fromS: viaS,
    fromDir: viaDirOut,
    toTrack: opts.hostId,
    toS: opts.join.s,
    toDir: exitToDir,
    unconditional: true,
    label: `${opts.name} exit`,
  });
  // Enter via from host: reverse-gated for turnouts; always for through.
  net.transfers.push({
    id: `${opts.id}_enter`,
    fromTrack: opts.hostId,
    fromS: opts.join.s,
    fromDir: facingHostDir,
    toTrack: opts.viaId,
    toS: viaS,
    toDir: viaDirIn,
    ...(through
      ? { unconditional: true }
      : { switchId: opts.id, when: "reverse" as const }),
    label: `${opts.name} enter`,
  });

  return true;
}

function tipAlreadyWired(
  net: { tracks: Record<string, AlignmentModel>; transfers: Transfer[] },
  viaId: string,
  tip: "start" | "end",
): boolean {
  const via = net.tracks[viaId];
  if (!via) return false;
  const tipS = tip === "start" ? via.sMin : via.sMax;
  return net.transfers.some(
    (t) =>
      (t.fromTrack === viaId && Math.abs(t.fromS - tipS) < 0.5) ||
      (t.toTrack === viaId && Math.abs(t.toS - tipS) < 0.5),
  );
}

function detectUpDownOverlap(
  up: AlignmentModel,
  dn: AlignmentModel,
  step = 2,
  tol = 0.3,
): { s0: number; s1: number; minDist: number } | null {
  const nearDown = (x: number, y: number, hintS: number) => {
    const pad = 80;
    const lo = Math.max(dn.sMin, hintS - pad);
    const hi = Math.min(dn.sMax, hintS + pad);
    let best = { s: hintS, dist: Infinity };
    for (let s = lo; s <= hi; s += 1) {
      const p = dn.poseAt(s);
      const d = hypot(p.x - x, p.y - y);
      if (d < best.dist) best = { s, dist: d };
    }
    return best;
  };

  let run: { s0: number; s1: number; minDist: number } | null = null;
  let best: { s0: number; s1: number; minDist: number } | null = null;
  for (let s = up.sMin; s <= up.sMax; s += step) {
    const p = up.poseAt(s);
    const near = nearDown(p.x, p.y, s);
    if (near.dist <= tol) {
      if (!run) run = { s0: s, s1: s, minDist: near.dist };
      else {
        run.s1 = s;
        run.minDist = Math.min(run.minDist, near.dist);
      }
    } else if (run) {
      if (!best || run.s1 - run.s0 > best.s1 - best.s0) best = run;
      run = null;
    }
  }
  if (run && (!best || run.s1 - run.s0 > best.s1 - best.s0)) best = run;
  return best;
}

/**
 * Build TML network: trim virtual-tangent tip stubs, snap switches onto
 * exact host control points, wire opposite-main scissors and single-main tips.
 */
export function buildTrackNetwork(
  sources: NamedAlignment[],
  sampleStep = 2,
): TrackNetwork {
  const byName = new Map(sources.map((s) => [s.name, s]));
  const upSrc = byName.get("TML_Up");
  const dnSrc = byName.get("TML_Down");
  if (!upSrc || !dnSrc) {
    throw new Error("TML_Up / TML_Down missing from CSV");
  }

  const origin = {
    easting: dnSrc.points[0].easting!,
    northing: dnSrc.points[0].northing!,
  };

  const warnings: string[] = [];
  const tracks: Record<string, AlignmentModel> = {};
  const trackOrder: string[] = [];

  for (const name of ["TML_Down", "TML_Up"]) {
    const src = byName.get(name)!;
    tracks[name] = buildAlignment(name, src.points, sampleStep, origin);
    trackOrder.push(name);
    const worst = [...tracks[name].residuals].sort(
      (a, b) => b.errorM - a.errorM,
    )[0];
    if (worst && worst.errorM > 0.5) {
      warnings.push(
        `${name} max reconstruction residual ${worst.errorM.toFixed(3)}m at ${worst.type} @${worst.chainage.toFixed(1)}`,
      );
    }
  }

  const mains = [tracks.TML_Up, tracks.TML_Down];
  const overlap = detectUpDownOverlap(tracks.TML_Up, tracks.TML_Down);
  if (overlap && overlap.s1 - overlap.s0 > 50) {
    console.info(
      `[tml] plan-stacked corridor ~${(overlap.s1 - overlap.s0).toFixed(0)}m ` +
        `(Up ${overlap.s0.toFixed(0)}..${overlap.s1.toFixed(0)}, plan sep ${overlap.minDist.toFixed(3)}m) — ` +
        `vertical separation; do not treat as a transfer`,
    );
  }

  const switches: SwitchDef[] = [];
  const transfers: Transfer[] = [];
  const positions: Record<string, SwitchPosition> = {};
  const bag = { tracks, switches, transfers, positions };

  const vias = sources.filter(
    (s) => s.name !== "TML_Up" && s.name !== "TML_Down",
  );

  let wiredXover = 0;
  let wiredTip = 0;
  let trimmed = 0;
  let offControl = 0;

  // 1) Build vias and drop tip stubs that lie on the mains
  for (const via of vias) {
    const raw = buildAlignment(via.name, via.points, sampleStep, origin);
    const { model, notes } = trimViaTipStubs(raw, mains);
    tracks[via.name] = model;
    for (const n of notes) {
      console.info(`[trim] ${via.name}: ${n}`);
      trimmed++;
    }
  }

  // 2) Drop tip stubs that lie on another via (e.g. EMG PT→POE on LOOP)
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    const viaModels = vias
      .map((v) => tracks[v.name])
      .filter(Boolean) as AlignmentModel[];
    for (const via of vias) {
      const cur = tracks[via.name];
      if (!cur) continue;
      const hosts = [...mains, ...viaModels.filter((m) => m.name !== via.name)];
      const { model, notes } = trimViaTipStubs(cur, hosts);
      if (!notes.length) continue;
      tracks[via.name] = model;
      changed = true;
      for (const n of notes) {
        console.info(`[trim] ${via.name}: ${n}`);
        trimmed++;
      }
    }
    if (!changed) break;
  }

  // 2b) Through-continuity pairs: collapse remaining tip-on-partner overlap
  //     (PC→PT still coincident after POB/POE stub trim) to one seam.
  {
    const { notes } = trimThroughContinuityOverlaps(tracks);
    for (const n of notes) {
      console.info(`[trim] ${n}`);
      trimmed++;
    }
  }

  // 3) Wire joins using trimmed tips
  for (const via of vias) {
    const model = tracks[via.name];
    if (!model) continue;

    const aTip = tipControl(model, "start");
    const bTip = tipControl(model, "end");
    const tipMeta = (t: typeof aTip) => ({
      x: t.x,
      y: t.y,
      heading: t.heading,
      chainage: t.chainage,
      viaControlType: t.type,
      viaId: via.name,
    });
    const aUp = snapTipToHost(tracks.TML_Up, tipMeta(aTip));
    const aDn = snapTipToHost(tracks.TML_Down, tipMeta(aTip));
    const bUp = snapTipToHost(tracks.TML_Up, tipMeta(bTip));
    const bDn = snapTipToHost(tracks.TML_Down, tipMeta(bTip));

    const opt1 = {
      from: "TML_Down" as const,
      to: "TML_Up" as const,
      fromJoin: aDn,
      toJoin: bUp,
      score: aDn.dist + bUp.dist + 0.05 * (aDn.dH + bUp.dH),
    };
    const opt2 = {
      from: "TML_Up" as const,
      to: "TML_Down" as const,
      fromJoin: aUp,
      toJoin: bDn,
      score: aUp.dist + bDn.dist + 0.05 * (aUp.dH + bUp.dH),
    };

    const best = opt1.score <= opt2.score ? opt1 : opt2;
    const oppositeMains =
      (best === opt1 &&
        aDn.dist <= JOIN_SNAP_M &&
        bUp.dist <= JOIN_SNAP_M) ||
      (best === opt2 &&
        aUp.dist <= JOIN_SNAP_M &&
        bDn.dist <= JOIN_SNAP_M);

    const idBase = via.name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const pretty = via.name.replace(/_/g, " ");

    if (oppositeMains) {
      trackOrder.push(via.name);
      const ok = addCrossover(bag, {
        id: idBase,
        name: pretty,
        viaId: via.name,
        fromTrack: best.from,
        toTrack: best.to,
        fromJoin: best.fromJoin,
        toJoin: best.toJoin,
        bothEnds: true,
      });
      if (ok) {
        wiredXover++;
        if (!best.fromJoin.onControl) {
          offControl++;
          warnings.push(
            `${via.name} start switch not on host control (${best.from} @${best.fromJoin.s.toFixed(2)})`,
          );
        }
        if (!best.toJoin.onControl) {
          offControl++;
          warnings.push(
            `${via.name} end switch not on host control (${best.to} @${best.toJoin.s.toFixed(2)})`,
          );
        }
      }
      continue;
    }

    // Single-main tip joins — pockets, loops, sidings
    type TipCand = {
      tip: "start" | "end";
      mainId: "TML_Up" | "TML_Down";
      join: JoinHit;
    };
    const tips: TipCand[] = [];
    const startBest =
      aUp.dist <= aDn.dist
        ? { mainId: "TML_Up" as const, join: aUp }
        : { mainId: "TML_Down" as const, join: aDn };
    const endBest =
      bUp.dist <= bDn.dist
        ? { mainId: "TML_Up" as const, join: bUp }
        : { mainId: "TML_Down" as const, join: bDn };
    if (
      startBest.join.dist <= TIP_JOIN_SNAP_M &&
      startBest.join.dH <= TIP_JOIN_DH_DEG
    ) {
      tips.push({ tip: "start", ...startBest });
    }
    if (
      endBest.join.dist <= TIP_JOIN_SNAP_M &&
      endBest.join.dH <= TIP_JOIN_DH_DEG
    ) {
      tips.push({ tip: "end", ...endBest });
    }

    if (!tips.length) {
      const nearMain =
        Math.min(aUp.dist, aDn.dist, bUp.dist, bDn.dist) <= 5;
      if (nearMain) trackOrder.push(via.name);
      else {
        // Keep if a later via↔via pass may claim it (near another via tip)
        trackOrder.push(via.name);
      }
      continue;
    }

    trackOrder.push(via.name);
    for (const t of tips) {
      const tipId = `${idBase}_${t.tip}`;
      const through = throughPartner(via.name, t.mainId);
      const ok = addTipJoin(bag, {
        id: tipId,
        name: `${pretty} (${t.tip})`,
        viaId: via.name,
        hostId: t.mainId,
        tip: t.tip,
        join: t.join,
        through,
      });
      if (ok) {
        wiredTip++;
        if (!t.join.onControl) {
          offControl++;
          warnings.push(
            `${via.name} ${t.tip} ${through ? "through-join" : "switch"} not on host control (${t.mainId} @${t.join.s.toFixed(2)})`,
          );
        }
      }
    }
  }

  // Via↔via tip joins (after stub trim — e.g. EMG PT → LOOP tangent)
  let wiredViaVia = 0;
  const viaNames = trackOrder.filter(
    (n) => n !== "TML_Up" && n !== "TML_Down" && tracks[n],
  );
  for (const viaName of viaNames) {
    const model = tracks[viaName];
    const idBase = viaName.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const pretty = viaName.replace(/_/g, " ");
    for (const tip of ["start", "end"] as const) {
      if (tipAlreadyWired(bag, viaName, tip)) continue;
      const t = tipControl(model, tip);
      let best: { hostId: string; join: JoinHit } | null = null;
      for (const hostId of viaNames) {
        if (hostId === viaName) continue;
        const join = snapTipToHost(tracks[hostId], {
          x: t.x,
          y: t.y,
          heading: t.heading,
          chainage: t.chainage,
          viaControlType: t.type,
          viaId: viaName,
        });
        if (join.dist > TIP_JOIN_SNAP_M || join.dH > TIP_JOIN_DH_DEG) continue;
        if (
          !best ||
          join.dist + 0.05 * join.dH < best.join.dist + 0.05 * best.join.dH
        ) {
          best = { hostId, join };
        }
      }
      if (!best) continue;
      const tipId = `${idBase}_${tip}`;
      const through = throughPartner(viaName, best.hostId);
      const ok = addTipJoin(bag, {
        id: tipId,
        name: `${pretty} (${tip})`,
        viaId: viaName,
        hostId: best.hostId,
        tip,
        join: best.join,
        through,
      });
      if (ok) {
        wiredViaVia++;
        wiredTip++;
        if (!best.join.onControl) {
          offControl++;
          warnings.push(
            `${viaName} ${tip} ${through ? "through-join" : "switch"} not on host control (${best.hostId} @${best.join.s.toFixed(2)})`,
          );
        }
      }
    }
  }

  // Drop display-only vias that never joined and sit far from every kept track
  // (mains or other vias — keeps parallel yard roads like SPHD_PWS01 next to PWS02).
  for (const via of vias) {
    if (!tracks[via.name]) continue;
    const used = bag.transfers.some(
      (t) => t.fromTrack === via.name || t.toTrack === via.name,
    );
    if (used) continue;
    const model = tracks[via.name];
    const a = model.poseAt(model.sMin);
    const b = model.poseAt(model.sMax);
    let nearAny = Infinity;
    for (const otherId of trackOrder) {
      if (otherId === via.name || !tracks[otherId]) continue;
      const o = tracks[otherId];
      nearAny = Math.min(
        nearAny,
        nearestOnTrack(o, a.x, a.y).dist,
        nearestOnTrack(o, b.x, b.y).dist,
      );
    }
    if (nearAny > 5) {
      delete tracks[via.name];
      const ix = trackOrder.indexOf(via.name);
      if (ix >= 0) trackOrder.splice(ix, 1);
    }
  }

  console.info(
    `[tml-network] tracks=${trackOrder.length} xovers=${wiredXover} tipJoins=${wiredTip} ` +
      `(viaVia=${wiredViaVia}) stubTrims=${trimmed} offControl=${offControl} warnings=${warnings.length}`,
  );
  for (const w of warnings) console.warn(`[tml] ${w}`);

  return {
    originEasting: origin.easting,
    originNorthing: origin.northing,
    tracks,
    trackOrder,
    switches,
    transfers,
    positions,
    warnings,
  };
}

export function isTransferActive(
  network: TrackNetwork,
  transfer: Transfer,
): boolean {
  if (transfer.unconditional) return true;
  if (!transfer.switchId || !transfer.when) return false;
  return network.positions[transfer.switchId] === transfer.when;
}

export function setSwitch(
  network: TrackNetwork,
  switchId: string,
  position: SwitchPosition,
): SwitchPosition {
  network.positions[switchId] = position;
  return position;
}

export function toggleSwitch(
  network: TrackNetwork,
  switchId: string,
): SwitchPosition {
  const cur = network.positions[switchId] ?? "normal";
  const next: SwitchPosition = cur === "normal" ? "reverse" : "normal";
  return setSwitch(network, switchId, next);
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
