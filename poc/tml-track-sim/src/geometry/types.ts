export interface Vec2 {
  x: number;
  y: number;
}

export interface Pose extends Vec2 {
  /** Radians, math angle from +X (east), CCW toward +Y (north). */
  heading: number;
  /** Curvature κ = 1/R (signed: + = left / CCW). */
  kappa: number;
  chainage: number;
  /** Rail level (m), from vertical alignment or tip inheritance. */
  z?: number;
  /** Grade pitch (rad), atan(grade%/100); 0 if flat / unknown. */
  pitch?: number;
  /** Applied cant magnitude (mm, unsigned). */
  cantMm?: number;
  /**
   * Bank into curve (rad): atan(cant_m / G) * sign(κ). Outer rail up.
   * Does not flip with travel sense.
   */
  roll?: number;
}

export type ElementKind = "straight" | "clothoid" | "arc";

export interface TrackElement {
  kind: ElementKind;
  s0: number;
  s1: number;
  /** Pose at s0 in local metres (x=east, y=north). */
  start: Pose;
  /** Absolute radius; Infinity for straight. */
  radius: number;
  length: number;
  label: string;
  /** Signed constant kappa for arcs; unused for straight. */
  kappa?: number;
  /** Clothoid start/end curvature. */
  kappa0?: number;
  kappa1?: number;
}

export interface SampledPoint extends Pose {
  elementIndex: number;
  label: string;
}
