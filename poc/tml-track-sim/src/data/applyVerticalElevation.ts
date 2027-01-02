import {
  alignVerticalToHorizontalSense,
  parseVerticalAlignmentCsv,
} from "./parseVerticalAlignmentCsv";
import { aliasSphdVerticalToCombined } from "./combineSphdPhd";
import type { NamedAlignment } from "./types";
import {
  buildVerticalProfile,
  elevFromKnots,
  gradeFromKnots,
  type VerticalElement,
  type VerticalProfile,
} from "../geometry/verticalProfile";
import {
  buildAlignment,
  poseAtFromElements,
  type AlignmentModel,
} from "../geometry/alignment";
import {
  nearestOnTrack,
  THROUGH_CONTINUITY_PAIRS,
  type TrackNetwork,
} from "../network/trackNetwork";

export type ElevKnot = { s: number; z: number };

/** Plan sep to accept donor VA onto a through-trim host (m). */
const THROUGH_VA_SEP_M = 1.0;
/** Heading match for the same (deg). */
const THROUGH_VA_DH_DEG = 2.0;

/** Stamp z/pitch onto samples + wrap poseAt; persist knots for hydrate. */
export function attachElevation(
  track: AlignmentModel,
  elevAt: (s: number) => number,
  gradePercentAt: (s: number) => number,
  vaElements?: VerticalElement[],
): AlignmentModel {
  const knots: ElevKnot[] = [];
  const step = Math.max(2, (track.sMax - track.sMin) / 500);
  for (let s = track.sMin; s <= track.sMax + 1e-9; s += step) {
    knots.push({ s, z: elevAt(s) });
  }
  const sLast = track.sMax;
  if (!knots.length || Math.abs(knots[knots.length - 1].s - sLast) > 1e-6) {
    knots.push({ s: sLast, z: elevAt(sLast) });
  }

  const samples = track.samples.map((p) => {
    const z = elevAt(p.chainage);
    const g = gradePercentAt(p.chainage);
    return {
      ...p,
      z,
      pitch: Math.atan(g / 100),
    };
  });

  const va = vaElements?.length ? vaElements : undefined;
  return {
    ...track,
    samples,
    elevKnots: knots,
    vaElements: va,
    poseAt: poseAtFromElements(
      track.elements,
      knots,
      va,
      track.cantKnots,
    ),
  };
}

export function profilesFromVerticalCsv(
  vaText: string,
  opts?: {
    /** Prepared HA (after sense normalize) — used to remap reversed vias. */
    haAlignments?: NamedAlignment[];
    /** Names reversed by `normalizeNonMainlineToMainSense`. */
    reversedNames?: readonly string[];
  },
): Map<string, VerticalProfile> {
  let vaAll = parseVerticalAlignmentCsv(vaText);
  if (opts?.haAlignments?.length && opts.reversedNames?.length) {
    vaAll = alignVerticalToHorizontalSense(
      vaAll,
      opts.haAlignments,
      opts.reversedNames,
    ).alignments;
  }
  if (opts?.haAlignments?.length) {
    vaAll = aliasSphdVerticalToCombined(vaAll, opts.haAlignments).alignments;
  }
  const map = new Map<string, VerticalProfile>();
  for (const aln of vaAll) {
    map.set(aln.name, buildVerticalProfile(aln));
  }
  return map;
}

