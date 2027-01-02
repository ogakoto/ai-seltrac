import type { ControlPoint, NamedAlignment } from "../data/types";
import type { TrackElement } from "./types";

/** Standard track gauge (m) — same as dual-rail spacing in 3D. */
export const GAUGE_M = 1.435;

export type CantKnot = { s: number; cantMm: number };

type CantSeg = { s0: number; s1: number; c0: number; c1: number };

/** Drawing-locked holds (constant cant on station interval). */
const CANT_HOLDS: {
  alignment: string;
  s0: number;
  s1: number;
  cantMm: number;
}[] = [
  // PHD_W1 mid compound spiral CS@238.5925 → SC@253.5925
  { alignment: "PHD_W1", s0: 238.5925, s1: 253.5925, cantMm: 25 },
];

/** Drawing-locked short run-outs (linear C0→C1 on interval). */
const CANT_RUNOUTS: {
  alignment: string;
  s0: number;
  s1: number;
  c0: number;
  c1: number;
}[] = [
  // PHD_W1 CC@2619.698 C=20 → PT@2631.8185 C=0
  {
    alignment: "PHD_W1",
    s0: 2619.698,
    s1: 2631.8185,
    c0: 20,
    c1: 0,
  },
];

function labelCant(p: ControlPoint | undefined): number {
  if (p?.cantMm == null || !Number.isFinite(p.cantMm)) return 0;
  return Math.abs(p.cantMm);
}

function isArcPair(a: ControlPoint, b: ControlPoint): boolean {
  return (
    (a.type === "SC" &&
      (b.type === "CS" || b.type === "CC" || b.type === "PT")) ||
    (a.type === "CC" &&
      (b.type === "CS" || b.type === "CC" || b.type === "PT")) ||
    (a.type === "PC" &&
      (b.type === "PT" || b.type === "CS" || b.type === "CC"))
  );
}

function buildCantSegs(aln: NamedAlignment): CantSeg[] {
  const pts = aln.points;
  const segs: CantSeg[] = [];
  let prevArcCant = 0;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const s0 = a.chainage;
    const s1 = b.chainage;
    if (s1 <= s0 + 1e-12) continue;

    const ta = a.type;
    const tb = b.type;

    if (ta === "TS" && tb === "SC") {
      const c = labelCant(b);
      segs.push({ s0, s1, c0: 0, c1: c });
      prevArcCant = c;
      continue;
    }

    if (ta === "CS" && tb === "SC") {
      const c2 = labelCant(b);
      segs.push({ s0, s1, c0: prevArcCant, c1: c2 });
      prevArcCant = c2;
      continue;
    }

    if (ta === "CS" && tb === "ST") {
      segs.push({ s0, s1, c0: prevArcCant, c1: 0 });
      prevArcCant = 0;
      continue;
    }

    if (tb === "SS") {
      segs.push({ s0, s1, c0: prevArcCant, c1: 0 });
      prevArcCant = 0;
      continue;
    }
    if (ta === "SS") {
      const c = tb === "SC" ? labelCant(b) : 0;
      segs.push({ s0, s1, c0: 0, c1: c });
      prevArcCant = c;
      continue;
    }

    if (isArcPair(a, b)) {
      const c =
        labelCant(a) ||
        labelCant(b) ||
        (ta === "CC" || tb === "CC" ? prevArcCant : 0);
      segs.push({ s0, s1, c0: c, c1: c });
      prevArcCant = c;
      continue;
    }

    segs.push({ s0, s1, c0: 0, c1: 0 });
    prevArcCant = 0;
  }

  // Apply named holds / run-outs by rewriting overlapping segs (no duplicate segs).
  for (const h of CANT_HOLDS) {
    if (h.alignment !== aln.name) continue;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (s.s1 < h.s0 - 1e-6 || s.s0 > h.s1 + 1e-6) continue;
      const overlap0 = Math.max(s.s0, h.s0);
      const overlap1 = Math.min(s.s1, h.s1);
      if (overlap1 - overlap0 < 1e-9) continue;
      // Fully inside hold → constant
      if (s.s0 >= h.s0 - 1e-6 && s.s1 <= h.s1 + 1e-6) {
        segs[i] = { ...s, c0: h.cantMm, c1: h.cantMm };
      }
    }
  }

  for (const r of CANT_RUNOUTS) {
    if (r.alignment !== aln.name) continue;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (s.s1 < r.s0 - 1e-6 || s.s0 > r.s1 + 1e-6) continue;
      const L = r.s1 - r.s0;
      if (L < 1e-12) continue;
      const t0 = (Math.min(Math.max(s.s0, r.s0), r.s1) - r.s0) / L;
      const t1 = (Math.min(Math.max(s.s1, r.s0), r.s1) - r.s0) / L;
      // Only rewrite the portion that is the run-out corridor
      if (s.s0 >= r.s0 - 1e-4 && s.s1 <= r.s1 + 1e-4) {
        segs[i] = {
          s0: s.s0,
          s1: s.s1,
          c0: r.c0 + (r.c1 - r.c0) * ((s.s0 - r.s0) / L),
          c1: r.c0 + (r.c1 - r.c0) * ((s.s1 - r.s0) / L),
        };
      } else if (Math.abs(s.s0 - r.s0) < 0.05 && Math.abs(s.s1 - r.s1) < 0.05) {
        segs[i] = { s0: r.s0, s1: r.s1, c0: r.c0, c1: r.c1 };
      } else {
        // Partial overlap: lerp endpoints that fall inside
        const c0 =
          s.s0 >= r.s0 - 1e-6 && s.s0 <= r.s1 + 1e-6
            ? r.c0 + (r.c1 - r.c0) * t0
            : s.c0;
        const c1 =
          s.s1 >= r.s0 - 1e-6 && s.s1 <= r.s1 + 1e-6
            ? r.c0 + (r.c1 - r.c0) * t1
            : s.c1;
        segs[i] = { ...s, c0, c1 };
      }
    }
  }

  return segs;
}

