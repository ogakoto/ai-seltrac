import { parseAlignmentCsv } from "./parseAlignmentCsv";
import { normalizeNonMainlineToMainSense } from "./normalizeViaSense";
import { combineSphdPhdRealigned } from "./combineSphdPhd";
import type { NamedAlignment } from "./types";

export type PrepareTmlResult = {
  alignments: NamedAlignment[];
  reversed: string[];
  notes: string[];
};

/**
 * Full TML package prep: parse → MOS sense normalize → SPHD/PHD realign combines.
 */
export function prepareTmlAlignments(csvText: string): PrepareTmlResult {
  const parsed = parseAlignmentCsv(csvText);
  const normalized = normalizeNonMainlineToMainSense(parsed);
  const combined = combineSphdPhdRealigned(normalized.alignments);
  return {
    alignments: combined.alignments,
    reversed: normalized.reversed,
    notes: [...normalized.notes, ...combined.notes],
  };
}
