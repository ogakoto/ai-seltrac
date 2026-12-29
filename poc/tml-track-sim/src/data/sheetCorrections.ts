import type { NamedAlignment } from "./types";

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
];

const CH_TOL = 0.05;
const R_TOL = 1e-6;

/**
 * Apply known radius-hand corrections. Returns notes for each applied fix.
 */
export function applySheetCorrections(
  alignments: NamedAlignment[],
): { alignments: NamedAlignment[]; notes: string[] } {
  const notes: string[] = [];
  const out = alignments.map((aln) => {
    const fixes = RADIUS_SIGN_FIXES.filter((f) => f.name === aln.name);
    if (!fixes.length) return aln;
    let changed = false;
    const points = aln.points.map((p) => {
      for (const f of fixes) {
        if (f.type && p.type !== f.type) continue;
        if (Math.abs(p.chainage - f.chainage) > CH_TOL) continue;
        if (p.radius == null || Math.abs(p.radius - f.from) > R_TOL) continue;
        changed = true;
        notes.push(
          `${aln.name}: ${p.type}@${p.chainage.toFixed(2)} R ${f.from}→${f.to} (${f.note})`,
        );
        return { ...p, radius: f.to };
      }
      return p;
    });
    if (!changed) return aln;
    return {
      ...aln,
      points,
      sheetPoints: aln.sheetPoints.map((p) => {
        for (const f of fixes) {
          if (f.type && p.type !== f.type) continue;
          if (Math.abs(p.chainage - f.chainage) > CH_TOL) continue;
          if (p.radius == null || Math.abs(p.radius - f.from) > R_TOL) continue;
          return { ...p, radius: f.to };
        }
        return p;
      }),
    };
  });
  return { alignments: out, notes };
}
