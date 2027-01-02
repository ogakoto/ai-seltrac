import type { NamedVerticalAlignment, VerticalControlPoint } from "../data/verticalTypes";

/** Serializable VA segment for HUD / poseAt (mirrors HA TrackElement labels). */
export interface VerticalElement {
  kind: "curve" | "straight";
  s0: number;
  s1: number;
  label: string;
  /** Entry grade % (curve) or constant grade (straight). */
  g0: number;
  /** Exit grade % (curve); same as g0 on straight. */
  g1: number;
  /** Rail elev at s0 (m) — required so pose z matches grade (not knot chords). */
  z0: number;
}

/** Piecewise vertical profile in continuous chainage (same EQN model as HA). */
export interface VerticalProfile {
  name: string;
  sMin: number;
  sMax: number;
  /** Sheet VA segments (PVC–PVT curves + grade tangents). */
  elements: VerticalElement[];
  /** Elev at continuous station (clamped). */
  elevAt(s: number): number;
  /** Grade in percent at station (piecewise; curve interior interpolated). */
  gradePercentAt(s: number): number;
  /** Pitch radians = atan(grade/100). */
  pitchAt(s: number): number;
  /** Active VA element at station, or null if outside profile. */
  elementAt(s: number): VerticalElement | null;
}

export function vaElementAt(
  elements: VerticalElement[] | undefined,
  s: number,
): VerticalElement | null {
  if (!elements?.length) return null;
  let straight: VerticalElement | null = null;
  let curve: VerticalElement | null = null;
  for (const el of elements) {
    if (s >= el.s0 - 1e-9 && s <= el.s1 + 1e-9) {
      if (el.kind === "curve") curve = el;
      else straight = el;
    }
  }
  // Prefer VC on shared PVC/PVT stations so HUD shows the transition.
  if (curve) return curve;
  if (straight) return straight;
  const first = elements[0];
  const last = elements[elements.length - 1];
  if (s < first.s0) return first;
  if (s > last.s1) return last;
  return null;
}

/**
 * Instantaneous grade % on a VA segment.
 * Curves: linear g0→g1 along PVC–PVT (parabola tangent).
 * Straights: constant g0.
 */
export function gradePercentOnElement(
  el: VerticalElement,
  s: number,
): number {
  if (el.kind === "straight" || Math.abs(el.s1 - el.s0) < 1e-9) return el.g0;
  const t = (Math.min(Math.max(s, el.s0), el.s1) - el.s0) / (el.s1 - el.s0);
  return el.g0 + (el.g1 - el.g0) * t;
}

/**
 * Elev on a VA segment — same parabola / grade-tangent model as grade.
 * Prefer this over linear elevKnots whenever vaElements are present.
 */
export function elevOnElement(el: VerticalElement, s: number): number {
  const z0 = el.z0;
  if (z0 == null || !Number.isFinite(z0)) {
    // Legacy hydrate without z0 — caller should fall back to knots.
    return Number.NaN;
  }
  const x = Math.min(Math.max(s, el.s0), el.s1) - el.s0;
  const L = el.s1 - el.s0;
  if (el.kind === "straight" || L < 1e-9) {
    return z0 + (el.g0 / 100) * x;
  }
  return parabolaElev(z0, el.g0, el.g1, L, x);
}

type CurveSeg = {
  s0: number;
  s1: number;
  z0: number;
  g1: number;
  g2: number;
};

type StraightSeg = {
  s0: number;
  s1: number;
  z0: number;
  g: number;
};

function parabolaElev(
  z0: number,
  g1: number,
  g2: number,
  L: number,
  x: number,
): number {
  return z0 + (g1 / 100) * x + ((g2 - g1) / (200 * L)) * x * x;
}

function extractCurves(sheetPoints: VerticalControlPoint[]): {
  curves: { pvc: VerticalControlPoint; pvi: VerticalControlPoint; pvt: VerticalControlPoint }[];
  geom: VerticalControlPoint[];
} {
  const geom = sheetPoints.filter(
    (p) =>
      p.type === "POB" ||
      p.type === "POE" ||
      p.type === "PVC" ||
      p.type === "PVI" ||
      p.type === "PVT",
  );
  const curves: {
    pvc: VerticalControlPoint;
    pvi: VerticalControlPoint;
    pvt: VerticalControlPoint;
  }[] = [];
  let i = 0;
  while (i < geom.length) {
    if (
      geom[i].type === "PVC" &&
      geom[i + 1]?.type === "PVI" &&
      geom[i + 2]?.type === "PVT"
    ) {
      curves.push({ pvc: geom[i], pvi: geom[i + 1], pvt: geom[i + 2] });
      i += 3;
      continue;
    }
    i++;
  }
  return { curves, geom };
}

/**
 * Build an evaluable vertical profile from a parsed VA alignment.
 * Parabolas on PVC–PVT; constant grade on straights between curves / POB–POE.
 */
