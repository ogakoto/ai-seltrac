/**
 * MOS-era / never-built alignments kept out of the TML POC.
 *
 * - TMC_TT*_X: legacy MOS Rail TT alignments (superseded by realigned TMC_TT*).
 * - HIK_XOVER_*_X: provisioned only since day one; never built.
 */
export const OMITTED_LEGACY_ALIGNMENTS = new Set([
  "TMC_TT1_X",
  "TMC_TT2_X",
  "HIK_XOVER_A_X",
  "HIK_XOVER_B_X",
]);

export function omitLegacyAlignments<T extends { name: string }>(
  alignments: T[],
): T[] {
  return alignments.filter((a) => !OMITTED_LEGACY_ALIGNMENTS.has(a.name));
}
