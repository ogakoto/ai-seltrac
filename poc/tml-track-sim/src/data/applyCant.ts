import type { NamedAlignment } from "./types";
import {
  bankSignFromElement,
  buildCantKnots,
  cantFromKnots,
  rollFromCantMm,
  type CantKnot,
} from "../geometry/cantProfile";
import {
  poseAtFromElements,
  type AlignmentModel,
} from "../geometry/alignment";
import type { TrackNetwork } from "../network/trackNetwork";

/** Stamp cantMm/roll onto samples + wrap poseAt; persist sparse knots for hydrate. */
export function attachCant(
  track: AlignmentModel,
  knots: CantKnot[],
): AlignmentModel {
  const samples = track.samples.map((p) => {
    const cantMm = cantFromKnots(knots, p.chainage);
    const el = track.elements[p.elementIndex];
    const sign = bankSignFromElement(el, p.kappa);
    return {
      ...p,
      cantMm,
      roll: rollFromCantMm(cantMm, sign),
    };
  });

  return {
    ...track,
    samples,
    // Keep breakpoints at TS/SC/CS/ST — do not densify (smears short spirals).
    cantKnots: knots,
    poseAt: poseAtFromElements(
      track.elements,
      track.elevKnots,
      track.vaElements,
      knots,
    ),
  };
}

/**
 * Apply HA cant profiles to tracks that have matching named alignments.
 * Call after VA so elevKnots are preserved in poseAt.
 */
export function applyCantToNetwork(
  network: TrackNetwork,
  alignments: NamedAlignment[],
): TrackNetwork {
  const byName = new Map(alignments.map((a) => [a.name, a]));
  const tracks = { ...network.tracks };
  let applied = 0;

  for (const id of network.trackOrder) {
    const t = tracks[id];
    const aln = byName.get(id);
    if (!t || !aln) continue;
    const sparse = buildCantKnots(aln);
    if (!sparse.length) continue;
    const hasNonZero = sparse.some((k) => Math.abs(k.cantMm) > 1e-6);
    if (!hasNonZero) continue;

    // Clip knots to track span (truncation / tip stubs) but keep interior breaks.
    const clipped = sparse.filter(
      (k) => k.s >= t.sMin - 1e-6 && k.s <= t.sMax + 1e-6,
    );
    if (!clipped.length) continue;
    // Ensure endpoints exist so poseAt clamps cleanly
    const knots: CantKnot[] = [...clipped];
    if (Math.abs(knots[0].s - t.sMin) > 1e-6) {
      knots.unshift({
        s: t.sMin,
        cantMm: cantFromKnots(sparse, t.sMin),
      });
    }
    if (Math.abs(knots[knots.length - 1].s - t.sMax) > 1e-6) {
      knots.push({
        s: t.sMax,
        cantMm: cantFromKnots(sparse, t.sMax),
      });
    }

    tracks[id] = attachCant(t, knots);
    applied++;
  }

  const warnings = [...network.warnings];
  if (applied) {
    warnings.push(`[cant] applied cantKnots on ${applied} track(s)`);
  }

  return { ...network, tracks, warnings };
}
