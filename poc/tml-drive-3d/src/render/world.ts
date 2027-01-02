import type { Pose } from "@tml/geometry/types";
import * as THREE from "three";

/** Alignment local (x=east, y=north, z=elev) → Three.js (X, Y-up, Z = -north). */
export function poseToWorld(pose: Pose): THREE.Vector3 {
  // VA z = inner rail; centreline sits at z + cant/2.
  const cantM = (pose.cantMm ?? 0) / 1000;
  return new THREE.Vector3(pose.x, (pose.z ?? 0) + cantM * 0.5, -pose.y);
}

export function xyToWorld(x: number, y: number, elev = 0): THREE.Vector3 {
  return new THREE.Vector3(x, elev, -y);
}

/**
 * Sheet heading: radians from +east CCW toward +north.
 * World map: (east, north) → (X, -Z).
 */
export function headingToWorldForward(
  heading: number,
  travelDir: 1 | -1 = 1,
  pitch = 0,
): THREE.Vector3 {
  // Negate sheet tangent in world XZ so it matches train nose after lookAt+π
  // convention used in syncTrainMesh (east/north → X/−Z). Pitch = VA grade.
  const h = travelDir >= 0 ? heading : heading + Math.PI;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return new THREE.Vector3(
    -Math.cos(h) * cp,
    sp,
    Math.sin(h) * cp,
  ).normalize();
}

export function familyOf(name: string): string {
  if (name === "TML_Up") return "TML_Up";
  if (name === "TML_Down") return "TML_Down";
  if (name.startsWith("TMC_")) return "TMC";
  if (
    name.startsWith("PHD_") ||
    name.startsWith("SPHD_") ||
    name.startsWith("COMB_PHD_") ||
    name.startsWith("XPHD")
  ) {
    return "PHD";
  }
  if (name.startsWith("HHS_")) return "HHS";
  if (name.startsWith("AUS_")) return "AUS";
  return "Other";
}

export const FAMILY_COLOR: Record<string, number> = {
  TML_Up: 0xc45c26,
  TML_Down: 0x1f6f8b,
  TMC: 0x2f9e44,
  PHD: 0x9c36b5,
  HHS: 0xe67700,
  AUS: 0x0b7285,
  Other: 0x6c757d,
};
