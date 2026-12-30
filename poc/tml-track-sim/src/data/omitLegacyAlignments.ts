/**
 * Alignments kept out of the TML POC.
 *
 * - TMC_TT*_X: legacy MOS Rail TT alignments (superseded by realigned TMC_TT*).
 * - HIK_XOVER_*_X: provisioned only since day one; never built.
 * - PHD_E1_E3 / E3A / E3B / E5T: old E-corridor (and pockets); ignore in favour
 *   of SPHD_E* realignment until/unless combined like COMB_PHD_*.
 * - SPHD_P4A: coincident POB→POE stub on PHD_P4A start (not a realign overlay).
 * - SPHD_P03: coincident POB→POE stub on mid-body PHD_P3 (not a realign overlay).
 * - New_TMC_*: Tai Wai Depot realign overlays — park for later (walk plain TMC_* first).
 * - TMC_*_TMC###: sheet IP / short connector stubs (e.g. …_TMC113) — park with New_TMC.
 */
export const OMITTED_LEGACY_ALIGNMENTS = new Set([
  "TMC_TT1_X",
  "TMC_TT2_X",
  "HIK_XOVER_A_X",
  "HIK_XOVER_B_X",
  "PHD_E1_E3",
  "PHD_E3A",
  "PHD_E3B",
  "PHD_E5T",
  "SPHD_P4A",
  "SPHD_P03",
]);

/**
 * Exact names, plus:
 * - `New_TMC_*` / `NEW_TMC_*` prefix
 * - `TMC_*_TMC###` (3-digit IP stub suffix)
 */
export function isOmittedLegacyAlignment(name: string): boolean {
  if (OMITTED_LEGACY_ALIGNMENTS.has(name)) return true;
  if (/^(New_TMC|NEW_TMC)_/i.test(name)) return true;
  return /^TMC_.+_TMC\d{3}$/i.test(name);
}

export function omitLegacyAlignments<T extends { name: string }>(
  alignments: T[],
): T[] {
  return alignments.filter((a) => !isOmittedLegacyAlignment(a.name));
}
