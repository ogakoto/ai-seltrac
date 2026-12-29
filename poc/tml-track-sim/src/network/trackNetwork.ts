import type { NamedAlignment } from "../data/types";
import {
  buildAlignment,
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
  const d = ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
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
    snapTol?: number;
    bothEnds?: boolean;
  },
): boolean {
  const via = net.tracks[opts.viaId];
  const from = net.tracks[opts.fromTrack];
  const to = net.tracks[opts.toTrack];
  if (!via || !from || !to) return false;

  const aPose = via.poseAt(via.sMin);
  const bPose = via.poseAt(via.sMax);
  const snapTol = opts.snapTol ?? 2;

  const fromJoin = tangentSnapToTrack(from, aPose);
  const toJoin = tangentSnapToTrack(to, bPose);
  if (fromJoin.dist > snapTol || toJoin.dist > snapTol) {
    console.warn(
      `[${opts.id}] skip: snap too far from=${fromJoin.dist.toFixed(3)}m to=${toJoin.dist.toFixed(3)}m`,
    );
    return false;
  }

  console.info(
    `[${opts.id}] ${opts.fromTrack}@${fromJoin.s.toFixed(2)} ` +
      `(${fromJoin.dist.toFixed(3)}m / ${fromJoin.dH.toFixed(2)}°) ↔ ` +
      `${opts.toTrack}@${toJoin.s.toFixed(2)} ` +
      `(${toJoin.dist.toFixed(3)}m / ${toJoin.dH.toFixed(2)}°)`,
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

  // Enter via from from-track (increasing chainage sense assumed on mains)
  net.transfers.push({
    id: `${opts.id}_enter_fwd`,
    fromTrack: opts.fromTrack,
    fromS: fromJoin.s,
    fromDir: 1,
    toTrack: opts.viaId,
    toS: via.sMin,
    toDir: 1,
    switchId: swA,
    when: "reverse",
    label: `${opts.name} enter`,
  });
  net.transfers.push({
    id: `${opts.id}_enter_rev`,
    fromTrack: opts.fromTrack,
    fromS: fromJoin.s,
    fromDir: -1,
    toTrack: opts.viaId,
    toS: via.sMin,
    toDir: 1,
    switchId: swA,
    when: "reverse",
    label: `${opts.name} enter`,
  });

  // Leave via → to-track
  net.transfers.push({
    id: `${opts.id}_exit`,
    fromTrack: opts.viaId,
    fromS: via.sMax,
    fromDir: 1,
    toTrack: opts.toTrack,
    toS: toJoin.s,
    toDir: 1,
    unconditional: true,
    label: `${opts.name} exit`,
  });

  // Reverse travel on via
  net.transfers.push({
    id: `${opts.id}_enter_b`,
    fromTrack: opts.toTrack,
    fromS: toJoin.s,
    fromDir: 1,
    toTrack: opts.viaId,
    toS: via.sMax,
    toDir: -1,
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
    toDir: -1,
    unconditional: true,
    label: `${opts.name} exit B`,
  });

  return true;
}

function detectUpDownOverlap(
  up: AlignmentModel,
  dn: AlignmentModel,
  step = 2,
  tol = 0.3,
): { s0: number; s1: number; minDist: number } | null {
  /** Project onto Down by chainage-local search (samples alone are too sparse). */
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
  // Up/Down share the same continuous stationing family — hint with Up chainage.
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
 * Build TML network: mains + any via whose tips snap onto Up and Down.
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

  const overlap = detectUpDownOverlap(tracks.TML_Up, tracks.TML_Down);
  if (overlap && overlap.s1 - overlap.s0 > 50) {
    // Same plan N/E, grade-separated vertically — not a join / not a data error.
    console.info(
      `[tml] plan-stacked corridor ~${(overlap.s1 - overlap.s0).toFixed(0)}m ` +
        `(Up ${overlap.s0.toFixed(0)}..${overlap.s1.toFixed(0)}, plan sep ${overlap.minDist.toFixed(3)}m) — ` +
        `vertical separation; do not treat as a transfer`,
    );
  }

  // Candidate vias: everything else; wire if both ends land on the two mains
  const switches: SwitchDef[] = [];
  const transfers: Transfer[] = [];
  const positions: Record<string, SwitchPosition> = {};
  const bag = { tracks, switches, transfers, positions };

  const vias = sources.filter(
    (s) => s.name !== "TML_Up" && s.name !== "TML_Down",
  );

  let wired = 0;
  for (const via of vias) {
    const model = buildAlignment(via.name, via.points, sampleStep, origin);
    tracks[via.name] = model;

    const a = model.poseAt(model.sMin);
    const b = model.poseAt(model.sMax);
    const aUp = tangentSnapToTrack(tracks.TML_Up, a, 100);
    const aDn = tangentSnapToTrack(tracks.TML_Down, a, 100);
    const bUp = tangentSnapToTrack(tracks.TML_Up, b, 100);
    const bDn = tangentSnapToTrack(tracks.TML_Down, b, 100);

    // Prefer tips on opposite mains (true crossover)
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
      score: aUp.dist + bDn.dist + 0.05 * (aUp.dH + bDn.dH),
    };
    const opt3 = {
      from: "TML_Down" as const,
      to: "TML_Up" as const,
      fromJoin: aUp.dist < aDn.dist ? aUp : aDn,
      toJoin: bUp.dist < bDn.dist ? bUp : bDn,
      score: Infinity, // same-main pocket — skip auto wire
    };
    void opt3;

    const best = opt1.score <= opt2.score ? opt1 : opt2;
    const snapTol = 2.0;
    const oppositeMains =
      (best === opt1 && aDn.dist <= snapTol && bUp.dist <= snapTol) ||
      (best === opt2 && aUp.dist <= snapTol && bDn.dist <= snapTol);

    if (!oppositeMains) {
      // Keep geometry for display only if either tip is near a main
      const nearMain =
        Math.min(aUp.dist, aDn.dist, bUp.dist, bDn.dist) <= 5;
      if (nearMain) {
        trackOrder.push(via.name);
      } else {
        delete tracks[via.name];
      }
      continue;
    }

    trackOrder.push(via.name);
    const id = via.name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const ok = addCrossover(bag, {
      id,
      name: via.name.replace(/_/g, " "),
      viaId: via.name,
      fromTrack: best.from,
      toTrack: best.to,
      snapTol,
      bothEnds: true,
    });
    if (ok) wired++;
  }

  console.info(
    `[tml-network] tracks=${trackOrder.length} wiredCrossovers=${wired} warnings=${warnings.length}`,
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
