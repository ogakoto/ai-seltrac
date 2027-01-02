/** Horizontal alignment control-point types from the spreadsheet export. */
export type PointType =
  | "POB"
  | "POE"
  | "TS"
  | "SC"
  | "CS"
  | "ST"
  | "PC"
  | "PT"
  | "PI"
  | "SS"
  | "CC"
  | "EQNBK"
  | "EQNAHD";

export interface ControlPoint {
  type: PointType;
  /** Continuous chainage along the alignment (equation offsets applied). */
  chainage: number;
  /** Raw sheet chainage before equation remapping. */
  rawChainage?: number;
  chainagePrefix?: string;
  /** HK1980 Grid northing (m). Absent on EQN rows. */
  northing?: number;
  /** HK1980 Grid easting (m). Absent on EQN rows. */
  easting?: number;
  spiralLength?: number;
  /** Signed radius (m); negative = right-hand / CW in sheet convention. */
  radius?: number;
  /**
   * Applied cant from HA sheet (mm, unsigned). Curve hand stays in signed R.
   * Typically labelled on SC (full cant); sparse CC/PC.
   */
  cantMm?: number;
  /** Circle centre northing (m), when provided on PC/SC/CC. */
  circleNorthing?: number;
  /** Circle centre easting (m), when provided on PC/SC/CC. */
  circleEasting?: number;
  /**
   * Sheet tangent anchors (HK1980). T1 is typically back-tangent, T2 ahead —
   * used when point XY is too coarse for a stable heading (tight ST/TS, SS).
   */
  tangentNorthing1?: number;
  tangentEasting1?: number;
  tangentNorthing2?: number;
  tangentEasting2?: number;
  note?: string;
}

export interface NamedAlignment {
  name: string;
  /** Geometry control points only (EQN excluded) — used by the kernel. */
  points: ControlPoint[];
  /**
   * Sheet order including EQNBK/EQNAHD. Same continuous chainage as `points`
   * for geometry rows; EQN rows sit at the equation seam.
   */
  sheetPoints: ControlPoint[];
}

export type ChainageDisplayMode = "internal" | "raw";