function headingDeltaDeg(a: number, b: number): number {
  let d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

/**
 * When a VA donor was tip-stub-trimmed onto a through-continuity partner,
 * paint the truncated head/tail VA onto the host along the coincident plan
 * corridor (host keeps the geometry; donor net track no longer has those
 * stations).
 */
function paintThroughTrimHosts(
  tracks: Record<string, AlignmentModel>,
  profiles: Map<string, VerticalProfile>,
  sheetByName: Map<string, NamedAlignment>,
  origin: { easting: number; northing: number },
  warnings: string[],
): void {
  for (const { a, b } of THROUGH_CONTINUITY_PAIRS) {
    for (const [donorName, hostName] of [
      [a, b],
      [b, a],
    ] as const) {
      const profile = profiles.get(donorName);
      const donorNet = tracks[donorName];
      const host = tracks[hostName];
      const sheet = sheetByName.get(donorName);
      if (!profile || !donorNet || !host || !sheet) continue;
      // Host already has its own VA — do not overwrite.
      if (profiles.has(hostName) && tracks[hostName]?.elevKnots?.length) {
        continue;
      }
      // Only when network donor was truncated vs sheet / VA span.
      const truncatedHead = donorNet.sMin > profile.sMin + 0.5;
      const truncatedTail = donorNet.sMax < profile.sMax - 0.5;
      if (!truncatedHead && !truncatedTail) continue;

      const fullDonor = buildAlignment(donorName, sheet.points, 1, origin);
      const knots: ElevKnot[] = [];
      const step = Math.max(1, (host.sMax - host.sMin) / 600);
      for (let s = host.sMin; s <= host.sMax + 1e-9; s += step) {
        const ss = Math.min(s, host.sMax);
        // Use planar pose only (host may already have flat tip elev).
        const hx = host.poseAt(ss).x;
        const hy = host.poseAt(ss).y;
        const hh = host.poseAt(ss).heading;
        const n = nearestOnTrack(fullDonor, hx, hy);
        if (n.dist > THROUGH_VA_SEP_M) continue;
        if (n.s < profile.sMin - 1e-6 || n.s > profile.sMax + 1e-6) continue;
        // Prefer painting the *truncated* donor span; also allow the seam
        // station so the join elev matches.
        const inTruncHead =
          truncatedHead && n.s <= donorNet.sMin + THROUGH_VA_SEP_M;
        const inTruncTail =
          truncatedTail && n.s >= donorNet.sMax - THROUGH_VA_SEP_M;
        const onRemainingDonor =
          n.s >= donorNet.sMin - THROUGH_VA_SEP_M &&
          n.s <= donorNet.sMax + THROUGH_VA_SEP_M;
        // Paint truncated corridor + a short seam; skip painting the rest of
        // a long host that merely parallels the remaining donor elsewhere.
        if (!inTruncHead && !inTruncTail && !onRemainingDonor) continue;
        if (!inTruncHead && !inTruncTail) {
          // Remaining-donor coincidence: only keep if host has no elev yet
          // and this is the seam neighbourhood (within a few metres of tip).
          const nearSeam =
            Math.abs(n.s - donorNet.sMin) <= 2 ||
            Math.abs(n.s - donorNet.sMax) <= 2;
          if (!nearSeam) continue;
        }
        const dh = Math.min(
          headingDeltaDeg(hh, fullDonor.poseAt(n.s).heading),
          headingDeltaDeg(hh, fullDonor.poseAt(n.s).heading + Math.PI),
        );
        if (dh > THROUGH_VA_DH_DEG) continue;
        knots.push({ s: ss, z: profile.elevAt(n.s) });
      }

      // Explicit anchors at truncated donor ends so the host↔donor seam
      // matches the VA (sampling alone can sit a few cm off on skew chainage).
      const anchorDonorS: number[] = [];
      if (truncatedHead) {
        anchorDonorS.push(profile.sMin, donorNet.sMin);
      }
      if (truncatedTail) {
        anchorDonorS.push(donorNet.sMax, profile.sMax);
      }
      for (const ds of anchorDonorS) {
        if (ds < fullDonor.sMin - 1e-6 || ds > fullDonor.sMax + 1e-6) continue;
        const dp = fullDonor.poseAt(ds);
        const hn = nearestOnTrack(host, dp.x, dp.y);
        if (hn.dist > THROUGH_VA_SEP_M) continue;
        knots.push({ s: hn.s, z: profile.elevAt(ds) });
      }

      if (knots.length < 2) continue;

      // Dedup / sort — prefer later (anchor) z when stations coincide.
      knots.sort((p, q) => p.s - q.s);
      const unique: ElevKnot[] = [];
      for (const k of knots) {
        const last = unique[unique.length - 1];
        if (last && Math.abs(last.s - k.s) < 1e-4) {
          last.z = k.z;
          last.s = k.s;
        } else {
          unique.push({ ...k });
        }
      }

      // Extend flat to host ends so yard body holds the truncated-head
      // approach elev (typically POB level) instead of falling back to tip
      // inheritance at the join elev.
      if (unique[0].s > host.sMin + 1e-6) {
        unique.unshift({ s: host.sMin, z: unique[0].z });
      }
      if (unique[unique.length - 1].s < host.sMax - 1e-6) {
        unique.push({
          s: host.sMax,
          z: unique[unique.length - 1].z,
        });
      }

      tracks[hostName] = attachElevation(
        host,
        (s) => elevFromKnots(unique, s),
        (s) => gradeFromKnots(unique, s),
      );
      const span = unique[unique.length - 1].s - unique[0].s;
      warnings.push(
        `[va] ${hostName}: painted ${donorName} truncated VA (~${span.toFixed(0)} m host span, ${unique.length} knots)`,
      );
    }
  }
}

/**
 * Apply VA profiles to named roads; paint truncated donor VA onto through-trim
 * hosts; inherit elev at remaining via tips from connected hosts.
 */
export function applyVerticalElevationToNetwork(
  network: TrackNetwork,
  profiles: Map<string, VerticalProfile>,
  sheetAlignments?: NamedAlignment[],
): TrackNetwork {
  const tracks = { ...network.tracks };
  const warnings = [...network.warnings];

  for (const [name, profile] of profiles) {
    const t = tracks[name];
    if (!t) {
      warnings.push(`[va] profile "${name}" has no horizontal track`);
      continue;
    }
    tracks[name] = attachElevation(
      t,
      (s) => profile.elevAt(s),
      (s) => profile.gradePercentAt(s),
      profile.elements,
    );
  }

  const mains = [...profiles.keys()];
  if (mains.length) {
    warnings.push(
      `[va] elevation on ${mains.join(", ")}; other tracks inherit tip levels`,
    );
  }

  if (sheetAlignments?.length) {
    const sheetByName = new Map(sheetAlignments.map((a) => [a.name, a]));
    paintThroughTrimHosts(
      tracks,
      profiles,
      sheetByName,
      { easting: network.originEasting, northing: network.originNorthing },
      warnings,
    );
  }

  // Inherit: vias without elevKnots get z from transfer hosts
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const id of network.trackOrder) {
      if (tracks[id]?.elevKnots?.length) continue;
      const tipKnots: ElevKnot[] = [];
      for (const tr of network.transfers) {
        if (tr.fromTrack === id) {
          const host = tracks[tr.toTrack];
          if (host?.elevKnots?.length) {
            tipKnots.push({
              s: tr.fromS,
              z: host.poseAt(tr.toS).z ?? 0,
            });
          }
        }
        if (tr.toTrack === id) {
          const host = tracks[tr.fromTrack];
          if (host?.elevKnots?.length) {
            tipKnots.push({
              s: tr.toS,
              z: host.poseAt(tr.fromS).z ?? 0,
            });
          }
        }
      }
      // Unique by s
      const byS = new Map<number, number>();
      for (const k of tipKnots) {
        const prev = byS.get(k.s);
        byS.set(k.s, prev == null ? k.z : 0.5 * (prev + k.z));
      }
      const knots = [...byS.entries()]
        .map(([s, z]) => ({ s, z }))
        .sort((a, b) => a.s - b.s);
      if (!knots.length) continue;
      const t = tracks[id];
      if (!t) continue;
      tracks[id] = attachElevation(
        t,
        (s) => elevFromKnots(knots, s),
        (s) => gradeFromKnots(knots, s),
      );
      changed = true;
    }
    if (!changed) break;
  }

  // Remaining flat at 0
  for (const id of network.trackOrder) {
    const t = tracks[id];
    if (!t || t.elevKnots?.length) continue;
    tracks[id] = attachElevation(
      t,
      () => 0,
      () => 0,
    );
  }

  return { ...network, tracks, warnings };
}
