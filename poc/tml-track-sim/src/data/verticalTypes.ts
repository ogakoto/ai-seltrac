/** Vertical alignment control-point types from the spreadsheet export. */
export type VerticalPointType =
  | "POB"
  | "POE"
  | "PVC"
  | "PVI"
  | "PVT"
  | "EQNBK"
  | "EQNAHD";

export interface VerticalControlPoint {
  type: VerticalPointType;
  /** Continuous chainage along the alignment (equation offsets applied). */
  chainage: number;
  /** Raw sheet chainage before equation remapping. */
  rawChainage?: number;
  /** Sheet "Original Chainage" column when present. */
  originalChainage?: number;
  chainagePrefix?: string;
  /** Rail level (m). Absent on EQN rows. */
  elevation?: number;
  /** Grade in percent. Typically on POB / PVC / PVT. */
  gradePercent?: number;
  /** Sheet K-value (optional; PVI). */
  kValue?: number;
  /** Sheet calculated K-value (optional; PVI). */
  calculatedKValue?: number;
  /** Vertical curve radius (m); typically on every PVI. */
  radius?: number;
}

export interface NamedVerticalAlignment {
  name: string;
  /** Geometry control points only (EQN excluded). */
  points: VerticalControlPoint[];
  /**
   * Sheet order including EQNBK/EQNAHD. Same continuous chainage as `points`
   * for geometry rows; EQN rows sit at the equation seam.
   */
  sheetPoints: VerticalControlPoint[];
}