export function buildVerticalProfile(
  aln: NamedVerticalAlignment,
): VerticalProfile {
  const { curves, geom } = extractCurves(aln.sheetPoints);
  const curveSegs: CurveSeg[] = [];
  const elements: VerticalElement[] = [];
  for (const { pvc, pvt } of curves) {
    const g1 = pvc.gradePercent;
    const g2 = pvt.gradePercent;
    if (
      g1 == null ||
      g2 == null ||
      pvc.elevation == null ||
      pvt.chainage <= pvc.chainage
    ) {
      continue;
    }
    curveSegs.push({
      s0: pvc.chainage,
      s1: pvt.chainage,
      z0: pvc.elevation,
      g1,
      g2,
    });
    elements.push({
      kind: "curve",
      s0: pvc.chainage,
      s1: pvt.chainage,
      label: "PVC→PVT (VC)",
      g0: g1,
      g1: g2,
      z0: pvc.elevation,
    });
  }
  curveSegs.sort((a, b) => a.s0 - b.s0);

  const straights: StraightSeg[] = [];
  const withElev = geom.filter((p) => p.elevation != null);
  // Straights: POB→first PVC, PVT→next PVC, last PVT→POE, and gaps around orphans
  for (let i = 0; i < withElev.length - 1; i++) {
    const a = withElev[i];
    const b = withElev[i + 1];
    if (a.elevation == null || b.elevation == null) continue;
    // Skip interior of a known curve (PVC→PVI→PVT covered by parabola)
    const inCurve = curveSegs.some(
      (c) => a.chainage >= c.s0 - 1e-9 && b.chainage <= c.s1 + 1e-9,
    );
    if (inCurve) continue;
    const ds = b.chainage - a.chainage;
    if (ds < 1e-9) continue;
    const g =
      a.gradePercent ??
      b.gradePercent ??
      ((b.elevation - a.elevation) / ds) * 100;
    straights.push({
      s0: a.chainage,
      s1: b.chainage,
      z0: a.elevation,
      g,
    });
    elements.push({
      kind: "straight",
      s0: a.chainage,
      s1: b.chainage,
      label: `${a.type}→${b.type} (grade)`,
      g0: g,
      g1: g,
      z0: a.elevation,
    });
  }
  elements.sort((a, b) => a.s0 - b.s0 || a.s1 - b.s1);

  const sMin = withElev[0]?.chainage ?? 0;
  const sMax = withElev[withElev.length - 1]?.chainage ?? 0;

  function elevAt(rawS: number): number {
    const s = Math.min(Math.max(rawS, sMin), sMax);
    for (const c of curveSegs) {
      if (s >= c.s0 - 1e-9 && s <= c.s1 + 1e-9) {
        const L = c.s1 - c.s0;
        return parabolaElev(c.z0, c.g1, c.g2, L, s - c.s0);
      }
    }
    for (const t of straights) {
      if (s >= t.s0 - 1e-9 && s <= t.s1 + 1e-9) {
        return t.z0 + (t.g / 100) * (s - t.s0);
      }
    }
    // Fallback: nearest elev control
    let best = withElev[0];
    let bestD = Infinity;
    for (const p of withElev) {
      const d = Math.abs(p.chainage - s);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best?.elevation ?? 0;
  }

  function gradePercentAt(rawS: number): number {
    const s = Math.min(Math.max(rawS, sMin), sMax);
    for (const c of curveSegs) {
      if (s >= c.s0 - 1e-9 && s <= c.s1 + 1e-9) {
        const L = c.s1 - c.s0;
        const x = s - c.s0;
        return c.g1 + ((c.g2 - c.g1) * x) / L;
      }
    }
    for (const t of straights) {
      if (s >= t.s0 - 1e-9 && s <= t.s1 + 1e-9) return t.g;
    }
    return 0;
  }

  return {
    name: aln.name,
    sMin,
    sMax,
    elements,
    elevAt,
    gradePercentAt,
    pitchAt: (s) => Math.atan(gradePercentAt(s) / 100),
    elementAt: (s) => vaElementAt(elements, s),
  };
}

/** Linear elev between knots (for via inheritance). */
export function elevFromKnots(
  knots: { s: number; z: number }[],
  s: number,
): number {
  if (!knots.length) return 0;
  const sorted = [...knots].sort((a, b) => a.s - b.s);
  if (s <= sorted[0].s) return sorted[0].z;
  if (s >= sorted[sorted.length - 1].s) return sorted[sorted.length - 1].z;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (s >= a.s && s <= b.s) {
      const t = (s - a.s) / (b.s - a.s || 1);
      return a.z + (b.z - a.z) * t;
    }
  }
  return sorted[sorted.length - 1].z;
}

export function gradeFromKnots(
  knots: { s: number; z: number }[],
  s: number,
): number {
  if (knots.length < 2) return 0;
  const sorted = [...knots].sort((a, b) => a.s - b.s);
  const sClamped = Math.min(
    Math.max(s, sorted[0].s),
    sorted[sorted.length - 1].s,
  );
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (sClamped >= a.s && sClamped <= b.s) {
      const ds = b.s - a.s;
      if (Math.abs(ds) < 1e-9) return 0;
      return ((b.z - a.z) / ds) * 100;
    }
  }
  return 0;
}
