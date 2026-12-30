import { parseVerticalAlignmentCsv } from "./parseVerticalAlignmentCsv";
import {
  buildVerticalProfile,
  elevFromKnots,
  gradeFromKnots,
  type VerticalElement,
  type VerticalProfile,
} from "../geometry/verticalProfile";
import {
  poseAtFromElements,
  type AlignmentModel,
} from "../geometry/alignment";
import type { TrackNetwork } from "../network/trackNetwork";

export type ElevKnot = { s: number; z: number };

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
    poseAt: poseAtFromElements(track.elements, knots, va),
  };
}

export function profilesFromVerticalCsv(
  vaText: string,
): Map<string, VerticalProfile> {
  const map = new Map<string, VerticalProfile>();
  for (const aln of parseVerticalAlignmentCsv(vaText)) {
    map.set(aln.name, buildVerticalProfile(aln));
  }
  return map;
}

/**
 * Apply VA profiles to mains; inherit elev at via tips from connected hosts
 * (multi-pass so via–via tips pick up elevations).
 */
export function applyVerticalElevationToNetwork(
  network: TrackNetwork,
  profiles: Map<string, VerticalProfile>,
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