function segsToKnots(segs: CantSeg[]): CantKnot[] {
  if (!segs.length) return [];
  const knots: CantKnot[] = [];
  const emit = (s: number, cantMm: number) => {
    if (knots.length) {
      const last = knots[knots.length - 1];
      if (Math.abs(last.s - s) < 1e-7) {
        last.cantMm = cantMm;
        return;
      }
    }
    knots.push({ s, cantMm });
  };

  for (const seg of segs) {
    emit(seg.s0, seg.c0);
    emit(seg.s1, seg.c1);
  }
  return knots;
}

/**
 * Piecewise-linear cant at sheet control breakpoints (TS/SC/CS/ST/…).
 * Sparse knots — do not densify; ramps must stay aligned to spirals.
 */
export function buildCantKnots(aln: NamedAlignment): CantKnot[] {
  if (aln.points.length < 2) return [];
  return segsToKnots(buildCantSegs(aln));
}

export function cantFromKnots(
  knots: CantKnot[] | undefined,
  s: number,
): number {
  if (!knots?.length) return 0;
  if (s <= knots[0].s) return knots[0].cantMm;
  const last = knots[knots.length - 1];
  if (s >= last.s) return last.cantMm;

  // Binary search for segment
  let lo = 0;
  let hi = knots.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (knots[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = knots[lo];
  const b = knots[hi];
  const L = b.s - a.s;
  if (L < 1e-12) return b.cantMm;
  const t = (s - a.s) / L;
  return a.cantMm + (b.cantMm - a.cantMm) * t;
}

/**
 * Bank hand from geometry: prefer instantaneous κ; on clothoids near κ=0
 * keep the curve-side sign so roll does not snap off while cant is still
 * ramping on the exit/entry spiral.
 */
export function bankSignFromElement(
  el: TrackElement | undefined,
  kappa: number,
): number {
  if (Number.isFinite(kappa) && Math.abs(kappa) > 1e-12) {
    return Math.sign(kappa);
  }
  if (!el) return 0;
  if (el.kind === "clothoid") {
    const k0 = el.kappa0 ?? 0;
    const k1 = el.kappa1 ?? 0;
    const k = Math.abs(k1) >= Math.abs(k0) ? k1 : k0;
    if (Math.abs(k) > 1e-12) return Math.sign(k);
  }
  if (el.kind === "arc" && el.kappa != null && Math.abs(el.kappa) > 1e-12) {
    return Math.sign(el.kappa);
  }
  return 0;
}

/** Roll (rad) into curve; bankSign selects outer rail (+ = left-hand outer-right). */
export function rollFromCantMm(cantMm: number, bankSign: number): number {
  if (!Number.isFinite(cantMm) || Math.abs(cantMm) < 1e-9) return 0;
  if (!Number.isFinite(bankSign) || bankSign === 0) return 0;
  return Math.sign(bankSign) * Math.atan(cantMm / 1000 / GAUGE_M);
}

export function cantHoldsFor(alignment: string) {
  return CANT_HOLDS.filter((h) => h.alignment === alignment);
}

export function cantRunoutsFor(alignment: string) {
  return CANT_RUNOUTS.filter((r) => r.alignment === alignment);
}
